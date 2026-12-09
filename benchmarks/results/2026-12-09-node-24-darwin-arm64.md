# Solver benchmark, 2026-12-09

Protocol bench-1: 3 warm-up and 10 measured rounds, 1 run(s) per measurement, order seed 1, time budget 5000 ms per run. Headless runs (no tracing). Times are solver compute time in milliseconds; quantiles use finished runs only (timeouts are censored).

## Environment

- Software: Sudoku Lab 0.1.0
- Backend: TypeScript in Node
- Runtime: Node v24.18.0
- Platform: darwin 25.6.0 arm64
- CPU: Apple M1 Pro (10 logical cores)
- Memory: 16 GiB
- Timer resolution (measured): 41 ns
- Source revision: 7dcdf9c with uncommitted changes
- Puzzles: suite golden-1
- Records: 1040 (800 measured), one row per run in the CSV beside this file

## All puzzles pooled

| Configuration | Runs | Finished | Budget reached | Median ms | IQR ms | p90 ms | Puzzles/s | Notes |
|---|--:|--:|--:|--:|--:|--:|--:|---|
| Naive backtracking | 80 | 80 | 0 | 4.75 | 0.325–10.28 | 79.05 | 72 |  |
| MRV backtracking | 80 | 80 | 0 | 0.051 | 0.040–0.084 | 0.162 | 13,925 |  |
| MRV + LCV | 80 | 80 | 0 | 0.126 | 0.047–0.210 | 0.335 | 7,064 |  |
| Forward checking | 80 | 80 | 0 | 0.050 | 0.044–0.109 | 0.131 | 15,494 |  |
| MAC (AC-3) | 80 | 80 | 0 | 0.056 | 0.049–0.087 | 0.106 | 15,938 |  |
| Algorithm X | 80 | 80 | 0 | 0.356 | 0.322–0.411 | 0.470 | 2,705 |  |
| Dancing Links (DLX) | 80 | 80 | 0 | 0.130 | 0.112–0.145 | 0.175 | 7,956 |  |
| SAT (DPLL) | 80 | 80 | 0 | 0.622 | 0.574–0.764 | 0.929 | 1,384 |  |
| Human-style logic | 80 | 80 | 0 | 0.359 | 0.237–0.542 | 0.605 | 2,707 | 10 stalled |
| Logic + search | 80 | 80 | 0 | 0.348 | 0.241–0.547 | 0.688 | 2,653 |  |

## Median ms by puzzle

| Configuration | Easy (38 clues) | Medium (30 clues) | Hard (26 clues) | Expert (26 clues) | Requires search (24 clues) | Minimal (22 clues) | Anti-naive (24 clues) | Unsatisfiable (27 clues) |
|---|--:|--:|--:|--:|--:|--:|--:|--:|
| Naive backtracking | 0.046 | 0.241 | 10.21 | 6.66 | 0.356 | 10.38 | 79.33 | 2.86 |
| MRV backtracking | 0.033 | 0.053 | 0.046 | 0.153 | 0.052 | 0.165 | 0.050 | 0.012 |
| MRV + LCV | 0.042 | 0.098 | 0.056 | 0.202 | 0.342 | 0.142 | 0.217 | 0.014 |
| Forward checking | 0.034 | 0.052 | 0.051 | 0.132 | 0.047 | 0.120 | 0.050 | 0.011 |
| MAC (AC-3) | 0.042 | 0.060 | 0.052 | 0.101 | 0.054 | 0.107 | 0.055 | 0.015 |
| Algorithm X | 0.308 | 0.387 | 0.374 | 0.344 | 0.376 | 0.340 | 0.458 | 0.220 |
| Dancing Links (DLX) | 0.105 | 0.146 | 0.130 | 0.139 | 0.129 | 0.120 | 0.184 | 0.040 |
| SAT (DPLL) | 0.597 | 0.612 | 0.659 | 0.603 | 0.600 | 0.590 | 0.661 | 0.706 |
| Human-style logic | 0.160 | 0.353 | 0.444 | 0.571 | 0.610 (stalled) | 0.284 | 0.340 | 0.018 |
| Logic + search | 0.165 | 0.323 | 0.457 | 0.590 | 0.704 | 0.264 | 0.356 | 0.020 |

Pooled medians mix puzzles of very different difficulty; compare configurations puzzle by puzzle. "Stalled": the logical solver finished without a solution (it never guesses). Single-machine results: rerun `npx tsx scripts/benchmark.ts` to compare on another machine.
