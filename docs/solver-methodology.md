# Solver methodology (Laboratory)

The Laboratory runs ten classical solvers on the same puzzle, records what
each one did, and times them under a fixed protocol. This document defines the
encodings, the trace format, the counters and how they are compared, and the
benchmark protocol, and it states what the numbers do not show.

Code: `src/domain/solvers/` (solvers, traces, benchmark protocol),
`src/workers/lab-handlers.ts` (worker entry points),
`src/features/laboratory/` (interface) and `scripts/benchmark.ts` (Node
runner). Each encoding, the trace format and the benchmark protocol carry a
version string; a change that alters results gets a new version.

## Algorithms

| Id | Name | Family | What it does |
|---|---|---|---|
| `naive` | Naive backtracking | csp | First empty cell in row-major order, digits 1–9 ascending, each checked against its assigned peers. |
| `mrv` | MRV backtracking | csp | Cell with the fewest legal digits next (minimum remaining values). |
| `mrv-lcv` | MRV + LCV | csp | MRV, trying first the digits that remove the fewest options from unassigned peers (least constraining value). |
| `fc` | Forward checking | csp | MRV; a placed digit is removed from its peers' domains, a digit that empties a domain is rejected, removals are restored on backtrack. |
| `mac` | MAC (AC-3) | csp | Forward checking followed by AC-3 over the pairwise ≠ arcs, at the root and after every placement. |
| `algorithm-x` | Algorithm X | exact-cover | Knuth's Algorithm X with set-based column and row indexes. |
| `dlx` | Dancing Links | exact-cover | Algorithm X on circular doubly linked lists. |
| `sat` | SAT (DPLL) | sat | DPLL with two watched literals and chronological backtracking. |
| `logic` | Human-style logic | logic | The `deduce-1` techniques, one deduction at a time, never guessing. |
| `hybrid` | Logic + search | hybrid | `logic` until solved or stalled, then forward-checking search on what is left. |

Every option (variable order, value order, propagation, tie-breaking, the
number of solutions to look for) can be changed per run; the presets above are
only defaults. Random tie-breaking draws from the run's seed, so a run is
reproducible from its configuration.

### CSP (`csp-1`)

81 variables, one per cell, with domains 1–9 and binary ≠ constraints between
the 20 peers of every cell (810 distinct pairs). The search keeps an explicit
stack, so it can stop between any two steps and resume.

MAC here is arc consistency on the pairwise ≠ arcs. On a ≠ arc, revising X
against Y removes a value from X only when Y's domain is that single value, so
AC-3 propagates naked singles and nothing stronger. Forward checking stops
after removing the placed digit from its peers; MAC follows the chain when a
peer is left with one digit, so it searches smaller trees (119 nodes against
301 on the expert suite puzzle). It still does not find hidden singles, which
need reasoning over a whole unit (all-different), not over pairs.

### Exact cover (`xcover-1`)

729 rows, one per (cell, digit), and 324 columns that must each be covered
exactly once:

| Columns | Constraint |
|---|---|
| 0–80 | cell r,c holds a digit |
| 81–161 | row r contains digit d |
| 162–242 | column c contains digit d |
| 243–323 | box b contains digit d |

Each row covers exactly four columns. Givens are selected before search
starts; that is set-up, not search. Both backends choose the column with the
fewest remaining rows (ties to the lowest id or a seeded draw) and try rows in
ascending order, so they explore the same tree. The tests check that their
counters agree; only the data structures differ, which isolates the cost of
the representation.

### SAT (`sat-1`)

Variable x(cell, d) = cell·9 + d, 729 variables in all. The CNF is the
*extended* encoding:

- each cell holds at least one digit: 81 clauses of 9 literals;
- each cell holds at most one digit: 81 × 36 binary clauses;
- each row, column and box contains each digit at least once: 243 clauses of 9
  literals, and at most once: 243 × 36 binary clauses;
- each given is a unit clause.

