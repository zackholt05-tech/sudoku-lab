"""Export a finished run to ONNX and check parity with ONNX Runtime.

    python -m sudoku_research.export --run runs/<run-key> --out ../public/models/gnn-small-0.1.0.onnx

Writes the model and, next to it, ``<name>.parity.json`` (the parity report
and the fixture the TypeScript parity test reads). Exits non-zero if parity fails.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from .cli_common import corpus_for, load_run_model
from .export.onnx_export import check_parity, export_model, parity_boards, write_json


def export_run(run_dir: Path, out: Path, corpus_id: str) -> dict:
    model, summary = load_run_model(run_dir)
    arch = summary["config"]["arch"]
    export_model(model, arch["family"], arch["features"], out)
    test = corpus_for(corpus_id).splits["test"]
    pairs = [("".join(map(str, test.givens[i].tolist())), "".join(map(str, test.solution[i].tolist()))) for i in range(2)]
    report = check_parity(model, arch["family"], arch["features"], out, parity_boards(pairs))
    write_json(Path(str(out).removesuffix(".onnx") + ".parity.json"), report)
    return report


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--run", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--corpus", default="launch-1")
    a = ap.parse_args()
    report = export_run(Path(a.run), Path(a.out), a.corpus)
    print(f"max |diff| {report['maxAbsDiff']} (tolerance {report['tolerance']}): {'passed' if report['passed'] else 'FAILED'}")
    sys.exit(0 if report["passed"] else 1)


if __name__ == "__main__":
    main()
