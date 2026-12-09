"""Train the masked placement policy with PPO (clipped objective, value baseline).

Episodes are rolled out without gradients, storing states, actions, legal
masks and old log-probabilities; the update recomputes them in minibatches,
so memory does not grow with episode length. Returns are undiscounted
terminal rewards. A curriculum reveals extra solution cells early in
training (easier boards) and anneals to the plain puzzles; it is recorded in
the config. Checkpoints are selected on validation success (argmax policy).
"""

from __future__ import annotations

import json
import time
from pathlib import Path

import torch

from ..data.augment import apply_symmetry, random_symmetry, reveal
from ..data.corpus import Corpus
from ..models.registry import build_model, parameter_count
from ..data.features import encode
from ..training.config import with_rl_defaults
from ..provenance import fingerprint
from ..training.env import atomic_save, atomic_write_text, check_resume_source, environment, restore_rng_state, rng_state, set_determinism, trim_log
from .env import FEATURES, PlacementEnv
from .evaluate import run_policy

NEG = -1e9


def _features(boards: torch.Tensor) -> torch.Tensor:
    return encode(boards, FEATURES)



def _rollout(model, givens: torch.Tensor):
    env = PlacementEnv(givens)
    states, actions, masks, logps, owners = [], [], [], [], []
    with torch.no_grad():
        while not bool(env.done.all()):
            legal = env.legal()
            live = ~env.done
            out = model(env.features())
            logits = out["action_logits"].reshape(-1, 729).masked_fill(~legal, NEG)
            dist = torch.distributions.Categorical(logits=logits)
            a = dist.sample()
            a = torch.where(live, a, torch.zeros_like(a))
            idx = live.nonzero().squeeze(1)
            states.append(env.board[idx].clone())
            actions.append(a[idx])
            masks.append(legal[idx])
            logps.append(dist.log_prob(a)[idx])
            owners.append(idx)
            env.step(a)
    ret = torch.where(env.success, 1.0, torch.where(env.dead, -1.0, 0.0))
    owner = torch.cat(owners)
    return torch.cat(states), torch.cat(actions), torch.cat(masks), torch.cat(logps), ret[owner], env