That is 324 at-least-one clauses and 11,664 at-most-one clauses, plus one unit
clause per given (12,012 clauses for a 24-given puzzle). The minimal encoding
is also correct; the redundant clauses let unit propagation find hidden
singles. The SAT view exports the exact CNF the solver ran as DIMACS.

The solver is plain DPLL: no clause learning, no restarts. A decision sets a
variable true; if that branch fails, the variable is set false at the same
level; if both fail, the solver backs up. Decisions take either the lowest
unassigned variable or, by default, a literal from the at-least-one clause
with the fewest unassigned literals (the SAT analogue of MRV).

### Logic and hybrid (`logic-1`, `hybrid-1`)

The logic solver applies the same techniques, in the same order, as the
puzzle rating (see `rating.md`). It ends in one of three states: *solved*;
*stalled*, meaning no supported technique applies, which is a limit of the
technique set and says nothing about the puzzle; or *unsatisfiable*, meaning
sound deductions emptied a cell or a unit, which proves there is no solution.
The hybrid hands a stalled position to forward-checking search and reports
logic and search counters separately.

## Outcomes

| Status | Meaning |
|---|---|
| Solved | A solution was found and checked against every constraint. |
| No solution | The search space was exhausted, or the logic proved a contradiction. |
| Stalled | `logic` only: no technique applies. |
| Budget reached | Stopped by the time or step budget. Says nothing about whether a solution exists. |
| Stopped | Stopped on request; the trace up to the stop is kept. |
| Invalid input | The givens break a rule (a repeated digit). No search is run. |

With "stop after 2 solutions", the exact solvers prove uniqueness: one
solution found and the space exhausted means the puzzle is unique.

## Traces (`trace-1`)

Every event is six 32-bit integers: kind, depth, cell, value, aux1, aux2.
There are 16 kinds. Four of them change the board (`assign`, `unassign`,
`remove_candidate`, `restore_candidate`); the rest annotate the search
(`select_variable`, `try_value`, `propagate`, `contradiction`, `backtrack`,
`logical_deduction`, `exact_cover_select`, `exact_cover_deselect`,
`sat_decision`, `sat_propagate`, `solution`, `stop`). The meaning of aux1 and
aux2 depends on the kind; the trace CSV export adds a plain-language
description of every event.

A solver emits an annotation *before* the change it announces and a board
event *after* the change it describes, and it emits every change. Replaying the
events from the initial board therefore reproduces the solver's own state
after every event. Every 512 events the recorder also copies the solver's live
state; the tests check that replay and these checkpoints agree, and seeking
backwards replays forward from the nearest checkpoint.

A traced run keeps at most the trace limit (250,000 events by default). Later
events are counted but not stored: the run is marked truncated, the total is
reported, and playback stops at the last stored event. Tracing never changes a
solver's choices or random draws, which the tests check by comparing traced
and headless counters.

Times shown beside a traced run include the cost of recording. They are
labelled "with tracing (not a benchmark)" and are never compared with
benchmark times.

## Counters and comparability

Each counter declares the families it means the same thing in. A
backtracking node, an exact-cover row selection and a SAT decision are
different units of work, so the comparison table never lines them up:

- a counter that does not apply to an algorithm is shown as N/A (stored as
  `null`), never as zero;
- a counter that applies to every run in the comparison but means different
  things across their families is marked † and should be read within a family;
- the definitions are in `METRICS` (`src/domain/solvers/types.ts`) and in the
  table's row headers.

Search nodes count digits placed by search, not givens and not deductions.
Dead ends count points where a cell, a column or a clause had no option left.

## Benchmark protocol (`bench-1`)

The same code plans and summarises benchmarks in the browser worker and in
`scripts/benchmark.ts`.

1. **Plan.** Every (configuration, puzzle) pair runs in each round. Warm-up
   rounds come first and are excluded from the statistics; measured rounds
   follow. Each round visits the pairs in an order shuffled from the recorded
   seed, so no algorithm always runs first or last.
