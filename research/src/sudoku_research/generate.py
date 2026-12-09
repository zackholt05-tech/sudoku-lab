"""Generate a research corpus.

    python -m sudoku_research.generate --config config/corpus-launch-1.json

The corpus is built by the app's own TypeScript generator and rating engine,
so it runs through Node (``npx tsx scripts/generate-corpus.ts``) from the
repository root; this wrapper only forwards to it.
"""

from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path

from .paths import ROOT


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--config", required=True)
    a = ap.parse_args()
    repo = ROOT.parent
    if not (repo / "scripts" / "generate-corpus.ts").exists():
        sys.exit("Corpus generation needs the repository (scripts/generate-corpus.ts); a notebook bundle already contains its corpus.")
    cfg = Path(a.config).resolve()
    sys.exit(subprocess.call(["npx", "tsx", "scripts/generate-corpus.ts", str(cfg)], cwd=repo))


if __name__ == "__main__":
    main()
