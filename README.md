# Sudoku Lab

A Sudoku research workstation by Zackary Holt. Play with hints that explain themselves, replay your
decisions, trace classical solvers step by step and see how much information each placement removes.
Everything runs and is stored in your browser: no accounts, no backend, no tracking.

**Live:** [sudoku.zackaryholt.com](https://sudoku.zackaryholt.com)

## Modules

| Module | What it does |
| --- | --- |
| **Play** | Solve generated, daily, seeded or imported puzzles. Every hint names its technique and shows the evidence cells before it changes the board. Sessions resume after a reload. |
| **Analytics** | Solve times, accuracy, stalls and where on the board your attention goes, across every stored session, with a 53-week activity grid. |
| **Information** | Candidate entropy per cell and unit, and how many bits each placement removes from the puzzle. |
| **Laboratory** | Backtracking, constraint propagation, exact cover and SAT on the same puzzle, traced event by event and benchmarked. |
| **Neural Lab** | Five small networks (MLP, CNN, graph, recurrent, transformer) and an experimental placement policy, run in the browser: watch the recurrent model converge, inspect any model's probabilities on any board, and compare exact search with and without a model's value order. |
| **Review** | Replay a finished session move by move, with each action classified and the evidence behind it. |

## Keyboard

| Keys | Action |
| --- | --- |
| `1`–`9` | Place a digit, or toggle a note in notes mode |
| Arrow keys | Move between cells |
| `Backspace` / `Delete` | Clear the cell (digit first, then notes) |
| `N` | Toggle notes mode |
| `Ctrl/⌘ Z` | Undo |
| `Ctrl/⌘ Shift Z` or `Ctrl Y` | Redo |
| `H` | Open a hint |
| `Z` | Toggle Zen (can be turned off in settings) |
| `Space` | Pause or resume (when the board has focus) |
| `Esc` | Close the inspector or dialog, or exit Zen |

## Getting started

Requires Node 22 or later.

```bash
npm install
npm run dev          # http://localhost:3000
```

```bash
npm run build        # static export to out/
npm start            # serve out/ on http://localhost:3000
npm run lint
npm run typecheck
npm test             # unit tests (Vitest)
npm run test:e2e     # end-to-end tests (Playwright); build first
npm run bench        # solver benchmarks
```

## How it is built

Next.js 16 as a static export, React 19, TypeScript, Tailwind CSS 4 and zustand.

- `src/domain/` holds the engine as plain TypeScript with no DOM: the board model, candidates,
  deduction techniques, the generator and difficulty rating, the solvers, metrics and session analysis.
- `src/workers/` runs the engine, the analysis and the laboratory in Web Workers, off the main thread.
- `src/storage/` keeps sessions and settings in IndexedDB, validated against schemas on read.
- `src/features/` has one folder per module; `src/components/` has the board, charts, shell and effects.
- `research/` is the Python pipeline that trains and exports the Neural Lab models. See
  [research/README.md](research/README.md).

## Methodology

- [Difficulty rating and generation](docs/rating.md)
- [Metrics](docs/metrics.md)
- [Information](docs/information.md)
- [Solvers](docs/solver-methodology.md)
- [Neural Lab research](docs/research-methodology.md)

## License

Copyright 2026 Zackary Holt. Licensed under the [Apache License 2.0](./LICENSE), model weights included.
Third-party code and fonts keep the licenses noted in their files.