2. **Run.** Runs are headless: no trace, no yielding inside a run, time
   measured inside the solver with `performance.now()`, split into set-up,
   search and validation.
3. **Batch.** A measurement can time a batch of identical runs and report the
   mean. This is for runs shorter than the timer's resolution: browsers that
   are not cross-origin isolated tick in 0.1 ms steps, which is longer than
   most runs here. A batch ends at its first run that does not finish, and
   that run is recorded alone.
4. **Censor.** A run stopped by its budget did not finish; its time is a lower
   bound, not a measurement. Time quantiles use finished runs only, and the
   share that reached the budget is reported beside them, never averaged in.
5. **Summarise.** Median, quartiles and the 90th percentile per configuration,
   both per puzzle and pooled, with type-7 quantiles (linear interpolation
   between order statistics); throughput (finished runs per second of the
   compute spent on them); and the median of every counter over finished
   runs, with the same N/A and † rules as the comparison table. A summary is
   flagged *below timer resolution* when its median times its smallest batch
   size is under twice the measured resolution.
6. **Record.** Every record keeps the algorithm and its version, the puzzle
   with its clue count and rating, the round, the batch size, the status, the
   phase times and every counter. The specification keeps each puzzle's
   givens and source (suite version, or generator version and seed) and each
   configuration's options, seed and budget. The environment (software
   version, backend, runtime, platform, logical cores, measured timer
   resolution, cross-origin isolation, start time) is stored with the results
   and shown beside them. Nothing else about the person or device is
   recorded.

Pooled medians mix puzzles of very different difficulty. Compare
configurations puzzle by puzzle.

## Results

Run `npm run bench` to reproduce on your machine. Results are written to
`benchmarks/results/<date>-<label>.{md,json,csv}`: the Markdown summary, the
specification and summary as JSON, and one CSV row per run.

The run in `2026-12-09-node-24-darwin-arm64` used Node 24 on an Apple M1 Pro
with a 41 ns timer: 3 warm-up and 10 measured rounds, 8 suite puzzles, all 10
algorithms, 5 s budget. No run reached the budget. Observations from that run,
which may not hold on other machines:

- Naive backtracking spans more than three orders of magnitude across the
  suite (0.046 ms on the easy puzzle, 79.3 ms on the anti-naive one).
  `mrv`, `mrv-lcv`, `fc` and `mac` stay under 0.35 ms on every puzzle.
- MRV + LCV was slower than plain MRV on every puzzle except `minimal`
  (0.342 ms against 0.052 ms on `requires-search`). On puzzles this small,
  LCV's per-node cost is rarely recovered by a smaller tree.
- MAC was slower than forward checking on six of the eight puzzles and faster
  on the two that need the most search (expert 0.101 ms against 0.132 ms,
  minimal 0.107 ms against 0.120 ms), where its smaller tree pays for the arc
  revisions.
- Algorithm X took about 2.7 times as long as DLX while exploring the same
  tree; most of the difference is set-up (0.21 ms against 0.04 ms median).
- SAT took 0.59–0.71 ms on every puzzle, of which a median 0.50 ms is
  building the 12,000-clause encoding.
- The logic solver stalled on `requires-search`, as designed; the hybrid
  solved it.

These are single-machine measurements of in-house implementations written for
clarity and inspection. They rank these implementations on this suite; they do
not rank the algorithms in general.

## What these numbers do not mean

- **Not a general ranking.** A different suite (larger grids, adversarial
  instances, harder puzzles) can reorder the algorithms.
- **Not traced times.** Laboratory times with tracing include recording cost
  and are not benchmarks.
- **Not comparable across machines** without rerunning on both; the
  environment block says what each result was measured on.
- **Budget reached is not "no solution".** A run that hit its budget is
  censored, not failed.
- **Stalled is not "unsolvable".** It means the logic solver's technique set
  ran out.
