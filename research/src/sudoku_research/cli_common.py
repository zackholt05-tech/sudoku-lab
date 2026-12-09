"""Shared helpers for the command-line entry points."""

from __future__ import annotations

import json
from pathlib import Path

import torch

from .data.corpus import Corpus, load_corpus
from .models.registry import build_model
from .paths import corpus_paths


def corpus_for(corpus_id: str) -> Corpus:
    manifest, data = corpus_paths(corpus_id)
    return load_corpus(manifest, data)


def load_run_model(run_dir: Path, device: torch.device = torch.device("cpu")):
    summary = json.loads((Path(run_dir) / "summary.json").read_text())
    model = build_model(summary["config"]["arch"]).to(device)
    model.load_state_dict(torch.load(Path(run_dir) / "best.pt", map_location=device, weights_only=True))
    model.eval()
    return model, summary
