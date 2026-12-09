"""Evaluation metrics for cell predictors.

Definitions (all over unresolved cells, i.e. cells empty in the input):
- cell accuracy: argmax digit equals the solution digit.
- exact match: every unresolved cell correct in a one-shot prediction.
- valid solve: the completed board satisfies the givens and every row,
  column and box. For unique puzzles this coincides with exact match for
  one-shot output; it is reported separately because it is checked by the
  classical validator, not against the stored solution.
- violation rate: share of one-shot boards with any duplicated digit in a
  unit; ``meanConflicts`` counts duplicated (unit, digit) pairs per board.
- NLL: mean negative log-likelihood of the solution digit. ``raw`` uses the
  softmax over all 9 digits; ``masked`` renormalizes over the candidates
  legal in the input state (the solution digit is always among them).
- calibration: ECE of the top-1 confidence, raw and masked.
- greedy decoding: repeatedly place the single most confident legal digit
  (masked), recomputing after each placement, until the board is complete
  (solved) or some empty cell has no candidate (dead end). Complete boards
  are verified by the classical validator.
"""

from __future__ import annotations

import time

import torch
import torch.nn.functional as F

from ..data.board import conflicts, is_valid_solution
from ..data.features import candidates, dead_cells, encode
from .stats import bootstrap_ratio, calibration, wilson

NEG = -1e9


@torch.no_grad()
def predict(model, givens: torch.Tensor, features: str, device: torch.device, batch: int = 512) -> dict[str, torch.Tensor]:
    model.eval()
    outs: dict[str, list[torch.Tensor]] = {}
    for i in range(0, givens.shape[0], batch):
        g = givens[i : i + batch].to(device)
        out = model(encode(g, features))
        for k in ("logits", "round_logits"):
            if k in out:
                outs.setdefault(k, []).append(out[k].float().cpu())
    return {k: torch.cat(v) for k, v in outs.items()}


def masked_logits(logits: torch.Tensor, givens: torch.Tensor) -> torch.Tensor:
    return logits.masked_fill(~candidates(givens), NEG)


def one_shot(logits: torch.Tensor, givens: torch.Tensor, solution: torch.Tensor, resamples: int = 1000, seed: int = 0, bins: int = 15) -> dict:
    empty = givens == 0
    target = solution - 1
    n = givens.shape[0]
    out: dict = {"puzzles": n, "unresolvedCells": int(empty.sum())}
    for kind, lg in (("raw", logits), ("masked", masked_logits(logits, givens))):
        logp = F.log_softmax(lg, dim=-1)
        pred = lg.argmax(dim=-1)
        correct = (pred == target) & empty
        board = torch.where(empty, pred + 1, givens)
        nll = -logp.gather(-1, target.unsqueeze(-1)).squeeze(-1) * empty
        exact = correct.sum(dim=1) == empty.sum(dim=1)
        valid = is_valid_solution(board, givens)
        nconf = conflicts(board)
        conf = logp.exp().amax(dim=-1)
        out[kind] = {
            "cellAccuracy": bootstrap_ratio(correct.sum(dim=1), empty.sum(dim=1), resamples, seed),
            "exactMatch": wilson(int(exact.sum()), n),
            "validSolve": wilson(int(valid.sum()), n),
            "violationRate": wilson(int((nconf > 0).sum()), n),
            "meanConflicts": float(nconf.float().mean()) if n else None,
            "nll": bootstrap_ratio(nll.sum(dim=1), empty.sum(dim=1), resamples, seed),
            "calibration": calibration(conf[empty], (pred == target)[empty], bins),
        }
    return out


def round_accuracy(round_logits: torch.Tensor, givens: torch.Tensor, solution: torch.Tensor) -> list[float]:
    """Masked cell accuracy of each exported round's logits (deep-supervised models)."""
    empty = givens == 0
    cand = candidates(givens).unsqueeze(1)
    pred = round_logits.masked_fill(~cand, NEG).argmax(dim=-1)
    correct = (pred == (solution - 1).unsqueeze(1)) & empty.unsqueeze(1)
    return (correct.sum(dim=(0, 2)).double() / empty.sum().clamp(min=1)).tolist()


@torch.no_grad()
def greedy_decode(model, givens: torch.Tensor, features: str, device: torch.device, batch: int = 512) -> dict[str, torch.Tensor]:
    model.eval()
    solved, dead, steps = [], [], []
    for i in range(0, givens.shape[0], batch):
        g0 = givens[i : i + batch].to(device)
        board = g0.clone()
        b = board.shape[0]
        active = torch.ones(b, dtype=torch.bool, device=device)
        n_steps = torch.zeros(b, dtype=torch.int64, device=device)
        stuck = torch.zeros(b, dtype=torch.bool, device=device)
        for _ in range(81):
            empty = board == 0
            active &= empty.any(dim=1) & ~stuck
            if not bool(active.any()):
                break
            logits = model(encode(board, features))["logits"].float()
            probs = torch.softmax(masked_logits(logits, board), dim=-1)
            conf, digit = probs.max(dim=-1)
            conf = conf.masked_fill(~empty, -1.0)
            cell = conf.argmax(dim=1)
            rows = torch.arange(b, device=device)
            place = active
            board[rows[place], cell[place]] = digit[rows, cell][place] + 1
            n_steps += place.long()
            stuck |= dead_cells(board).any(dim=1)
        solved.append(is_valid_solution(board, g0).cpu())
        dead.append(stuck.cpu())
        steps.append(n_steps.cpu())
    return {"solved": torch.cat(solved), "deadEnd": torch.cat(dead), "steps": torch.cat(steps)}


def greedy_summary(res: dict[str, torch.Tensor]) -> dict:
    n = res["solved"].shape[0]
    return {
        "solveRate": wilson(int(res["solved"].sum()), n),
        "deadEndRate": wilson(int(res["deadEnd"].sum()), n),
        "meanSteps": float(res["steps"].float().mean()) if n else None,
    }


@torch.no_grad()
def latency(model, features: str, device: torch.device, batch: int, repeats: int = 20) -> dict:
    """Median forward time on this device (not the browser), for footprint context only."""
    model.eval()
    x = encode(torch.zeros(batch, 81, dtype=torch.int64, device=device), features)
    for _ in range(3):
        model(x)
    times = []
    for _ in range(repeats):
        if device.type == "cuda":
            torch.cuda.synchronize()
        t = time.perf_counter()
        model(x)
        if device.type == "cuda":
            torch.cuda.synchronize()
        times.append((time.perf_counter() - t) * 1000)
    times.sort()
    return {"batch": batch, "medianMs": times[len(times) // 2], "device": str(device)}
