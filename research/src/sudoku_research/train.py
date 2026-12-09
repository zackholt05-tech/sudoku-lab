"""Train one model config for one seed.

    python -m sudoku_research.train --config config/models/gnn-small.json --seed 0 [--epochs N] [--device cpu]

Outputs go to runs/<model-id>-<config-hash>-s<seed>/. Full plans run from the
notebook (``sudoku_research.run_plan``); use this for single runs and smoke tests.
"""

from __future__ import annotations

import argparse
import json

from .cli_common import corpus_for
from .paths import RUNS
from .rl.train import train_policy
from .training.config import load_model_config, run_key
from .training.env import pick_device
from .training.train import train_run


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--config", required=True)
    ap.add_argument("--corpus", default="launch-1")
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--epochs", type=int, help="Override maxEpochs (or RL iterations) for smoke runs.")
    ap.add_argument("--device")
    ap.add_argument("--out", default=str(RUNS))
    a = ap.parse_args()
    cfg = load_model_config(a.config)
    corpus = corpus_for(a.corpus)
    device = pick_device(a.device)
    out = f"{a.out}/{run_key(cfg, corpus.id, a.seed)}"
    if cfg["arch"]["family"] == "policy":
        summary = train_policy(cfg, corpus, a.seed, out, device, iterations=a.epochs)
    else:
        summary = train_run(cfg, corpus, a.seed, out, device, max_epochs=a.epochs)
    print(json.dumps({k: summary[k] for k in ("runKey", "selection", "trainSeconds", "parameters")}, indent=2))


if __name__ == "__main__":
    main()
