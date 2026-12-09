import { describe, expect, it } from 'vitest';
import { decodeBoard, isValidSolution } from '../sudoku/core';
import { DIFFICULTY_LABELS, isPlayable, puzzleIdOf } from '../sudoku/puzzle';
import { countSolutions } from '../sudoku/solve';
import { ratePuzzle } from '../deductions/rating';
import { generatePuzzle, GENERATOR_VERSION } from './generator';
import { BANK } from './bank-data';
import { bankPick, bankRecord } from './bank';

describe('generator gen-2', () => {
  it.each(DIFFICULTY_LABELS)('produces a unique, correctly rated %s puzzle', (target) => {
    const r = generatePuzzle({ target, seed: 4242, maxAttempts: 3000 });
    expect(r).not.toBeNull();
    const rec = r!.record;
    const givens = decodeBoard(rec.givens);
    expect(countSolutions(givens, { cap: 2 }).count).toBe(1);
    expect(isValidSolution(decodeBoard(rec.solution!), givens)).toBe(true);
    expect(rec.rating?.label).toBe(target);
    expect(ratePuzzle(givens).label).toBe(target);
    expect(rec.generator).toEqual({ version: GENERATOR_VERSION, seed: 4242, target });
    expect(rec.id).toBe(puzzleIdOf(rec.givens));
  });

  it('is deterministic per seed and target', () => {
    const a = generatePuzzle({ target: 'medium', seed: 77 });
    const b = generatePuzzle({ target: 'medium', seed: 77 });
    expect(a?.record.givens).toBe(b?.record.givens);
    expect(generatePuzzle({ target: 'medium', seed: 78 })?.record.givens).not.toBe(a?.record.givens);
  });

  it('keeps givens as a subset of the solution', () => {
    const r = generatePuzzle({ target: 'easy', seed: 5 })!;
    for (let i = 0; i < 81; i++) {
      if (r.record.givens[i] !== '0') expect(r.record.givens[i]).toBe(r.record.solution![i]);
    }
  });

  it('respects the attempt budget', () => {
    expect(generatePuzzle({ target: 'expert', seed: 1, maxAttempts: 0 })).toBeNull();
  });

  it('supports symmetric digging', () => {
    const r = generatePuzzle({ target: 'easy', seed: 11, symmetric: true })!;
    for (let i = 0; i < 81; i++) expect(r.record.givens[i] === '0').toBe(r.record.givens[80 - i] === '0');
  });
});

describe('rated bank', () => {
  it('contains only unique puzzles whose rating matches their label', () => {
    expect(BANK.length).toBe(48);
    for (const e of BANK) {
      const rec = bankRecord(e);
      expect(isPlayable(rec)).toBe(true);
      expect(rec.rating?.label).toBe(e.target);
    }
  });

  it('picks deterministically from a seed', () => {
    expect(bankPick('hard', 3).id).toBe(bankPick('hard', 3).id);
  });
});
