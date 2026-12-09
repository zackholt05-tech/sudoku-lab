"""Model and run configuration: loading, hashing and run keys.

A run is identified by its model config (architecture and training
settings), the corpus it trained on and its seed. The config hash covers the
canonical JSON of everything except the seed, so outputs are keyed by
(config hash, seed) and a resumed or repeated run finds its own directory.
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

DEFAULT_TRAIN = {
    "batch": 128,
    "lr": 1e-3,
    "weightDecay": 1e-4,
    "maxEpochs": 40,
    "patience": 6,
    "warmupFrac": 0.03,
    "gradClip": 1.0,
    "deepSupervision": True,
    "augment": {"symmetry": True, "revealProb": 0.5, "revealMax": 30},
}


# PPO defaults for policy models (sudoku_research.rl.train).
DEFAULT_RL = {
    "iterations": 400,
    "episodes": 256,
    "lr": 3e-4,
    "ppoEpochs": 2,
    "minibatch": 1024,
    "clip": 0.2,
    "valueCoef": 0.5,
    "entropyCoef": 0.01,
    "gradClip": 1.0,
    "evalEvery": 25,
    "evalPuzzles": 512,
    "curriculum": {"revealProbStart": 1.0, "revealMax": 40, "annealFrac": 0.6},
}


def with_rl_defaults(rl: dict) -> dict:
    out = {**DEFAULT_RL, **rl}
    out["curriculum"] = {**DEFAULT_RL["curriculum"], **rl.get("curriculum", {})}
    return out


def load_model_config(path: Path) -> dict:
    """Load a model config with every default filled in, so its hash names the full setup."""
    cfg = json.loads(Path(path).read_text())
    for key in ("id", "version", "arch"):
        if key not in cfg:
            raise ValueError(f"{path}: missing '{key}'")
    train = {**DEFAULT_TRAIN, **cfg.get("train", {})}
    train["augment"] = {**DEFAULT_TRAIN["augment"], **cfg.get("train", {}).get("augment", {})}
    out = {**cfg, "train": train}
    if cfg["arch"]["family"] == "policy":
        out["rl"] = with_rl_defaults(cfg.get("rl", {}))
    return out


def canonical_json(obj: object) -> str:
    return json.dumps(obj, sort_keys=True, separators=(",", ":"))


def config_hash(cfg: dict, corpus_id: str) -> str:
    payload = {"arch": cfg["arch"], "train": cfg["train"], "rl": cfg.get("rl"), "corpus": corpus_id, "version": cfg["version"]}
    return hashlib.sha256(canonical_json(payload).encode("utf8")).hexdigest()[:10]


def run_key(cfg: dict, corpus_id: str, seed: int) -> str:
    return f"{cfg['id']}-{config_hash(cfg, corpus_id)}-s{seed}"
