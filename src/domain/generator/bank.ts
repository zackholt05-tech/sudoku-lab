/**
 * Rated fallback bank: instant, correctly labeled puzzles when generation has
 * not produced a match within its budget.
 */

import { decodeBoard } from '../sudoku/core';
import { type DifficultyLabel, type PuzzleRecord, makePuzzleRecord } from '../sudoku/puzzle';
import { ratePuzzle } from '../deductions/rating';
import { BANK, BANK_GENERATOR_VERSION, type BankEntry } from './bank-data';

export function bankEntries(target: DifficultyLabel): BankEntry[] {
  return BANK.filter((e) => e.target === target);
}

/** Materialize a bank entry as a full puzzle record (rating recomputed, not trusted). */
export function bankRecord(entry: BankEntry): PuzzleRecord {
  const givens = decodeBoard(entry.givens);
  return makePuzzleRecord(
    {
      givens,
      clueCount: givens.filter(Boolean).length,
      conflicts: [],
      uniqueness: 'unique',
      solution: decodeBoard(entry.solution),
    },
    'bank',
    {
      generator: { version: BANK_GENERATOR_VERSION, seed: entry.seed, target: entry.target },
      rating: ratePuzzle(givens),
    },
  );
}

/** Pick a bank puzzle deterministically from a seed. */
export function bankPick(target: DifficultyLabel, seed: number): PuzzleRecord {
  const list = bankEntries(target);
  return bankRecord(list[(seed >>> 0) % list.length]);
}
