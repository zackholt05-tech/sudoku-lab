# Sudoku Lab research pipeline

Trains, evaluates and exports the neural models behind the Neural Lab. The
corpus comes from the app's own generator and rating engine; training runs on a
free notebook GPU; export, parity checks and publishing run locally. The
method, metrics and limitations are in
[docs/research-methodology.md](../docs/research-methodology.md).

## Setup

Python 3.10 or later. From the repository root:

```
python3 -m venv research/.venv
research/.venv/bin/pip install -r research/requirements.txt
research/.venv/bin/pip install -e research --no-deps
npm run research:test        # pytest, about a minute on CPU
```

`requirements.txt` pins the versions used for export and the tests. The
notebook uses the platform's preinstalled PyTorch and records its version.

## Workflow

| Step | Where | Command |
| --- | --- | --- |
| 1. Generate the corpus (about a minute) | local | `npm run research:corpus` |
| 2. Build the notebook bundle | local | `npm run research:bundle` |
| 3. Validation run, then train and evaluate | Colab or Kaggle | `notebooks/train-launch-models.ipynb` |
| 4. Verify, export to ONNX, check parity, publish | local | `npm run models:import -- <outputs.zip>` |
| 5. Check the browser runtime against the same fixtures | local | `npm run models:verify` |

Step 1 writes `data/launch-1/corpus.jsonl` (ignored by git) and
`manifests/launch-1.json` (committed: its SHA-256 and split hash pin the
corpus). Regenerating on any machine reproduces the file byte for byte.

Step 3 follows the notebook's own instructions. Commit the research code
before training so the run records a real revision: import refuses outputs
whose model code (`models/`, `data/board.py`, `data/features.py`) differs from
the local tree, and records whether the rest of the package matched.

Step 4 refuses outputs trained on a different corpus, split or config, and
publishes nothing if any model fails parity. It writes:

- `public/models/<id>-<version>.onnx` and `public/models/manifest.json`
  (measured SHA-256, bytes and gzip size; the browser checks the hash before
  running a model);
- `public/models/results/<plan>.json` (metrics shown in the app);
- `research/results/<plan>/` (raw summaries, evaluations, training logs and
  parity fixtures);
- `docs/model-cards/<id>.md`.

## Layout

```
config/           corpus, model and plan configs (the plan lists models, seeds and evaluation settings)
manifests/        corpus manifests (committed)
notebooks/        the training notebook
src/sudoku_research/
  data/           board graph, features, augmentation, corpus loader and checks
  models/         MLP, CNN, GNN, RRN, transformer, RL policy
  training/       configs and hashing, loss, training loop with resumable checkpoints
  evaluation/     one-shot and greedy metrics, calibration, intervals
  rl/             placement environment, PPO training, policy evaluation
  export/         ONNX export, parity, public results and model cards
  run_plan.py     the notebook's entry point (--check, then the full plan)
  import_outputs.py, bundle.py, fixtures.py, provenance.py
tests/            pytest suite and fixtures (a 142-puzzle corpus and tiny model configs)
```

Single runs: `python -m sudoku_research.train --config config/models/gnn-small.json --seed 0 --epochs 1`,
then `python -m sudoku_research.evaluate --run runs/<run-key>` and
`python -m sudoku_research.export --run runs/<run-key> --out <file>.onnx`.

`npm run models:fixtures` rebuilds the tiny test-fixture models in
`tests/fixtures/models/` (used by the TypeScript parity test and browser
tests; never published).
