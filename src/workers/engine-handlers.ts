/**
 * Engine worker handlers: generation, hints, board analysis, puzzle import
 * assessment and rating. Pure functions over plain data, so they run the same
 * in the worker and inline.
 */

import { analyzeBoard, hintChain } from '@/domain/deductions/engine';
import { ratePuzzle } from '@/domain/deductions/rating';
import { bankPick } from '@/domain/generator/bank';
import { SEEDED_MAX_ATTEMPTS, dailyConfig, dailyPuzzle, seededPuzzle } from '@/domain/generator/daily';
import { generatePuzzle } from '@/domain/generator/generator';
import { decodeBoard } from '@/domain/sudoku/core';
import { type DifficultyLabel, type PuzzleRecord, assessPuzzle, makePuzzleRecord, parsePuzzleText } from '@/domain/sudoku/puzzle';
import { randomSeed } from '@/domain/sudoku/rng';

/** Wall-clock budget for unseeded "new game" generation before the bank fallback. */
export const NEW_GAME_BUDGET_MS = 2500;
/**
 * Attempt cap for new games: the same cap as seeded generation, so any
 * generated new game is reproduced exactly by its seed (see docs/rating.md).
 */
export const NEW_GAME_MAX_ATTEMPTS = SEEDED_MAX_ATTEMPTS;

export interface GeneratedPuzzle {
  record: PuzzleRecord;
  /** 'bank' when generation missed its budget and a rated bank puzzle was used. */
  source: 'generated' | 'bank';
}

export type AssessOutcome =
  | { ok: false; error: string }
  | {
      ok: true;
      record: PuzzleRecord;
      conflicts: number[];
      playable: boolean;
      message: string;
    };

const UNIQUENESS_MESSAGE: Record<string, string> = {
  unique: 'Valid puzzle with exactly one solution.',
  multiple: 'This puzzle has more than one solution, so it cannot be played normally. It can still be analyzed in the Laboratory.',
  unsolvable: 'This puzzle has no solution.',
  unknown: 'The uniqueness check hit its search limit; the puzzle is too open to verify.',
};

export const engineHandlers = {
  /** New random game: time-budgeted, falls back to the rated bank. */
  generate(p: { target: DifficultyLabel; seed?: number }): GeneratedPuzzle {
    const seed = (p.seed ?? randomSeed()) >>> 0;
    const r = generatePuzzle({ target: p.target, seed, maxAttempts: NEW_GAME_MAX_ATTEMPTS, timeBudgetMs: NEW_GAME_BUDGET_MS });
    return r ? { record: r.record, source: 'generated' } : { record: bankPick(p.target, seed), source: 'bank' };
  },

  /** Seeded game: attempt-bounded so every device produces the same puzzle. */
  seeded(p: { target: DifficultyLabel; seed: number }): PuzzleRecord {
    return seededPuzzle(p.target, p.seed >>> 0);
  },

  daily(p: { key: string }): { record: PuzzleRecord; target: DifficultyLabel } {
    return { record: dailyPuzzle(p.key), target: dailyConfig(p.key).target };
  },

  hint(p: { values: string }) {
    return hintChain(decodeBoard(p.values));
  },

  analyze(p: { values: string }) {
    return analyzeBoard(decodeBoard(p.values));
  },

  /** Validate pasted puzzle text for import. */
  assess(p: { text: string }): AssessOutcome {
    const parsed = parsePuzzleText(p.text);
    if (!parsed.ok) return { ok: false, error: parsed.error };
    const a = assessPuzzle(parsed.board);
    const rating = a.uniqueness === 'unique' ? ratePuzzle(a.givens) : undefined;
    const record = makePuzzleRecord(a, 'imported', rating ? { rating } : {});
    return {
      ok: true,
      record,
      conflicts: a.conflicts,
      playable: a.uniqueness === 'unique',
      message: a.conflicts.length ? `Givens conflict at ${a.conflicts.length} cells.` : UNIQUENESS_MESSAGE[a.uniqueness],
    };
  },

  rate(p: { givens: string }) {
    return ratePuzzle(decodeBoard(p.givens));
  },
};

export type EngineHandlers = typeof engineHandlers;
