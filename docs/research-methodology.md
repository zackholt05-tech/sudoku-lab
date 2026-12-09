# Neural Lab research methodology

How the Neural Lab's models are trained, evaluated and published, and what
their results can and cannot show. The pipeline is in [`research/`](../research/README.md);
published results live in `public/models/results/` and the model cards in
[`docs/model-cards/`](model-cards/).

The models are research artifacts. None replaces the exact solvers: anything
a model fills in is checked by the classical validator, and the neural-guided
solver keeps complete search underneath.

## Questions

1. How much of a Sudoku solution can small networks predict in one forward
   pass, and how does that depend on the architecture's structure (no
   structure, grid convolutions, the constraint graph, attention)?
2. Does repeated message passing over the constraint graph help, and what do
   the intermediate rounds look like?
3. How well calibrated are the models, and how much does masking illegal
   digits change accuracy and calibration?
4. Do model scores help an exact search choose values?
5. Can a policy trained only from success and failure signals (no solution
   digits) learn to place digits?

## Corpus (`corpus-1`, release `launch-1`)

Puzzles come from the app's own generator (gen-2: a complete grid from seeded
randomized search, then clues removed in a seeded order while the solution
stays unique) and are labelled with the
app's rating engine (rating-1). Every record carries its seed, so the corpus is
reproducible byte for byte; `research/manifests/launch-1.json` pins its
SHA-256 and split hash.

| Split | Puzzles | Purpose |
| --- | --- | --- |
| train | 25,438 | training |
| val | 3,180 | early stopping and checkpoint selection |
| test | 3,181 | held-out results |
| ood-search | 3,000 | puzzles rating-1 cannot finish without search; never trained on |
| seed-shift | 3,000 | a second, independent generator seed stream |

- **Label mix.** The generator's natural mix under rating-1 is mostly Easy
  (train: 82% Easy, 13% Medium, 4% Expert, under 1% Hard). Clue counts run
  from 21 to 36 (mean 28.7). Hard results therefore rest on small counts.
- **No near-duplicates across splits.** Puzzles are grouped by the canonical
  form of their solution grid under transposition, band and stack
  permutations (72 arrangements) and digit relabelling. A group never spans
  two splits; the loader checks this. Row and column swaps within a band or
  stack are not part of the canonical form, so two solutions related only by
  those swaps would not be grouped. Were grids spread evenly over the roughly
  5.5 billion essentially different Sudoku grids, about 0.1 such pairs would
  be expected among 37,799 puzzles; randomized search is not exactly even, so
  this is an estimate, not a check.
- **Stratified splits.** Within each (label, clue band) stratum, groups are
  ordered by a hash of the seed and group key and cut 80/10/10.

## Inputs and outputs

A board is encoded per cell as a one-hot of its value (index 0 = empty) and,
for `cells-onehot-cand-v1`, a 9-bit mask: for an empty cell, the digits no
peer holds; for a filled cell, its own digit. The encoding uses only the
board, never the solution. The TypeScript (`src/ml/features.ts`) and Python
encoders share a golden fixture that both test suites check.

Every supervised model outputs raw logits `[1, 81, 9]`. Masking illegal
digits is a separate, visible step outside the model, so every metric is
reported both raw and masked. The GNN and RRN also output their per-round
logits, and the transformer its attention weights. Attention weights show
where the model routed information; they are not an explanation of its
answer.

## Models

| Model | Structure | Parameters |
| --- | --- | --- |
| MLP | the whole board flattened through three hidden layers | 714,713 |
| CNN | four 3×3 convolutions over the 9×9 grid | 122,889 |
| GNN | four rounds of message passing over the 20 peers of each cell, with relation types (row, column, box) | 111,497 |
| RRN | eight rounds with shared weights and a recurrent cell update | 56,009 |
| Transformer | three layers of attention over the 81 cells, with learned cell positions | 346,281 |
| RL policy | a GNN trunk with a placement head and a value head | 66,826 |

Configs are in `research/config/models/`; an ablation trains the GNN without
the candidate mask (`gnn-small-onehot`).

## Training

- **Loss.** Cross-entropy on the empty cells only. Givens are never scored.
  The GNN and RRN are trained on every round (deep supervision, averaged).
- **Optimiser.** AdamW, linear warm-up then cosine decay, batch 128, gradient
  clipping at 1.0, up to 40 epochs with early stopping (patience 6).
- **Augmentation, training split only.** A random validity-preserving
  symmetry per sample: digit relabelling, band and stack permutations, row and
  column permutations within bands and stacks, transposition. Half the samples
  also get up to 30 extra cells revealed from their solution, so the models
  see partially solved boards. These are partially revealed solutions, not
  human solving paths.
- **Selection.** Each epoch is scored on the validation split (masked cell
  accuracy); the best epoch is kept. The test and out-of-distribution
  cohorts are evaluated once, after selection.
- **Seeds.** Three seeds per model; the released model is the seed with the
  highest validation score, and every seed's test results are published.
