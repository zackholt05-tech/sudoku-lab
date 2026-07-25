import type { Difficulty, Puzzle } from './types';
import { gridFromString } from './grid';
import { PUZZLE_BANK } from './puzzles';

/** Pick a random precomputed puzzle for instant play / generation fallback. */
export function bankPuzzle(difficulty: Difficulty, rng: () => number = Math.random): Puzzle {
  const list = PUZZLE_BANK[difficulty];
  const e = list[Math.floor(rng() * list.length) % list.length];
  return {
    puzzle: gridFromString(e.puzzle),
    solution: gridFromString(e.solution),
    difficulty,
    givens: e.givens,
  };
}
