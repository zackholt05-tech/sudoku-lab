"""Train one (model config, seed) run with early stopping on validation.

Outputs in ``out_dir``: ``log.jsonl`` (one line per epoch), ``best.pt`` (the
selected state_dict), ``checkpoint.pt`` (everything needed to resume after
an interrupted session) and ``summary.json`` once the run has finished. A
finished run is never retrained; an interrupted one resumes from its last
completed epoch with the same data order.

Model selection uses validation masked cell accuracy only; the test split is
never touched here.
"""

from __future__ import annotations

import json
import math
import time
from pathlib import Path

import torch

from ..data.augment import apply_symmetry, random_symmetry, reveal
from ..data.corpus import Corpus
from ..data.features import encode
from ..evaluation.metrics import masked_logits, predict
from ..models.registry import build_model, parameter_count
from ..provenance import fingerprint
from .env import atomic_save, atomic_write_text, check_resume_source, environment, restore_rng_state, rng_state, set_determinism, trim_log
from .loss import model_loss


def _schedule(total: int, warmup: int):
    def f(step: int) -> float:
        if step < warmup:
            return (step + 1) / max(1, warmup)
        p = (step - warmup) / max(1, total - warmup)
        return 0.5 * (1 + math.cos(math.pi * min(1.0, p)))

    return f


def validation_score(model, corpus: Corpus, features: str, device: torch.device) -> dict:
    va = corpus.splits["val"]
    logits = predict(model, va.givens, features, device)["logits"]
    empty = va.givens == 0
    pred = masked_logits(logits, va.givens).argmax(dim=-1)
    correct = (pred == va.solution - 1) & empty
    return {
        "cellAccuracy": float(correct.sum() / empty.sum()),
        "exactMatch": float((correct.sum(dim=1) == empty.sum(dim=1)).float().mean()),
    }


def train_step(model, opt, sched, givens: torch.Tensor, solution: torch.Tensor, cfg: dict, gen: torch.Generator, device: torch.device) -> float:
    """One optimizer step on a batch, including augmentation and feature encoding. Returns the loss."""
    t = cfg["train"]
    aug = t["augment"]
    g, s = givens, solution
    if aug["symmetry"]:
        index, relabel = random_symmetry(g.shape[0], gen, device)
        g, s = apply_symmetry(g, index, relabel), apply_symmetry(s, index, relabel)
    g = reveal(g, s, aug["revealProb"], aug["revealMax"], gen)
    out = model(encode(g, cfg["arch"]["features"]))
    loss = model_loss(out, s, g == 0, t["deepSupervision"])
    opt.zero_grad(set_to_none=True)
    loss.backward()
    torch.nn.utils.clip_grad_norm_(model.parameters(), t["gradClip"])
    opt.step()
    sched.step()
    return float(loss.detach())