- **Reproducibility.** Seeded generators throughout and deterministic
  algorithms where PyTorch provides them. The notebook's validation run trains
  the same short run twice and reports whether the weights are identical on
  that machine. Runs are keyed by model, config hash and seed, checkpoint
  every epoch, and resume exactly; a test checks that an interrupted and
  resumed run produces the same weights as an uninterrupted one.

## Evaluation

For each cohort (val, test, a fixed symmetry of each test puzzle, ood-search,
seed-shift), raw and masked:

| Metric | Definition |
| --- | --- |
| Cell accuracy | correct empty cells / empty cells (argmax digit) |
| Exact match | puzzles whose every empty cell is correct |
| Valid solve | puzzles whose one-shot board is a valid completion of the givens |
| Violation rate | puzzles whose one-shot board breaks a row, column or box rule |
| NLL | mean negative log-likelihood of the solution digit over empty cells |
| ECE | expected calibration error of the top digit's probability over empty cells, 15 equal-width bins, with the reliability table |

- **Intervals.** 95% percentile intervals from 1,000 bootstrap resamples of
  puzzles for cell-level ratios; Wilson intervals for puzzle rates.
- **Greedy decoding.** Repeatedly place the single most confident legal digit
  (masked) and re-run the model, one placement per forward pass, until the
  board is full or an empty cell has no legal digit (a dead end). A board
  counts as solved only if the validator accepts it.
- **Per round.** Masked cell accuracy after each round for the GNN and RRN.
- **Breakdowns.** Test results by rating label and clue band, with counts.
- **Footprint.** Parameters, ONNX size and gzip size, and CPU latency in the
  notebook (indicative only; browser latency is measured in the browser).

Differences between models are reported with their intervals and the
spread across seeds; no significance tests are run, so small differences
should not be read as rankings.

## RL policy (experimental)

An environment places one legal digit per action (cell × digit, illegal
actions masked). The reward is +1 for a completed board and −1 for a dead end;
the solution is never used. Training is PPO with a reveal curriculum: early
episodes start from boards with up to 40 extra solution cells revealed (the
only use of solutions, to make early successes possible), and the reveal
probability falls to zero over the first 60% of training. The policy is
evaluated by its argmax and seeded-sampling rollouts against a random legal
policy, an untrained baseline. It is labelled experimental in the app.

## Export, parity and provenance

The import step rebuilds each released model from its config and weights,
exports it to ONNX (opset 18, weights embedded), and checks every output
against PyTorch with ONNX Runtime on fixed boards (tolerance 1e-4). It then
checks the browser runtime itself: `npm run models:verify` runs the files in
onnxruntime-web's WebAssembly backend with the app's TypeScript feature
encoder and compares every output with the same fixtures.

The manifest records each file's measured SHA-256, size and gzip size; the
browser refuses a model whose bytes do not match. It also records the corpus
hashes, config hash, seeds, selection score, training environment, the
repository revision and a fingerprint of the training code. Import refuses
outputs whose model-defining code differs from the local tree.

## Browser checks and guided search

Two Node scripts run the released models with the browser's own runtime
(onnxruntime-web, WebAssembly, one thread) and the app's TypeScript
encoder and decoder. Their outputs are in `public/models/results/`, with
the revision and machine they ran on.

- **Decode parity** (`scripts/eval-parity.ts`, `parity-launch-1.json`).
  One-shot masked predictions of every released model on every puzzle of
  the test and ood-search cohorts. Cell accuracy and the exact-match count
  equal the Python evaluation's for every model on both cohorts (cell
  accuracy to four decimals; exact-match counts identical).
- **Guided search** (`scripts/eval-guided.ts`, `guided-launch-1.json`,
  per-puzzle records in `research/results/launch-1/guided-records.csv`).
  MRV with forward checking, where only the value order changes:
  ascending, LCV, or each model's probabilities for the chosen cell, on a
  seeded sample of 100 puzzles per cohort. Every solution matches the
  corpus solution. On the test sample, the RRN order is the only one whose
  95% interval for the mean node difference from ascending excludes zero
  (−95 nodes, [−156, −45]); on ood-search no order's does. LCV does no
  better than ascending on either sample. Every model order costs far more
  time than ascending (median 18 ms per test puzzle for the RRN against
  0.07 ms), because the model runs at every branching decision. Fewer
  nodes on some puzzles is the finding; faster solving is not.

## Compute

Training runs on a free notebook GPU (Colab or Kaggle) at no cost; nothing
long runs on a laptop. The notebook's validation run measures training,
validation, evaluation and RL speed on the actual device and estimates the
whole plan before it starts. Outputs persist in Google Drive (Colab) or in
saved notebook versions (Kaggle), and an interrupted plan continues from its
last checkpoint.

## Limitations

- One generator and one rating engine define the data, labels and
  difficulty; results may not transfer to puzzles from other sources.
- Hard and requires-search puzzles are rare in the natural mix; their
  numbers come with wide intervals.
- Boards containing player mistakes are outside the training distribution;
  the Neural Lab flags them.
- Accuracy, attention and per-round outputs do not show that a model reasons
  the way a person or a deduction engine does.
- Browser latency depends on the device and is reported as measured there,
  not as a benchmark.
