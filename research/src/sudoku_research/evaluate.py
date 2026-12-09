"""Evaluate a finished run on the held-out cohorts.

    python -m sudoku_research.evaluate --run runs/<run-key> [--corpus launch-1]
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from .cli_common import corpus_for
from .evaluation.evaluate import evaluate_run
from .rl.evaluate import evaluate_policy
from .training.env import pick_device


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--run", required=True)
    ap.add_argument("--corpus", default="launch-1")
    ap.add_argument("--device")
    ap.add_argument("--bootstrap", type=int, default=1000)
    a = ap.parse_args()
    summary = json.loads((Path(a.run) / "summary.json").read_text())
    corpus = corpus_for(a.corpus)
    settings = {"bootstrap": a.bootstrap, "eceBins": 15, "transformSeed": 7, "sampleSeed": 0}
    fn = evaluate_policy if summary["config"]["arch"]["family"] == "policy" else evaluate_run
    result = fn(Path(a.run), corpus, pick_device(a.device), settings)
    print(json.dumps(result["cohorts"].get("test", {}), indent=2)[:4000])


if __name__ == "__main__":
    main()
