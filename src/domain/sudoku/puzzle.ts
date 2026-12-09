/**
 * Versioned puzzle records, content-derived IDs and strict text import.
 *
 * A puzzle ID depends only on its givens (`sl1-` + 16 hex chars of SHA-256 of
 * the canonical 81-digit encoding), so the same puzzle gets the same ID on
 * every device and in the research pipeline. No device or account data is
 * ever part of a record.
 */

import {
  CELLS,
  type Board,
  type MutableBoard,
  conflictCells,
  countFilled,
  decodeBoard,
  encodeBoard,
  isValidSolution,
} from './core';
import { sha256Hex } from './sha256';
import { countSolutions, type UniquenessStatus } from './solve';
import type { PuzzleRating } from '../deductions/rating';

export const PUZZLE_SCHEMA_VERSION = 1;

export type DifficultyLabel = 'easy' | 'medium' | 'hard' | 'expert';
export const DIFFICULTY_LABELS: readonly DifficultyLabel[] = ['easy', 'medium', 'hard', 'expert'];
export const DIFFICULTY_NAME: Record<DifficultyLabel, string> = {
  easy: 'Easy',
  medium: 'Medium',
  hard: 'Hard',
  expert: 'Expert',
};

export type PuzzleOrigin = 'generated' | 'bank' | 'imported' | 'fixture' | 'legacy';

export interface PuzzleRecord {
  schemaVersion: typeof PUZZLE_SCHEMA_VERSION;
  id: string;
  /** Canonical 81-digit givens ('0' = empty). */
  givens: string;
  /** Verified unique solution, when known. */
  solution: string | null;
  uniqueness: UniquenessStatus;
  clueCount: number;
  origin: PuzzleOrigin;
  generator?: { version: string; seed: number; target?: DifficultyLabel };
  rating?: PuzzleRating;
  provenance?: { source: string; license?: string; note?: string };
}

/** Content-derived puzzle ID for a givens board. */
export function puzzleIdOf(givens: Board | string): string {
  const s = typeof givens === 'string' ? givens : encodeBoard(givens);
  return `sl1-${sha256Hex(s).slice(0, 16)}`;
}

export type ParseResult =
  | { ok: true; board: MutableBoard }
  | { ok: false; error: string };

/**
 * Parse pasted puzzle text: digits 1–9 are givens, `0` or `.` are empty cells,
 * whitespace (including newlines) is ignored. Anything else is rejected with a
 * human-readable reason; no characters are silently coerced.
 */
export function parsePuzzleText(text: string): ParseResult {
  if (text.length > 4096) return { ok: false, error: 'Input is too long to be a 9×9 puzzle.' };
  const compact = text.replace(/\s+/g, '');
  const bad = compact.search(/[^0-9.]/);
  if (bad !== -1) {
    return {
      ok: false,
      error: `Unexpected character "${compact[bad]}" at position ${bad + 1}. Use digits 1–9, with 0 or . for empty cells.`,
    };
  }
  if (compact.length !== CELLS) {
    return { ok: false, error: `Expected 81 cells but found ${compact.length}.` };
  }
  return { ok: true, board: Array.from(compact, (ch) => (ch === '.' ? 0 : ch.charCodeAt(0) - 48)) };
}

export interface PuzzleAssessment {
  givens: MutableBoard;
  clueCount: number;
  conflicts: number[];
  uniqueness: UniquenessStatus;
  solution: MutableBoard | null;
}

/**
 * Validate a candidate puzzle: conflicts among givens and solution count
 * (bounded by `maxNodes`, so hostile imports cannot hang the worker).
 */
export function assessPuzzle(givens: Board, maxNodes = 2_000_000): PuzzleAssessment {
  const conflicts = [...conflictCells(givens)].sort((a, b) => a - b);
  const base = { givens: givens.slice(), clueCount: countFilled(givens), conflicts };
  if (conflicts.length) return { ...base, uniqueness: 'unsolvable', solution: null };
  const r = countSolutions(givens, { cap: 2, maxNodes });
  if (!r.complete) return { ...base, uniqueness: 'unknown', solution: null };
  if (r.count === 0) return { ...base, uniqueness: 'unsolvable', solution: null };
  if (r.count === 1) return { ...base, uniqueness: 'unique', solution: r.firstSolution };
  return { ...base, uniqueness: 'multiple', solution: null };
}

/** Build a record from an assessed puzzle. */
export function makePuzzleRecord(
  a: PuzzleAssessment,
  origin: PuzzleOrigin,
  extra: Pick<PuzzleRecord, 'generator' | 'rating' | 'provenance'> = {},
): PuzzleRecord {
  const givens = encodeBoard(a.givens);
  return {
    schemaVersion: PUZZLE_SCHEMA_VERSION,
    id: puzzleIdOf(givens),
    givens,
    solution: a.solution ? encodeBoard(a.solution) : null,
    uniqueness: a.uniqueness,
    clueCount: a.clueCount,
    origin,
    ...extra,
  };
}

/** Normal Play requires a unique, verified solution. */
export function isPlayable(p: PuzzleRecord): boolean {
  if (p.uniqueness !== 'unique' || !p.solution) return false;
  return isValidSolution(decodeBoard(p.solution), decodeBoard(p.givens));
}
