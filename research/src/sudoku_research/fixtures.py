"""Build the tiny test-fixture models used by the TypeScript parity test and browser tests.

    python -m sudoku_research.fixtures --out ../tests/fixtures/models

Trains the tiny plan (tests/fixtures/plan-tiny.json) on CPU in under a minute
and runs the same import step real models go through, with status
``test-fixture``. These models are never published.
"""

from __future__ import annotations

import argparse
import json
import shutil
import tempfile
from pathlib import Path

import torch

from .import_outputs import import_outputs
from .paths import ROOT
from .run_plan import plan_corpus, run

PLAN = ROOT / "tests" / "fixtures" / "plan-tiny.json"


def build(out: Path) -> dict:
    plan = json.loads(PLAN.read_text())
    if out.exists():
        shutil.rmtree(out)
    with tempfile.TemporaryDirectory() as t:
        tmp = Path(t)
        run(plan, plan_corpus(plan), tmp / "outputs", torch.device("cpu"), log=lambda m: None)
        manifest = import_outputs(
            tmp / "outputs" / f"sudoku-lab-training-outputs-{plan['id']}.zip",
            out,
            tmp / "results",
            None,
            "/models/",
            "test-fixture",
            log=lambda m: None,
        )
        shutil.copytree(tmp / "results" / "parity", out / "parity")
    return manifest


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", default=str(ROOT.parent / "tests" / "fixtures" / "models"))
    a = ap.parse_args()
    m = build(Path(a.out))
    print(f"wrote {len(m['models'])} fixture models to {a.out}")


if __name__ == "__main__":
    main()
