import math

import torch
from torch import nn

from sudoku_research.evaluation.metrics import greedy_decode, one_shot, round_accuracy
from sudoku_research.evaluation.stats import bootstrap_ratio, calibration, wilson


class Oracle(nn.Module):
    """Returns large logits for a fixed solution: a perfect predictor for one board set."""

    def __init__(self, solutions: torch.Tensor, scale: float = 10.0):
        super().__init__()
        self.solutions = solutions
        self.scale = scale
        self.calls = 0

    def forward(self, x):
        b = x.shape[0]
        sol = self.solutions[self.calls : self.calls + b] if b != self.solutions.shape[0] else self.solutions
        return {"logits": torch.nn.functional.one_hot(sol - 1, 9).float() * self.scale}


def test_wilson_and_bootstrap():
    w = wilson(50, 100)
    assert abs(w["value"] - 0.5) < 1e-12 and 0.40 < w["lo"] < 0.41 and 0.59 < w["hi"] < 0.60
    assert wilson(0, 0)["value"] is None
    b = bootstrap_ratio(torch.tensor([1.0, 2, 3]), torch.tensor([2.0, 2, 4]), 200, 0)
    assert abs(b["value"] - 0.75) < 1e-12 and b["lo"] <= b["value"] <= b["hi"]


def test_calibration_perfect_and_overconfident():
    conf = torch.tensor([0.95] * 100)
    assert calibration(conf, torch.ones(100))["ece"] < 0.051
    assert abs(calibration(conf, torch.zeros(100))["ece"] - 0.95) < 1e-6


def test_one_shot_oracle_and_corrupted(tiny_corpus):
    t = tiny_corpus.splits["test"]
    logits = torch.nn.functional.one_hot(t.solution - 1, 9).float() * 10
    m = one_shot(logits, t.givens, t.solution, resamples=50)
    for kind in ("raw", "masked"):
        assert m[kind]["cellAccuracy"]["value"] == 1.0
        assert m[kind]["exactMatch"]["value"] == 1.0 and m[kind]["validSolve"]["value"] == 1.0
        assert m[kind]["violationRate"]["value"] == 0.0
    assert m["masked"]["nll"]["value"] <= m["raw"]["nll"]["value"]
    uniform = one_shot(torch.zeros_like(logits), t.givens, t.solution, resamples=50)
    assert math.isclose(uniform["raw"]["nll"]["value"], math.log(9), rel_tol=1e-6)
    assert uniform["masked"]["nll"]["value"] < math.log(9)


def test_round_accuracy_shape(tiny_corpus):
    t = tiny_corpus.splits["test"]
    good = torch.nn.functional.one_hot(t.solution - 1, 9).float()
    rounds = torch.stack([torch.zeros_like(good), good], dim=1)
    acc = round_accuracy(rounds, t.givens, t.solution)
    assert len(acc) == 2 and acc[1] == 1.0 and acc[0] < 1.0


def test_greedy_decoding_with_oracle_solves_everything(tiny_corpus):
    t = tiny_corpus.splits["test"]

    class BoardOracle(nn.Module):
        def forward(self, x):
            # Find each row's puzzle by matching the given cells, then return its solution.
            boards = x[..., :10].argmax(-1)
            out = []
            for b in boards:
                k = int(((t.givens == 0) | (t.givens == b)).all(1).float().argmax())
                out.append(torch.nn.functional.one_hot(t.solution[k] - 1, 9).float() * 10)
            return {"logits": torch.stack(out)}

    res = greedy_decode(BoardOracle(), t.givens, "cells-onehot-cand-v1", torch.device("cpu"), batch=4)
    assert bool(res["solved"].all()) and not bool(res["deadEnd"].any())
    assert torch.equal(res["steps"], (t.givens == 0).sum(1))
