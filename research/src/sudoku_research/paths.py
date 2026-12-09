"""Locations inside a research tree (the repository's research/ or an unpacked notebook bundle)."""

from __future__ import annotations

from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CONFIG = ROOT / "config"
MANIFESTS = ROOT / "manifests"
DATA = ROOT / "data"
RUNS = ROOT / "runs"


def model_config_path(model_id: str, model_dir: str | None = None) -> Path:
    """A model config by id, from config/models/ or a plan's ``modelDir`` (relative to the research root)."""
    return (ROOT / model_dir if model_dir else CONFIG / "models") / f"{model_id}.json"


def corpus_paths(corpus_id: str) -> tuple[Path, Path]:
    return MANIFESTS / f"{corpus_id}.json", DATA / corpus_id
