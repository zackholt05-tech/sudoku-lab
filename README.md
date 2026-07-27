# Sudoku Space

A deep-space Sudoku built with Next.js, React, and TypeScript — synthwave audio, a
neon futuristic board, and a realistic animated starfield. Four difficulty tiers driven
by a **technique-graded generator** (every puzzle is proven to have a unique solution and
to be solvable by logic alone), plus the full gamified toolkit: pencil marks, hints,
lives, scoring & combos, timer, best times, achievements, and a deterministic daily
challenge.

**Play it:** deployed on Vercel.

![Next.js](https://img.shields.io/badge/Next.js-16-000?logo=next.js) ![License](https://img.shields.io/badge/license-MIT-4fe0ff)

## Features

- **Four difficulties — really.** `easy · medium · hard · extreme` are graded by the set
  of human techniques a puzzle actually requires (naked/hidden singles → locked
  candidates → pairs/triples → X-wing → XY-wing), not by counting givens. Puzzles that
  can't be solved without guessing are **rejected and regenerated**, so difficulty means
  something.
- **Guaranteed-unique puzzles.** Every generated board is verified to have exactly one
  solution before it reaches you.
- **Pencil marks.** Manual notes plus an optional **auto-candidates** mode that maintains
  them as you play.
- **Assists.** A next-logical-move **hint** engine, conflict / peer / same-number
  highlighting, undo / redo, and erase.
- **A real settings menu.** Music and effects **volume**, 3-strikes vs unlimited mistakes,
  auto-notes, auto-erase pencil marks, related-cell highlighting, the timer, and the theme.
- **Gamification.** Score with combos and speed / unit-completion bonuses, a timer,
  per-difficulty best times and win stats, unlockable achievements with toasts, and a
  **daily challenge** with a streak (same puzzle for everyone, every day).
- **Themes.** Swap the entire look, background, and soundtrack between **Deep Space** and
  **Karg** — a data-analytics brand theme with an electric-blue data-grid board, mono
  numerals, a live data-network background, and its own synth score. Gameplay is identical
  across themes, and the theme system is a registry so more can be added.
- **Audio.** Original in-code synth soundtracks (a dreamy synthwave loop for Deep Space, a
  cooler data-processing loop for Karg) and reactive SFX — each with its own volume and mute.
- **Deep-space visuals.** A dedicated animated starfield canvas (nebula, Milky-Way dust
  band, twinkling parallax stars) behind an angular neon board. Respects
  `prefers-reduced-motion`.
- **Runs entirely in your browser.** Puzzle generation happens off the main thread in a
  Web Worker; best times, stats, achievements, the daily streak, and an in-progress game
  all persist to `localStorage`. No backend, no accounts, no tracking.

## Controls

| Input | Action |
| --- | --- |
| Click / tap a cell | Select |
| `1`–`9` | Enter a digit (or a pencil mark in notes mode) |
| `Backspace` / `Delete` / `0` | Erase |
| Arrow keys | Move selection |
| `N` | Toggle notes mode |
| `H` | Hint |
| `Ctrl/⌘ + Z` | Undo |
| `Ctrl/⌘ + Shift + Z` or `Ctrl/⌘ + Y` | Redo |

## Getting started

```bash
npm install
npm run dev      # http://localhost:3000
```

```bash
npm run build    # production build
npm start        # serve the production build
npm test         # run the Vitest suite
```

Requires Node 18+.

## How it works

The Sudoku engine lives in `sudoku/` as **pure, DOM-free, unit-tested TypeScript**, so its
logic (and especially the generator's grading) is validated in Node before any UI runs.

- **`rng.ts`** — a seeded `mulberry32` PRNG + string hash, for reproducible generation and
  the daily puzzle.
- **`grid.ts`** — index math, the 27 units, peer sets, and bitmask candidate helpers.
- **`solver.ts`** — an MRV backtracking solver plus `countSolutions(grid, cap)` for
  uniqueness checks.
- **`techniques.ts`** — ranked human techniques used for **both grading and hints**; each
  returns the concrete move it found.
- **`generator.ts`** — builds a random full solution via band / stack / digit transforms,
  digs holes while keeping the solution unique, then grades the result. It only returns a
  puzzle that lands in the requested tier.
- **`generator.worker.ts`** — runs generation off-thread. `lib/puzzleSource.ts` serves an
  instant puzzle from a precomputed **bank** (`puzzles.ts`) and quietly swaps in a freshly
  generated one, so "New Game" never hangs.
- **`daily.ts`** — maps a date → seed → deterministic puzzle.
- **`game.ts` / `scoring.ts`** — the pure game reducer (place / note / auto-notes /
  undo-redo / mistakes / win) and the score math.

The UI is plain **React DOM** (a CSS-grid board — accessible and keyboard-friendly); the
only `<canvas>` is the background starfield. State flows through a tiny
`useSyncExternalStore` store (`lib/store.ts`).

### Regenerating the puzzle bank

```bash
npx tsx scripts/genbank.ts   # rewrites sudoku/puzzles.ts
```

## Tech

Next.js 16 (App Router, Turbopack) · React 19 · TypeScript · Tone.js · Vitest · deployed on
Vercel.

## License

[MIT](./LICENSE).
