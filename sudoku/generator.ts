import type { Grid, Difficulty, Puzzle } from './types';
import { CELLS, emptyGrid, cloneGrid } from './grid';
import { solve, countSolutions } from './solver';
import { grade } from './techniques';
import { mulberry32, shuffle, type RNG } from './rng';

// Secondary signal only — grading by technique is authoritative.
const TARGET_GIVENS: Record<Difficulty, number> = {
  easy: 44,
  medium: 34,
  hard: 30,
  extreme: 26,
};

/** A random complete, valid solution grid. */
export function randomSolution(rng: RNG): Grid {
  const g = emptyGrid();
  solve(g, rng); // solving an empty grid with random candidate order → random solution
  return g;
}

/** Dig clues out of a full solution while keeping the solution unique. */
function dig(solution: Grid, rng: RNG, targetGivens: number): Grid {
  const puzzle = cloneGrid(solution);
  let givens = CELLS;
  const order = shuffle(
    Array.from({ length: CELLS }, (_, i) => i),
    rng,
  );
  for (const i of order) {
    if (givens <= targetGivens) break;
    const saved = puzzle[i];
    puzzle[i] = 0;
    if (countSolutions(puzzle, 2) === 1) givens--;
    else puzzle[i] = saved;
  }
  return puzzle;
}

function countGivens(g: Grid): number {
  let n = 0;
  for (let i = 0; i < CELLS; i++) if (g[i] !== 0) n++;
  return n;
}

export interface GenerateOptions {
  seed?: number;
  maxAttempts?: number;
  /** Wall-clock budget (ms). Generation stops (returns null) once exceeded. */
  timeBudgetMs?: number;
  now?: () => number;
}

/**
 * Generate a puzzle of exactly the requested difficulty. Each candidate is dug
 * to the target given-count (uniqueness enforced every removal), then graded by
 * the technique solver; only puzzles that grade EXACTLY into the target band
 * AND are fully solvable by logic (no guessing) are returned. Ungradeable or
 * off-band puzzles are rejected.
 *
 * Returns null if nothing matched within the attempt/time budget — callers fall
 * back to the precomputed puzzle bank.
 */
export function generate(difficulty: Difficulty, opts: GenerateOptions = {}): Puzzle | null {
  const rng: RNG = mulberry32(opts.seed ?? ((Math.random() * 2 ** 32) >>> 0));
  const maxAttempts = opts.maxAttempts ?? 300;
  const now = opts.now ?? (() => Date.now());
  const budget = opts.timeBudgetMs ?? Infinity;
  const start = now();

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (now() - start > budget) break;
    const solution = randomSolution(rng);
    const puzzle = dig(solution, rng, TARGET_GIVENS[difficulty]);
    if (grade(puzzle) === difficulty) {
      return { puzzle, solution, difficulty, givens: countGivens(puzzle) };
    }
  }
  return null;
}
