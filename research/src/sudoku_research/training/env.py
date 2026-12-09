"""Determinism settings and a record of the environment a run used."""

from __future__ import annotations

import json
import os
import platform
import random
import sys
from pathlib import Path

import numpy as np
import torch


# cuBLAS reads this when CUDA initialises, so it is set on import as well as in set_determinism.
os.environ.setdefault("CUBLAS_WORKSPACE_CONFIG", ":4096:8")


def set_determinism(seed: int) -> None:
    os.environ.setdefault("CUBLAS_WORKSPACE_CONFIG", ":4096:8")
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    torch.backends.cudnn.deterministic = True
    torch.backends.cudnn.benchmark = False
    # warn_only: an op without a deterministic kernel warns instead of failing.
    # The notebook's repeat-run check measures whether results actually match.
    torch.use_deterministic_algorithms(True, warn_only=True)


def pick_device(requested: str | None = None) -> torch.device:
    if requested:
        return torch.device(requested)
    return torch.device("cuda" if torch.cuda.is_available() else "cpu")


def environment(device: torch.device) -> dict:
    info = {
        "python": sys.version.split()[0],
        "torch": torch.__version__,
        "numpy": np.__version__,
        "platform": platform.platform(),
        "processor": platform.processor() or platform.machine(),
        "device": str(device),
        "cpuThreads": torch.get_num_threads(),
    }
    if device.type == "cuda":
        info["gpu"] = torch.cuda.get_device_name(device)
        info["cuda"] = torch.version.cuda
        info["cudnn"] = torch.backends.cudnn.version()
    for host, marker in (("colab", "COLAB_RELEASE_TAG"), ("kaggle", "KAGGLE_KERNEL_RUN_TYPE")):
        if os.environ.get(marker):
            info["host"] = host
    return info


def atomic_save(obj, path: Path) -> None:
    """torch.save via a temporary file and rename, so an interrupted session never leaves a truncated file."""
    path = Path(path)
    tmp = path.with_name(path.name + ".tmp")
    torch.save(obj, tmp)
    os.replace(tmp, path)


def atomic_write_text(path: Path, text: str) -> None:
    path = Path(path)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(text)
    os.replace(tmp, path)


def trim_log(path: Path, key: str, keep_below: int) -> None:
    """On resume, drop log entries the checkpoint does not include (written just before an interruption)."""
    path = Path(path)
    if not path.exists():
        return
    lines = [ln for ln in path.read_text().splitlines() if ln.strip() and json.loads(ln)[key] < keep_below]
    atomic_write_text(path, "".join(ln + "\n" for ln in lines))


def rng_state() -> dict:
    """Global RNG state for checkpoints, including CUDA (dropout and sampling there use it)."""
    return {"cpu": torch.get_rng_state(), "cuda": torch.cuda.get_rng_state_all() if torch.cuda.is_available() else None}


def restore_rng_state(state: dict) -> None:
    torch.set_rng_state(state["cpu"])
    if state.get("cuda") is not None and torch.cuda.is_available():
        torch.cuda.set_rng_state_all(state["cuda"])


class ResumeMismatch(RuntimeError):
    pass


def check_resume_source(checkpoint: dict, source: dict, out_dir: Path) -> None:
    """Refuse to continue a run with different code than it started with."""
    started = checkpoint.get("source", {}).get("sourceSha256")
    if started != source["sourceSha256"]:
        raise ResumeMismatch(
            f"{Path(out_dir).name} was started with different code (source {str(started)[:12]}, now {source['sourceSha256'][:12]}). "
            "Continue it with the bundle it started with, or delete that run directory to train it again."
        )
