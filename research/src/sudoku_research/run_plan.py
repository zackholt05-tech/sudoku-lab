"""Run a training plan end to end: the entry point the notebook calls.

    python -m sudoku_research.run_plan --plan config/plan-launch-1.json --out outputs --check
    python -m sudoku_research.run_plan --plan config/plan-launch-1.json --out outputs

``--check`` is the validation run. It trains a short graph-model run twice on
the same seed to confirm the weights repeat on this machine, then times every
part of the plan (a full training step with augmentation, validation,
evaluation and RL iterations) and estimates the plan's total time from those
measurements. Run it first on a new platform.

The full run trains every (model, seed), evaluates each selected checkpoint,
trains and evaluates the RL policy, and writes ``bundle.json`` plus a zip of
everything the local import step needs. Work is keyed by (config hash, seed):
rerunning after an interrupted session skips finished runs and resumes the
unfinished one from its last checkpoint, as long as the output directory
survived (see the notebook for persistent storage on each platform).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import shutil
import time
import zipfile
from datetime import datetime, timezone
from pathlib import Path

import torch

from . import __version__
from .data.corpus import Corpus, Split, load_corpus
from .data.features import encode
from .evaluation.evaluate import evaluate_run
from .models.registry import build_model
from .paths import ROOT, corpus_paths, model_config_path
from .provenance import fingerprint
from .rl.evaluate import evaluate_policy, run_policy
from .rl.train import train_policy
from .training.config import config_hash, load_model_config, run_key
from .training.env import environment, pick_device, set_determinism
from .training.train import train_run, train_step, validation_score


def plan_corpus(plan: dict, manifest: str | None = None, data: str | None = None) -> Corpus:
    """Load and verify the plan's corpus (explicit paths, then the plan's own, then the default layout)."""
    default_manifest, default_data = corpus_paths(plan["corpus"])
    m = Path(manifest) if manifest else ROOT / plan["corpusManifest"] if "corpusManifest" in plan else default_manifest
    d = Path(data) if data else ROOT / plan["corpusData"] if "corpusData" in plan else default_data
    corpus = load_corpus(m, d)
    if corpus.id != plan["corpus"]:
        raise ValueError(f"Plan expects corpus {plan['corpus']}, found {corpus.id}.")
    return corpus


def _config(plan: dict, model_id: str) -> dict:
    return _smoke(load_model_config(model_config_path(model_id, plan.get("modelDir"))), plan.get("smoke"))


def _smoke(cfg: dict, smoke: dict | None) -> dict:
    """Apply a plan's smoke profile (tiny epochs/iterations for tests and local checks)."""
    if not smoke:
        return cfg
    cfg = {**cfg, "train": {**cfg["train"], "maxEpochs": smoke.get("maxEpochs", cfg["train"]["maxEpochs"])}}
    if cfg["arch"]["family"] == "policy":
        rl = dict(cfg["rl"])
        for k in ("iterations", "episodes", "evalEvery", "evalPuzzles"):
            key = "rl" + k[0].upper() + k[1:]
            if key in smoke:
                rl[k] = smoke[key]
        cfg["rl"] = rl
    return cfg


def _subset(corpus: Corpus, n_train: int, n_val: int) -> Corpus:
    def cut(s: Split, n: int) -> Split:
        return Split(s.name, s.ids[:n], s.givens[:n], s.solution[:n], s.labels[:n], s.clues[:n], s.groups[:n])

    splits = dict(corpus.splits)
    splits["train"] = cut(corpus.splits["train"], n_train)
    splits["val"] = cut(corpus.splits["val"], n_val)
    return Corpus(corpus.manifest, splits)


def _state_hash(path: Path) -> str:
    sd = torch.load(path, map_location="cpu", weights_only=True)
    h = hashlib.sha256()
    for k in sorted(sd):
        h.update(k.encode())
        h.update(sd[k].contiguous().cpu().numpy().tobytes())
    return h.hexdigest()


def _sync(device: torch.device) -> None:
    if device.type == "cuda":
        torch.cuda.synchronize()


def _timed(fn, device: torch.device) -> float:
    _sync(device)
    t0 = time.perf_counter()
    fn()
    _sync(device)
    return time.perf_counter() - t0


def train_rate(cfg: dict, corpus: Corpus, device: torch.device, steps: int = 20) -> float:
    """Training samples per second: full steps including augmentation, encoding and the schedule."""
    set_determinism(0)
    model = build_model(cfg["arch"]).to(device).train()
    opt = torch.optim.AdamW(model.parameters(), lr=cfg["train"]["lr"])
    sched = torch.optim.lr_scheduler.LambdaLR(opt, lambda _: 1.0)
    gen = torch.Generator().manual_seed(0)
    b = cfg["train"]["batch"]
    tr = corpus.splits["train"]
    g, s = tr.givens[:b].to(device), tr.solution[:b].to(device)
    for _ in range(3):
        train_step(model, opt, sched, g, s, cfg, gen, device)
    seconds = _timed(lambda: [train_step(model, opt, sched, g, s, cfg, gen, device) for _ in range(steps)], device)
    return steps * g.shape[0] / seconds


