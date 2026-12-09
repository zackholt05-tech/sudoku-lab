/**
 * Seeded puzzle generator, version `gen-2`.
 *
 * 1. Build a complete grid by randomized exact search (seeded).
 * 2. Remove clues in a seeded order, keeping a removal only if the puzzle
 *    still has exactly one solution (the counter stops at two).
 * 3. Rate the result with `rating-1`; accept only an exact label match.
 *
 * Output is a pure function of (seed, target, options, generator version).
 * Attempts and wall time are bounded; `null` means "no match within budget"
 * and callers fall back to the rated bank instead of mislabeling.
 */

import { type Board, CELLS, type MutableBoard, countFilled } from '../sudoku/core';
import { mulberry32, shuffle } from '../sudoku/rng';
import { countSolutions, randomCompleteGrid } from '../sudoku/solve';
import { type DifficultyLabel, type PuzzleRecord, makePuzzleRecord } from '../sudoku/puzzle';
import { type PuzzleRating, ratePuzzle } from '../deductions/rating';

export const GENERATOR_VERSION = 'gen-2';

/** Clue floor per target: digging stops here (secondary signal only; the rating decides). */
const CLUE_TARGET: Record<DifficultyLabel, number> = {
  easy: 38,
  medium: 30,
  hard: 26,
  expert: 22,
};

export interface GenerateOptions {
  target: DifficultyLabel;
  seed: number;
  /** Remove clues in 180°-rotational pairs (aesthetic only; uniqueness is still checked). */
  symmetric?: boolean;
  maxAttempts?: number;
  timeBudgetMs?: number;
  now?: () => number;
  /** Observes every attempt's rating (measurement only; never changes the output). */
  onAttempt?: (rating: PuzzleRating, attempt: number) => void;
}

export interface GenerateResult {
  record: PuzzleRecord;
  attempts: number;
}

/**
 * Remove clues from a complete grid in `order`, keeping each removal only if
 * the puzzle still has exactly one solution, until `floor` clues remain or the
 * order is exhausted. With `symmetric`, clues go in 180°-rotational pairs.
 */
export function digPuzzle(solution: Board, order: readonly number[], floor: number, symmetric: boolean): MutableBoard {
  const puzzle = solution.slice();
  let clues = CELLS;
  for (const i of order) {
    if (clues <= floor) break;
    if (puzzle[i] === 0) continue;
    const j = CELLS - 1 - i;
    const pair = symmetric && j !== i && puzzle[j] !== 0;
    const si = puzzle[i];
    const sj = puzzle[j];
    puzzle[i] = 0;
    if (pair) puzzle[j] = 0;
    if (countSolutions(puzzle, { cap: 2 }).count === 1) {
      clues -= pair ? 2 : 1;
    } else {
      puzzle[i] = si;
      if (pair) puzzle[j] = sj;
    }
  }
  return puzzle;
}

export function generatePuzzle(opts: GenerateOptions): GenerateResult | null {
  const rng = mulberry32(opts.seed);
  const maxAttempts = opts.maxAttempts ?? 500;
  const now = opts.now ?? (() => Date.now());
  const budget = opts.timeBudgetMs ?? Number.POSITIVE_INFINITY;
  const start = now();
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (now() - start > budget) break;
    const solution = randomCompleteGrid(rng);
    const order = shuffle(
      Array.from({ length: CELLS }, (_, i) => i),
      rng,
    );
    const puzzle = digPuzzle(solution, order, CLUE_TARGET[opts.target], opts.symmetric ?? false);
    const rating = ratePuzzle(puzzle);
    opts.onAttempt?.(rating, attempt);
    if (rating.label !== opts.target) continue;
    const record = makePuzzleRecord(
      { givens: puzzle, clueCount: countFilled(puzzle), conflicts: [], uniqueness: 'unique', solution },
      'generated',
      { generator: { version: GENERATOR_VERSION, seed: opts.seed, target: opts.target }, rating },
    );
    return { record, attempts: attempt };
  }
  return null;
}
