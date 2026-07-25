import { describe, it, expect } from 'vitest';
import { generate } from './generator';
import { DIFFICULTIES, type Difficulty } from './types';
import { countSolutions } from './solver';
import { grade, solveLogically } from './techniques';

// The make-or-break gate: for every difficulty, generated puzzles must have
// exactly one solution, grade into their target band, and be fully solvable by
// logic (matching the real solution — proving no technique makes a bad
// deduction).
const N = 6;

function checkOne(d: Difficulty, seed: number) {
  const p = generate(d, { seed, maxAttempts: 6000 });
  expect(p, `failed to generate ${d} (seed ${seed})`).not.toBeNull();
  if (!p) return;

  expect(countSolutions(p.puzzle, 2)).toBe(1); // unique
  expect(p.difficulty).toBe(d);
  expect(grade(p.puzzle)).toBe(d); // grades into target band

  const r = solveLogically(p.puzzle);
  expect(r.solved).toBe(true); // logically solvable, no guessing
  expect(r.grid).toEqual(p.solution); // and reaches the true solution

  for (let c = 0; c < 81; c++) {
    if (p.puzzle[c] !== 0) expect(p.puzzle[c]).toBe(p.solution[c]); // givens ⊆ solution
  }
}

describe('generator grading gate', () => {
  for (const d of DIFFICULTIES) {
    it(
      `generates ${N} unique, correctly-graded, logically-solvable ${d} puzzles`,
      () => {
        for (let i = 0; i < N; i++) checkOne(d, 4200 + i);
      },
      60000,
    );
  }
});