def train_policy(
    cfg: dict,
    corpus: Corpus,
    seed: int,
    out_dir: Path,
    device: torch.device,
    iterations: int | None = None,
    log=print,
    deadline: float | None = None,
) -> dict | None:
    """Train (or resume) a policy. Returns None, with a checkpoint saved, if ``deadline``
    (a ``time.monotonic()`` value) passes before training finishes."""
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    if (out_dir / "summary.json").exists():
        return json.loads((out_dir / "summary.json").read_text())
    set_determinism(seed)
    source = fingerprint()
    rl = with_rl_defaults(cfg.get("rl", {}))
    total = iterations if iterations is not None else rl["iterations"]
    model = build_model(cfg["arch"]).to(device)
    opt = torch.optim.Adam(model.parameters(), lr=rl["lr"])
    gen = torch.Generator().manual_seed(seed)
    tr, va = corpus.splits["train"], corpus.splits["val"]
    val_givens = va.givens[: rl["evalPuzzles"]].to(device)
    start, best, best_it, seconds = 0, -1.0, -1, 0.0
    ck_path = out_dir / "checkpoint.pt"
    if ck_path.exists():
        ck = torch.load(ck_path, map_location="cpu", weights_only=False)
        check_resume_source(ck, source, out_dir)
        model.load_state_dict(ck["model"])
        opt.load_state_dict(ck["opt"])
        gen.set_state(ck["gen"])
        restore_rng_state(ck["rng"])
        start, best, best_it, seconds = ck["it"], ck["best"], ck["best_it"], ck["seconds"]
        trim_log(out_dir / "log.jsonl", "iteration", start)
        log(f"resuming {out_dir.name} at iteration {start}")
    cur = rl["curriculum"]
    for it in range(start, total):
        if deadline is not None and time.monotonic() > deadline:
            return None
        t0 = time.perf_counter()
        idx = torch.randint(0, len(tr), (rl["episodes"],), generator=gen)
        g, s = tr.givens[idx].to(device), tr.solution[idx].to(device)
        index, relabel = random_symmetry(g.shape[0], gen, device)
        g, s = apply_symmetry(g, index, relabel), apply_symmetry(s, index, relabel)
        p = cur["revealProbStart"] * max(0.0, 1 - it / max(1, cur["annealFrac"] * total))
        g = reveal(g, s, p, cur["revealMax"], gen)
        model.eval()
        states, actions, masks, old_logp, returns, env = _rollout(model, g)
        model.train()
        with torch.no_grad():
            values = torch.cat([model(_features(states[i : i + rl["minibatch"]]))["value"].squeeze(-1) for i in range(0, len(states), rl["minibatch"])])
        adv = returns - values
        adv = (adv - adv.mean()) / (adv.std() + 1e-8)
        n = len(states)
        for _ in range(rl["ppoEpochs"]):
            order = torch.randperm(n, generator=gen).to(device)
            for i in range(0, n, rl["minibatch"]):
                mb = order[i : i + rl["minibatch"]]
                out = model(_features(states[mb]))
                logits = out["action_logits"].reshape(-1, 729).masked_fill(~masks[mb], NEG)
                dist = torch.distributions.Categorical(logits=logits)
                logp = dist.log_prob(actions[mb])
                ratio = torch.exp(logp - old_logp[mb])
                pol = -torch.min(ratio * adv[mb], ratio.clamp(1 - rl["clip"], 1 + rl["clip"]) * adv[mb]).mean()
                val = (out["value"].squeeze(-1) - returns[mb]).pow(2).mean()
                loss = pol + rl["valueCoef"] * val - rl["entropyCoef"] * dist.entropy().mean()
                opt.zero_grad(set_to_none=True)
                loss.backward()
                torch.nn.utils.clip_grad_norm_(model.parameters(), rl["gradClip"])
                opt.step()
        seconds += time.perf_counter() - t0
        entry = {"iteration": it, "revealProb": p, "trainSuccess": float(env.success.float().mean()), "trainDeadEnd": float(env.dead.float().mean()), "states": n}
        if (it + 1) % rl["evalEvery"] == 0 or it + 1 == total:
            res = run_policy(model, val_givens, mode="argmax")
            entry["valSuccess"] = float(res["success"].float().mean())
            if entry["valSuccess"] > best:
                best, best_it = entry["valSuccess"], it
                atomic_save(model.state_dict(), out_dir / "best.pt")
            log(f"{out_dir.name} it {it}: train success {entry['trainSuccess']:.3f} val success {entry['valSuccess']:.3f}")
        with open(out_dir / "log.jsonl", "a", encoding="utf8") as f:
            f.write(json.dumps(entry) + "\n")
        atomic_save({"model": model.state_dict(), "opt": opt.state_dict(), "gen": gen.get_state(), "rng": rng_state(), "source": source, "it": it + 1, "best": best, "best_it": best_it, "seconds": seconds}, ck_path)
    summary = {
        "runKey": out_dir.name,
        "modelId": cfg["id"],
        "modelVersion": cfg["version"],
        "config": {**cfg, "rl": rl},
        "corpus": corpus.id,
        "corpusSha256": corpus.manifest["sha256"],
        "splitHash": corpus.manifest["splitHash"],
        "seed": seed,
        "iterations": total,
        "bestIteration": best_it,
        "selection": {"metric": "val success, argmax policy", "value": best, "puzzles": len(val_givens)},
        "trainSeconds": seconds,
        "parameters": parameter_count(model),
        "environment": environment(device),
        "source": source,
    }
    atomic_write_text(out_dir / "summary.json", json.dumps(summary, indent=2))
    ck_path.unlink(missing_ok=True)
    return summary

