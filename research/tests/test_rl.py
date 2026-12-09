import json

import pytest
import torch

from sudoku_research.models.registry import build_model
from sudoku_research.rl.env import PlacementEnv
from sudoku_research.rl.evaluate import run_policy, summarize
from sudoku_research.rl.train import train_policy


def test_env_masks_transitions_and_terminals(tiny_corpus):
    t = tiny_corpus.splits["test"]
    env = PlacementEnv(t.givens[:2].clone())
    legal = env.legal()
    assert legal.shape == (2, 729)
    filled = (t.givens[:2] > 0).repeat_interleave(9, dim=1)
    assert not bool((legal & filled).any())
    # Playing the solution digit by digit always succeeds with reward +1 at the end.
    total = torch.zeros(2)
    while not bool(env.done.all()):
        cell = (env.board == 0).float().argmax(1)
        a = cell * 9 + t.solution[:2].gather(1, cell.unsqueeze(1)).squeeze(1) - 1
        r, _ = env.step(torch.where(env.done, torch.zeros_like(a), a))
        total += r
    assert bool(env.success.all()) and torch.equal(total, torch.ones(2))
    with pytest.raises(ValueError):
        PlacementEnv(t.givens[:1].clone()).step(torch.tensor([int((t.givens[0] > 0).float().argmax()) * 9]))


def test_random_baseline_and_policy_rollouts_terminate(tiny_corpus):
    g = tiny_corpus.splits["test"].givens
    rnd = summarize(run_policy(None, g, "random", seed=0))
    assert 0 <= rnd["successRate"]["value"] <= 1
    model = build_model({"family": "policy", "features": "cells-onehot-cand-v1", "width": 8, "rounds": 2})
    res = run_policy(model, g, "argmax")
    assert bool((res["success"] | res["dead"]).all())


def test_policy_training_smoke(tmp_path, tiny_corpus):
    cfg = {
        "id": "policy-tiny",
        "version": "0.0.1",
        "arch": {"family": "policy", "features": "cells-onehot-cand-v1", "width": 8, "rounds": 2},
        "rl": {"iterations": 2, "episodes": 8, "evalEvery": 1, "evalPuzzles": 4, "minibatch": 64},
    }
    s = train_policy(cfg, tiny_corpus, 0, tmp_path / "p", torch.device("cpu"), log=lambda m: None)
    assert s["bestIteration"] >= 0 and (tmp_path / "p" / "best.pt").exists()
    assert len((tmp_path / "p" / "log.jsonl").read_text().splitlines()) == 2
    json.dumps(s)


def test_policy_resume_matches_uninterrupted_training(tmp_path, tiny_corpus, monkeypatch):
    import hashlib

    import sudoku_research.rl.train as rl_train

    cfg = {
        "id": "policy-tiny",
        "version": "0.0.1",
        "arch": {"family": "policy", "features": "cells-onehot-cand-v1", "width": 8, "rounds": 2},
        "rl": {"iterations": 3, "episodes": 8, "evalEvery": 1, "evalPuzzles": 4, "minibatch": 64},
    }
    dev = torch.device("cpu")

    def digest(p):
        sd = torch.load(p, weights_only=True)
        return hashlib.sha256(b"".join(sd[k].numpy().tobytes() for k in sorted(sd))).hexdigest()

    full = train_policy(cfg, tiny_corpus, 0, tmp_path / "full", dev, log=lambda m: None)
    # The deadline check passes before iteration 0 and fails before iteration 1.
    clock = iter([0.0, 10.0])
    real = rl_train.time.monotonic
    monkeypatch.setattr(rl_train.time, "monotonic", lambda: next(clock, 10.0))
    assert train_policy(cfg, tiny_corpus, 0, tmp_path / "cut", dev, log=lambda m: None, deadline=5.0) is None
    monkeypatch.setattr(rl_train.time, "monotonic", real)
    resumed = train_policy(cfg, tiny_corpus, 0, tmp_path / "cut", dev, log=lambda m: None)
    assert digest(tmp_path / "cut" / "best.pt") == digest(tmp_path / "full" / "best.pt")
    assert resumed["bestIteration"] == full["bestIteration"]
    assert len((tmp_path / "cut" / "log.jsonl").read_text().splitlines()) == 3
