"""Evaluate a finished run's selected checkpoint on held-out cohorts.

Cohorts: ``val`` (the selection split, reported for reference), ``test``
(in-distribution, evaluated once per selected checkpoint, never used for
selection or tuning), ``test-transformed`` (each test puzzle under one fixed
seeded symmetry: an equivariance check), ``ood-search`` (puzzles rating-1
cannot finish: difficulty shift) and ``seed-shift`` (an independently seeded
generator stream). Test results are also broken down by rating label and
clue band.
"""

from __future__ import annotations

import json
from pathlib import Path

import torch

from ..data.augment import apply_symmetry, random_symmetry
from ..data.corpus import Corpus, Split
from ..models.registry import build_model, parameter_count
from ..training.env import atomic_write_text
from .metrics import greedy_decode, greedy_summary, latency, masked_logits, one_shot, predict, round_accuracy

COHORTS = ("val", "test", "test-transformed", "ood-search", "seed-shift")


def _band(clues: int, bands: list[list[int]]) -> str:
    for lo, hi in bands:
        if lo <= clues <= hi:
            return f"{lo}-{hi}"
    return "other"


def cohort_tensors(corpus: Corpus, name: str, transform_seed: int) -> Split:
    if name != "test-transformed":
        return corpus.splits[name]
    base = corpus.splits["test"]
    gen = torch.Generator().manual_seed(transform_seed)
    index, relabel = random_symmetry(len(base), gen, torch.device("cpu"))
    return Split(
        name,
        list(base.ids),
        apply_symmetry(base.givens, index, relabel),
        apply_symmetry(base.solution, index, relabel),
        list(base.labels),
        list(base.clues),
        list(base.groups),
    )


def evaluate_run(run_dir: Path, corpus: Corpus, device: torch.device, settings: dict, log=print) -> dict:
    run_dir = Path(run_dir)
    out_path = run_dir / "evaluation.json"
    if out_path.exists():
        return json.loads(out_path.read_text())
    summary = json.loads((run_dir / "summary.json").read_text())
    cfg = summary["config"]
    features = cfg["arch"]["features"]
    model = build_model(cfg["arch"]).to(device)
    model.load_state_dict(torch.load(run_dir / "best.pt", map_location=device, weights_only=True))
    model.eval()
    resamples, bins = settings.get("bootstrap", 1000), settings.get("eceBins", 15)
    bands = corpus.manifest["config"]["clueBands"]
    result: dict = {"runKey": summary["runKey"], "modelId": cfg["id"], "seed": summary["seed"], "cohorts": {}, "breakdown": {}}
    for name in COHORTS:
        split = cohort_tensors(corpus, name, settings.get("transformSeed", 7))
        if len(split) == 0:
            continue
        log(f"{run_dir.name}: evaluating {name} ({len(split)} puzzles)")
        preds = predict(model, split.givens, features, device)
        entry = {"oneShot": one_shot(preds["logits"], split.givens, split.solution, resamples, 0, bins)}
        if "round_logits" in preds:
            entry["roundAccuracy"] = round_accuracy(preds["round_logits"], split.givens, split.solution)
        greedy = greedy_decode(model, split.givens, features, device)
        entry["greedy"] = greedy_summary(greedy)
        result["cohorts"][name] = entry
        if name == "test":
            empty = split.givens == 0
            pred = masked_logits(preds["logits"], split.givens).argmax(-1)
            exact = ((pred == split.solution - 1) | ~empty).all(dim=1)
            for key, values in (("label", split.labels), ("clueBand", [_band(c, bands) for c in split.clues])):
                groups: dict[str, list[int]] = {}
                for i, v in enumerate(values):
                    groups.setdefault(v, []).append(i)
                result["breakdown"][key] = {
                    v: {
                        "puzzles": len(ix),
                        "exactMatch": float(exact[ix].float().mean()),
                        "greedySolveRate": float(greedy["solved"][ix].float().mean()),
                    }
                    for v, ix in sorted(groups.items())
                }
    result["footprint"] = {
        "parameters": parameter_count(model),
        "stateDictBytes": (run_dir / "best.pt").stat().st_size,
        "latency": [latency(model, features, device, 1), latency(model, features, device, 256)],
    }
    atomic_write_text(out_path, json.dumps(result, indent=2))
    return result
