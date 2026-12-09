"""Re-check an exported model against its run's PyTorch weights.

    python -m sudoku_research.verify_export --run runs/<run-key> --onnx ../public/models/gnn-small-0.1.0.onnx
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from .cli_common import load_run_model
from .export.onnx_export import check_parity


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--run", required=True)
    ap.add_argument("--onnx", required=True)
    a = ap.parse_args()
    model, summary = load_run_model(Path(a.run))
    arch = summary["config"]["arch"]
    fixture = json.loads(Path(a.onnx.removesuffix(".onnx") + ".parity.json").read_text())["fixture"]
    report = check_parity(model, arch["family"], arch["features"], Path(a.onnx), fixture["boards"])
    print(json.dumps(report["maxAbsDiff"]), "passed" if report["passed"] else "FAILED")
    sys.exit(0 if report["passed"] else 1)


if __name__ == "__main__":
    main()