def forward_rate(cfg: dict, corpus: Corpus, device: torch.device, batch: int = 512, reps: int = 5) -> float:
    """Inference samples per second (evaluation cost proxy)."""
    model = build_model(cfg["arch"]).to(device).eval()
    x = encode(corpus.splits["test"].givens[:batch].to(device), cfg["arch"]["features"])
    with torch.no_grad():
        model(x)
        seconds = _timed(lambda: [model(x) for _ in range(reps)], device)
    return reps * x.shape[0] / seconds


def check(plan: dict, corpus: Corpus, out: Path, device: torch.device, log=print) -> dict:
    """Validation run: repeatability, then measured timings and a time estimate for the whole plan."""
    root = out / "check"
    if root.exists():
        shutil.rmtree(root)
    small = _subset(corpus, 2048, 512)
    check_id = plan.get("checkModel", "gnn-small")
    cfg = _config(plan, check_id)
    hashes, repeat_seconds = [], []
    for rep in range(2):
        d = root / f"repeat-{rep}"
        log(f"check: training {check_id} for 2 epochs on {len(small.splits['train'])} puzzles (repeat {rep + 1} of 2)")
        repeat_seconds.append(_timed(lambda: train_run(cfg, small, 0, d, device, max_epochs=2, log=lambda m: None), device))
        hashes.append(_state_hash(d / "best.pt"))
    log("check: timing evaluation on the full held-out cohorts")
    eval_seconds = _timed(lambda: evaluate_run(root / "repeat-0", corpus, device, plan.get("evaluation", {}), log=lambda m: None), device)
    check_fwd = forward_rate(cfg, corpus, device)

    n_train, n_val = len(corpus.splits["train"]), len(corpus.splits["val"])
    models, total = {}, 0.0
    groups = [(plan["models"], len(plan["seeds"])), (plan.get("ablations", {}).get("models", []), len(plan.get("ablations", {}).get("seeds", [])))]
    for ids, seeds in groups:
        for mid in ids:
            c = _config(plan, mid)
            log(f"check: timing {mid}")
            rate = train_rate(c, corpus, device)
            fwd = forward_rate(c, corpus, device)
            model = build_model(c["arch"]).to(device).eval()
            val_s = _timed(lambda: validation_score(model, _subset(corpus, 0, n_val), c["arch"]["features"], device), device)
            epoch_s = n_train / rate + val_s
            eval_s = eval_seconds * check_fwd / fwd
            run_s = c["train"]["maxEpochs"] * epoch_s + eval_s
            models[mid] = {
                "trainSamplesPerSecond": round(rate, 1),
                "inferenceSamplesPerSecond": round(fwd, 1),
                "epochSeconds": round(epoch_s, 1),
                "maxEpochs": c["train"]["maxEpochs"],
                "evaluationSeconds": round(eval_s, 1),
                "seeds": seeds,
                "upperBoundMinutes": round(seeds * run_s / 60, 1),
            }
            total += seeds * run_s

    policy = None
    if plan.get("policy"):
        pcfg = _config(plan, plan["policy"]["model"])
        rl = pcfg["rl"]
        log(f"check: timing 2 PPO iterations of {pcfg['id']}")
        probe = {**pcfg, "rl": {**rl, "evalEvery": 10**9}}
        it_s = _timed(lambda: train_policy(probe, corpus, 0, root / "policy", device, iterations=2, log=lambda m: None), device) / 2
        pmodel = build_model(pcfg["arch"]).to(device).eval()
        val = corpus.splits["val"].givens[: rl["evalPuzzles"]].to(device)
        val_eval_s = _timed(lambda: run_policy(pmodel, val, "argmax"), device)
        # Each training iteration above ended with one validation pass (the last iteration always evaluates once).
        train_it_s = max(it_s - val_eval_s / 2, 0.0)
        cohorts = sum(len(corpus.splits[k]) for k in ("test", "ood-search", "seed-shift"))
        final_s = 3 * val_eval_s * cohorts / max(len(val), 1)
        run_s = rl["iterations"] * train_it_s + math.ceil(rl["iterations"] / rl["evalEvery"]) * val_eval_s + final_s
        seeds = len(plan["policy"]["seeds"])
        policy = {
            "model": pcfg["id"],
            "iterationSeconds": round(train_it_s, 2),
            "validationSeconds": round(val_eval_s, 2),
            "iterations": rl["iterations"],
            "finalEvaluationSeconds": round(final_s, 1),
            "seeds": seeds,
            "upperBoundMinutes": round(seeds * run_s / 60, 1),
        }
        total += seeds * run_s

    report = {
        "device": environment(device),
        "source": fingerprint(),
        "repeat": {"model": check_id, "identical": hashes[0] == hashes[1], "stateHashes": hashes, "seconds": [round(s, 1) for s in repeat_seconds]},
        "models": models,
        "policy": policy,
        "estimate": {
            "upperBoundHours": round(total / 3600, 2),
            "note": "Measured on this device. Upper bounds assume every run uses all its epochs or iterations; early stopping usually ends sooner. Model evaluation time is scaled from the measured graph-model evaluation by inference speed.",
        },
    }
    (out / "check.json").write_text(json.dumps(report, indent=2))
    return report


