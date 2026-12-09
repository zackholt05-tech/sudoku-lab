"""Build the zip a training notebook needs: package source, configs, corpus and manifest.

    python -m sudoku_research.bundle --plan config/plan-launch-1.json

Writes dist/sudoku-lab-notebook-bundle-<plan>.zip. Upload it to the notebook
session (Colab) or attach it as a dataset (Kaggle); see notebooks/.
"""

from __future__ import annotations

import argparse
import json
import zipfile
from pathlib import Path

from . import __version__
from .data.corpus import sha256_file
from .paths import ROOT, corpus_paths
from .provenance import fingerprint


def build(plan_path: Path) -> Path:
    plan = json.loads(Path(plan_path).read_text())
    manifest_path, data_dir = corpus_paths(plan["corpus"])
    manifest = json.loads(manifest_path.read_text())
    corpus_file = data_dir / manifest["file"]
    if sha256_file(corpus_file) != manifest["sha256"]:
        raise SystemExit(f"{corpus_file} does not match its manifest; run `npm run research:corpus` first.")
    out = ROOT / "dist" / f"sudoku-lab-notebook-bundle-{plan['id']}.zip"
    out.parent.mkdir(parents=True, exist_ok=True)
    info = {"plan": plan["id"], "corpus": manifest["id"], "corpusSha256": manifest["sha256"], "package": __version__, **fingerprint()}
    files = [p for p in (ROOT / "src").rglob("*.py") if "__pycache__" not in p.parts] + [p for p in (ROOT / "config").rglob("*.json")]
    files += [manifest_path, corpus_file, ROOT / "pyproject.toml", ROOT / "requirements.txt"]
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("sudoku-research/BUNDLE.json", json.dumps(info, indent=2))
        for f in sorted(files):
            z.write(f, "sudoku-research/" + f.relative_to(ROOT).as_posix())
    return out


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--plan", default=str(ROOT / "config" / "plan-launch-1.json"))
    a = ap.parse_args()
    out = build(Path(a.plan))
    print(f"wrote {out} ({out.stat().st_size / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