def train_run(
    cfg: dict,
    corpus: Corpus,
    seed: int,
    out_dir: Path,
    device: torch.device,
    max_epochs: int | None = None,
    log=print,
    session_epochs: int | None = None,
    deadline: float | None = None,
) -> dict | None:
    """Train (or resume) a run. Returns None, with a checkpoint saved, if it stops early:
    after ``session_epochs`` epochs in this call, or once ``deadline`` (a ``time.monotonic()``
    value) has passed at an epoch boundary."""
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    summary_path = out_dir / "summary.json"
    if summary_path.exists():
        return json.loads(summary_path.read_text())

    set_determinism(seed)
    source = fingerprint()
    t = cfg["train"]
    features = cfg["arch"]["features"]
    epochs = max_epochs if max_epochs is not None else t["maxEpochs"]
    model = build_model(cfg["arch"]).to(device)
    opt = torch.optim.AdamW(model.parameters(), lr=t["lr"], weight_decay=t["weightDecay"])
    tr = corpus.splits["train"]
    n = len(tr)
    steps_per_epoch = math.ceil(n / t["batch"])
    total = steps_per_epoch * epochs
    sched = torch.optim.lr_scheduler.LambdaLR(opt, _schedule(total, int(total * t["warmupFrac"])))
    gen = torch.Generator().manual_seed(seed)

    start_epoch, best, best_epoch, stale, train_seconds, seen = 0, -1.0, -1, 0, 0.0, 0
    ckpt_path = out_dir / "checkpoint.pt"
    if ckpt_path.exists():
        ck = torch.load(ckpt_path, map_location="cpu", weights_only=False)
        check_resume_source(ck, source, out_dir)
        model.load_state_dict(ck["model"])
        opt.load_state_dict(ck["opt"])
        sched.load_state_dict(ck["sched"])
        gen.set_state(ck["gen"])
        restore_rng_state(ck["rng"])
        start_epoch, best, best_epoch, stale = ck["epoch"], ck["best"], ck["best_epoch"], ck["stale"]
        train_seconds, seen = ck["train_seconds"], ck["seen"]
        trim_log(out_dir / "log.jsonl", "epoch", start_epoch)
        log(f"resuming {out_dir.name} at epoch {start_epoch}")

    for epoch in range(start_epoch, epochs):
        if stale >= t["patience"]:
            break
        if session_epochs is not None and epoch - start_epoch >= session_epochs:
            return None
        if deadline is not None and time.monotonic() > deadline:
            return None
        model.train()
        t0 = time.perf_counter()
        order = torch.randperm(n, generator=gen)
        loss_sum = 0.0
        for k in range(steps_per_epoch):
            idx = order[k * t["batch"] : (k + 1) * t["batch"]]
            loss_sum += train_step(model, opt, sched, tr.givens[idx].to(device), tr.solution[idx].to(device), cfg, gen, device)
        if device.type == "cuda":
            torch.cuda.synchronize()
        epoch_seconds = time.perf_counter() - t0
        train_seconds += epoch_seconds
        seen += n
        val = validation_score(model, corpus, features, device)
        improved = val["cellAccuracy"] > best
        if improved:
            best, best_epoch, stale = val["cellAccuracy"], epoch, 0
            atomic_save(model.state_dict(), out_dir / "best.pt")
        else:
            stale += 1
        entry = {"epoch": epoch, "loss": loss_sum / steps_per_epoch, "val": val, "lr": sched.get_last_lr()[0], "seconds": epoch_seconds, "improved": improved}
        with open(out_dir / "log.jsonl", "a", encoding="utf8") as f:
            f.write(json.dumps(entry) + "\n")
        log(f"{out_dir.name} epoch {epoch}: loss {entry['loss']:.4f} val acc {val['cellAccuracy']:.4f} exact {val['exactMatch']:.4f} ({epoch_seconds:.1f}s)")
        atomic_save(
            {
                "model": model.state_dict(),
                "opt": opt.state_dict(),
                "sched": sched.state_dict(),
                "gen": gen.get_state(),
                "rng": rng_state(),
                "source": source,
                "epoch": epoch + 1,
                "best": best,
                "best_epoch": best_epoch,
                "stale": stale,
                "train_seconds": train_seconds,
                "seen": seen,
            },
            ckpt_path,
        )

    summary = {
        "runKey": out_dir.name,
        "modelId": cfg["id"],
        "modelVersion": cfg["version"],
        "config": cfg,
        "corpus": corpus.id,
        "corpusSha256": corpus.manifest["sha256"],
        "splitHash": corpus.manifest["splitHash"],
        "seed": seed,
        "epochsRun": sum(1 for _ in open(out_dir / "log.jsonl", encoding="utf8")),
        "maxEpochs": epochs,
        "bestEpoch": best_epoch,
        "selection": {"metric": "val masked cell accuracy", "value": best},
        "trainSeconds": train_seconds,
        "samplesPerSecond": seen / train_seconds if train_seconds else None,
        "parameters": parameter_count(model),
        "environment": environment(device),
        "source": source,
    }
    atomic_write_text(summary_path, json.dumps(summary, indent=2))
    ckpt_path.unlink(missing_ok=True)
    return summary
