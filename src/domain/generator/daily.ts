/**
 * Date-derived puzzle seeds.
 *
 * "Daily" is only a deterministic puzzle source: the same local date maps to
 * the same seed and target difficulty on every device. There is no streak or
 * scoring attached to it.
 */

import { hashSeed } from '../sudoku/rng';
import type { DifficultyLabel, PuzzleRecord } from '../sudoku/puzzle';
import { generatePuzzle } from './generator';
import { bankPick } from './bank';

/** Local calendar date key, e.g. "2026-12-08". */
export function dateKey(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Target difficulty by weekday (Sunday..Saturday).
const BY_WEEKDAY: readonly DifficultyLabel[] = ['medium', 'easy', 'medium', 'hard', 'medium', 'hard', 'expert'];

export function dailyConfig(key: string): { target: DifficultyLabel; seed: number } {
  const weekday = new Date(`${key}T00:00:00`).getDay();
  return { target: BY_WEEKDAY[weekday] ?? 'medium', seed: hashSeed(`sudoku-lab:daily:${key}`) };
}

/**
 * Attempt cap for seeded requests. Seeded generation (daily puzzles, shared
 * seeds, research) is bounded by attempts only, never by wall-clock time, so a
 * slow device produces exactly the same puzzle as a fast one. Responsiveness
 * comes from running it in a worker that can be cancelled.
 */
export const SEEDED_MAX_ATTEMPTS = 2000;

/** Deterministic puzzle for a seed and target: generated, else a seeded bank pick. */
export function seededPuzzle(target: DifficultyLabel, seed: number): PuzzleRecord {
  return generatePuzzle({ target, seed, maxAttempts: SEEDED_MAX_ATTEMPTS })?.record ?? bankPick(target, seed);
}

/** The daily puzzle for a local date key. Identical on every device. */
export function dailyPuzzle(key: string): PuzzleRecord {
  const { target, seed } = dailyConfig(key);
  return seededPuzzle(target, seed);
}
