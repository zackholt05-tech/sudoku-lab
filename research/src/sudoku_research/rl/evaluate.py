"""Evaluate placement policies on held-out puzzles.

The trained policy is evaluated twice, separately: ``argmax`` (deterministic)
and ``sample`` (seeded sampling from the masked distribution). A uniformly
random legal policy is reported as a baseline; it is not a trained model.
"""

from __future__ import annotations

import json
from pathlib import Path

import torch

from ..data.corpus import Corpus
from ..evaluation.stats import wilson
from ..models.registry import build_model
from ..training.env import atomic_write_text
from .env import PlacementEnv

NEG = -1e9


@torch.no_grad()
def run_policy(model, givens: torch.Tensor, mode: str, seed: int = 0, batch: int = 512) -> dict[str, torch.Tensor]:
    """mode: 'argmax', 'sample' (model) or 'random' (uniform legal baseline; model ignored)."""
    gen = torch.Generator(device=givens.device).manual_seed(seed)
    results: dict[str, list[torch.Tensor]] = {"success": [], "dead": [], "steps": []}
    if model is not None:
        model.eval()
    for i in range(0, givens.shape[0], batch):
        env = PlacementEnv(givens[i : i + batch])
        while not bool(env.done.all()):
            legal = env.legal()
            if mode == "random":
                logits = torch.zeros_like(legal, dtype=torch.float32)
            else:
                logits = model(env.features())["action_logits"].reshape(-1, 729)
            logits = logits.masked_fill(~legal, NEG)
            if mode == "argmax":
                a = logits.argmax(dim=1)
            else:
                probs = torch.softmax(logits, dim=1)
                probs = torch.where(env.done.unsqueeze(1), torch.full_like(probs, 1 / 729), probs)
                a = torch.multinomial(probs, 1, generator=gen).squeeze(1)
            env.step(torch.where(env.done, torch.zeros_like(a), a))
        results["success"].append(env.success.cpu())
        results["dead"].append(env.dead.cpu())
        results["steps"].append(env.steps.cpu())
    return {k: torch.cat(v) for k, v in results.items()}


def summarize(res: dict[str, torch.Tensor]) -> dict:
    n = res["success"].shape[0]
    reward = res["success"].float() - res["dead"].float()
    return {
        "successRate": wilson(int(res["success"].sum()), n),
        "deadEndRate": wilson(int(res["dead"].sum()), n),
        "meanActions": float(res["steps"].float().mean()) if n else None,
        "meanReward": float(reward.mean()) if n else None,
    }


def evaluate_policy(run_dir: Path, corpus: Corpus, device: torch.device, settings: dict, log=print) -> dict:
    run_dir = Path(run_dir)
    out_path = run_dir / "evaluation.json"
    if out_path.exists():
        return json.loads(out_path.read_text())
    summary = json.loads((run_dir / "summary.json").read_text())
    model = build_model(summary["config"]["arch"]).to(device)
    model.load_state_dict(torch.load(run_dir / "best.pt", map_location=device, weights_only=True))
    seed = settings.get("sampleSeed", 0)
    out: dict = {"runKey": summary["runKey"], "modelId": summary["modelId"], "seed": summary["seed"], "cohorts": {}}
    for name in ("test", "ood-search", "seed-shift"):
        g = corpus.splits[name].givens.to(device)
        if g.shape[0] == 0:
            continue
        log(f"{run_dir.name}: evaluating policy on {name} ({g.shape[0]} puzzles)")
        out["cohorts"][name] = {
            "argmax": summarize(run_policy(model, g, "argmax")),
            "sample": {**summarize(run_policy(model, g, "sample", seed)), "seed": seed},
            "randomLegalBaseline": {**summarize(run_policy(None, g, "random", seed)), "seed": seed},
        }
    atomic_write_text(out_path, json.dumps(out, indent=2))
    return out
