"""Source fingerprints that tie published models to the code that trained them.

``forward`` covers the files that define what a model computes from a board
(architectures, the board graph and feature encoding). Import refuses outputs
whose forward fingerprint differs from the local tree, because the ONNX export
is rebuilt locally and must compute the same function the notebook evaluated.
``source`` covers the whole package and is recorded for provenance.
"""

from __future__ import annotations

import hashlib
import json
import subprocess
from pathlib import Path

PACKAGE = Path(__file__).resolve().parent
FORWARD = ("models/*.py", "data/board.py", "data/features.py")


def _digest(files: list[Path]) -> str:
    h = hashlib.sha256()
    for f in sorted(files, key=lambda p: p.relative_to(PACKAGE).as_posix()):
        h.update(f.relative_to(PACKAGE).as_posix().encode())
        h.update(b"\0")
        h.update(f.read_bytes().replace(b"\r\n", b"\n"))
        h.update(b"\0")
    return h.hexdigest()


def source_sha256() -> str:
    return _digest([p for p in PACKAGE.rglob("*.py") if "__pycache__" not in p.parts])


def forward_sha256() -> str:
    return _digest([p for pattern in FORWARD for p in PACKAGE.glob(pattern)])


def revision() -> str:
    """The repository revision: from BUNDLE.json inside a notebook bundle, else from git."""
    bundle = PACKAGE.parents[1] / "BUNDLE.json"
    if bundle.exists():
        return json.loads(bundle.read_text())["revision"]
    try:
        run = lambda *a: subprocess.run(["git", *a], cwd=PACKAGE, capture_output=True, text=True, check=True).stdout.strip()  # noqa: E731
        dirty = run("status", "--porcelain", "--", str(PACKAGE.parents[1]))
        return run("rev-parse", "--short", "HEAD") + (" with uncommitted research changes" if dirty else "")
    except (OSError, subprocess.CalledProcessError):
        return "unknown"


def fingerprint() -> dict:
    return {"revision": revision(), "sourceSha256": source_sha256(), "forwardSha256": forward_sha256()}
