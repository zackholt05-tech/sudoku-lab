"""Uncertainty for evaluation estimates.

Rates over puzzles (exact match, solve rate) use Wilson score intervals.
Cell-level ratios (accuracy, NLL) are clustered within puzzles, so their
intervals come from a seeded bootstrap over puzzles, not over cells.
"""

from __future__ import annotations

import math

import torch


def wilson(k: int, n: int, z: float = 1.96) -> dict:
    if n == 0:
        return {"value": None, "lo": None, "hi": None, "k": k, "n": n}
    p = k / n
    d = 1 + z * z / n
    c = (p + z * z / (2 * n)) / d
    h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return {"value": p, "lo": max(0.0, c - h), "hi": min(1.0, c + h), "k": k, "n": n}


def bootstrap_ratio(num: torch.Tensor, den: torch.Tensor, resamples: int = 1000, seed: int = 0) -> dict:
    """Ratio sum(num)/sum(den) with a 95% percentile interval from resampling puzzles."""
    num = num.double().cpu()
    den = den.double().cpu()
    n = num.shape[0]
    value = float(num.sum() / den.sum().clamp(min=1e-12)) if n else None
    if n == 0 or resamples <= 0:
        return {"value": value, "lo": None, "hi": None, "n": n}
    gen = torch.Generator().manual_seed(seed)
    idx = torch.randint(0, n, (resamples, n), generator=gen)
    ratios = num[idx].sum(dim=1) / den[idx].sum(dim=1).clamp(min=1e-12)
    lo, hi = torch.quantile(ratios, torch.tensor([0.025, 0.975], dtype=torch.float64)).tolist()
    return {"value": value, "lo": lo, "hi": hi, "n": n, "resamples": resamples}


def calibration(conf: torch.Tensor, correct: torch.Tensor, bins: int = 15) -> dict:
    """Expected calibration error with equal-width confidence bins, plus the reliability table."""
    conf = conf.double().cpu()
    correct = correct.double().cpu()
    n = conf.numel()
    edges = torch.linspace(0, 1, bins + 1, dtype=torch.float64)
    which = torch.bucketize(conf, edges[1:-1], right=True)
    table, ece = [], 0.0
    for b in range(bins):
        sel = which == b
        count = int(sel.sum())
        if count == 0:
            table.append({"lo": float(edges[b]), "hi": float(edges[b + 1]), "count": 0, "accuracy": None, "confidence": None})
            continue
        acc = float(correct[sel].mean())
        cf = float(conf[sel].mean())
        ece += count / n * abs(acc - cf)
        table.append({"lo": float(edges[b]), "hi": float(edges[b + 1]), "count": count, "accuracy": acc, "confidence": cf})
    return {"ece": ece if n else None, "bins": bins, "binning": "equal-width", "table": table, "n": n}
