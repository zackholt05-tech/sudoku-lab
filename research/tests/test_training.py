import hashlib
import json

import pytest
import torch

from sudoku_research.training.config import config_hash, load_model_config, run_key
from sudoku_research.training.train import train_run

CFG = {
    "id": "gnn-tiny",
    "version": "0.0.1",
    "arch": {"family": "gnn", "features": "cells-onehot-cand-v1", "width": 16, "rounds": 2},
    "train": {"batch": 32, "maxEpochs": 2, "patience": 5},
}


def _cfg(tmp_path):
    p = tmp_path / "gnn-tiny.json"
    p.write_text(json.dumps(CFG))
    return load_model_config(p)


def _hash(path):
    sd = torch.load(path, weights_only=True)
    h = hashlib.sha256()
    for k in sorted(sd):
        h.update(sd[k].numpy().tobytes())
    return h.hexdigest()


def test_config_hash_ignores_seed_and_tracks_corpus(tmp_path):
    cfg = _cfg(tmp_path)
    assert run_key(cfg, "tiny", 0) != run_key(cfg, "tiny", 1)
    assert config_hash(cfg, "tiny") != config_hash(cfg, "other")
    assert cfg["train"]["augment"]["symmetry"] is True


def test_smoke_training_is_deterministic_and_resumable(tmp_path, tiny_corpus):
    cfg = _cfg(tmp_path)
    dev = torch.device("cpu")
    a = train_run(cfg, tiny_corpus, 0, tmp_path / "a", dev, log=lambda m: None)
    b = train_run(cfg, tiny_corpus, 0, tmp_path / "b", dev, log=lambda m: None)
    assert _hash(tmp_path / "a" / "best.pt") == _hash(tmp_path / "b" / "best.pt")
    assert a["epochsRun"] == 2 and a["selection"]["value"] > 0
    # Interrupted after one epoch, then resumed: same weights as the uninterrupted run.
    assert train_run(cfg, tiny_corpus, 0, tmp_path / "c", dev, log=lambda m: None, session_epochs=1) is None
    assert (tmp_path / "c" / "checkpoint.pt").exists() and not (tmp_path / "c" / "summary.json").exists()
    # A log line written just before an interruption, beyond the checkpoint, is dropped on resume.
    with open(tmp_path / "c" / "log.jsonl", "a") as f:
        f.write(json.dumps({"epoch": 1, "loss": 0.0}) + "\n")
    c = train_run(cfg, tiny_corpus, 0, tmp_path / "c", dev, log=lambda m: None)
    assert _hash(tmp_path / "c" / "best.pt") == _hash(tmp_path / "a" / "best.pt")
    assert c["epochsRun"] == 2 and not (tmp_path / "c" / "checkpoint.pt").exists()
    epochs = [json.loads(ln)["epoch"] for ln in (tmp_path / "c" / "log.jsonl").read_text().splitlines()]
    assert epochs == [0, 1]


def test_finished_runs_are_not_retrained(tmp_path, tiny_corpus):
    cfg = _cfg(tmp_path)
    first = train_run(cfg, tiny_corpus, 3, tmp_path / "r", torch.device("cpu"), log=lambda m: None)
    again = train_run(cfg, tiny_corpus, 3, tmp_path / "r", torch.device("cpu"), log=lambda m: None)
    assert first == again


def test_resume_refuses_different_code(tmp_path, tiny_corpus):
    from sudoku_research.training.env import ResumeMismatch

    cfg = _cfg(tmp_path)
    assert train_run(cfg, tiny_corpus, 0, tmp_path / "r", torch.device("cpu"), log=lambda m: None, session_epochs=1) is None
    ck = torch.load(tmp_path / "r" / "checkpoint.pt", weights_only=False)
    assert ck["source"]["sourceSha256"] and ck["rng"]["cpu"] is not None
    ck["source"] = {**ck["source"], "sourceSha256": "0" * 64}
    torch.save(ck, tmp_path / "r" / "checkpoint.pt")
    with pytest.raises(ResumeMismatch):
        train_run(cfg, tiny_corpus, 0, tmp_path / "r", torch.device("cpu"), log=lambda m: None)