class OutOfTime(Exception):
    """The session's time budget ran out; every finished step is saved and a rerun continues."""


def run(plan: dict, corpus: Corpus, out: Path, device: torch.device, log=print, stop_after_hours: float | None = None) -> dict:
    """Train and evaluate the whole plan, then write bundle.json and the outputs zip.

    With ``stop_after_hours``, stops at the next epoch or iteration boundary after that much
    time and raises OutOfTime (checkpoints are saved; rerunning continues)."""
    deadline = time.monotonic() + stop_after_hours * 3600 if stop_after_hours else None

    def in_time(result):
        if result is None or (deadline is not None and time.monotonic() > deadline):
            raise OutOfTime()
        return result

    runs_dir = out / "runs"
    settings = plan.get("evaluation", {})
    entries = []
    groups = [(plan["models"], plan["seeds"], "main"), (plan.get("ablations", {}).get("models", []), plan.get("ablations", {}).get("seeds", []), "ablation")]
    for models, seeds, role in groups:
        for mid in models:
            cfg = _config(plan, mid)
            for seed in seeds:
                key = run_key(cfg, corpus.id, seed)
                d = runs_dir / key
                summary = in_time(train_run(cfg, corpus, seed, d, device, log=log, deadline=deadline))
                evaluation = evaluate_run(d, corpus, device, settings, log=log)
                entries.append(
                    {
                        "runKey": key,
                        "modelId": mid,
                        "seed": seed,
                        "role": role,
                        "configHash": config_hash(cfg, corpus.id),
                        "selection": summary["selection"]["value"],
                        "testExactMatch": evaluation["cohorts"]["test"]["oneShot"]["masked"]["exactMatch"]["value"],
                    }
                )
    pol = plan.get("policy")
    if pol:
        cfg = _config(plan, pol["model"])
        for seed in pol["seeds"]:
            key = run_key(cfg, corpus.id, seed)
            d = runs_dir / key
            summary = in_time(train_policy(cfg, corpus, seed, d, device, log=log, deadline=deadline))
            evaluate_policy(d, corpus, device, settings, log=log)
            entries.append({"runKey": key, "modelId": pol["model"], "seed": seed, "role": "policy", "configHash": config_hash(cfg, corpus.id), "selection": summary["selection"]["value"]})
    release = {}
    for e in entries:
        if e["role"] in ("main", "policy"):
            cur = release.get(e["modelId"])
            if cur is None or e["selection"] > cur["selection"]:
                release[e["modelId"]] = e
    bundle = {
        "format": "training-outputs-1",
        "plan": plan,
        "package": __version__,
        "source": fingerprint(),
        "corpus": {"id": corpus.id, "sha256": corpus.manifest["sha256"], "splitHash": corpus.manifest["splitHash"]},
        "runs": entries,
        "release": {k: v["runKey"] for k, v in release.items()},
        "releaseRule": plan.get("release"),
        "environment": environment(device),
        "finishedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }
    (out / "bundle.json").write_text(json.dumps(bundle, indent=2))
    zpath = out / f"sudoku-lab-training-outputs-{plan['id']}.zip"
    with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED) as z:
        z.write(out / "bundle.json", "bundle.json")
        if (out / "check.json").exists():
            z.write(out / "check.json", "check.json")
        for e in entries:
            for name in ("summary.json", "evaluation.json", "log.jsonl", "best.pt"):
                z.write(runs_dir / e["runKey"] / name, f"runs/{e['runKey']}/{name}")
    log(f"wrote {zpath} ({zpath.stat().st_size / 1e6:.1f} MB)")
    return bundle


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--plan", required=True)
    ap.add_argument("--out", default=str(ROOT / "outputs"))
    ap.add_argument("--device")
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--stop-after-hours", type=float, help="Stop cleanly at the next epoch boundary after this long (for capped sessions).")
    ap.add_argument("--manifest", help="Corpus manifest path (default: the plan's, else manifests/<corpus>.json).")
    ap.add_argument("--data", help="Corpus directory (default: the plan's, else data/<corpus>/).")
    a = ap.parse_args()
    plan = json.loads(Path(a.plan).read_text())
    corpus = plan_corpus(plan, a.manifest, a.data)
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    device = pick_device(a.device)
    print(f"corpus {corpus.id}: " + ", ".join(f"{k} {len(v)}" for k, v in corpus.splits.items()) + f" on {device}")
    if a.check:
        print(json.dumps(check(plan, corpus, out, device), indent=2))
    else:
        try:
            run(plan, corpus, out, device, stop_after_hours=a.stop_after_hours)
        except OutOfTime:
            print(f"Stopped after {a.stop_after_hours} h with all progress saved in {out}. Run again (with these outputs) to continue.")


if __name__ == "__main__":
    main()
