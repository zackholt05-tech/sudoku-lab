/**
 * Comparison rules (`metrics-1`). Records and like-for-like comparisons only
 * use results that measure the same thing:
 *
 * - completed, with no applied hints and no reveals (unassisted);
 * - first attempt at that puzzle (repeats benefit from memory);
 * - an engine-produced puzzle (`generated` or the rated `bank` catalogue), so
 *   the rating label means the same puzzle population. Imported puzzles can
 *   be arbitrarily easy for their label (a near-complete grid still rates
 *   Easy), and legacy games predate event capture;
 * - a rating label (puzzles needing search have no category); results are
 *   only compared within the same rating version and label (the cohort).
 *
 * Everything else still appears in history and in per-session analysis.
 */

import type { DifficultyLabel } from '../sudoku/puzzle';
import { type SessionRecord, isAssisted } from '../sessions/session';

export type IneligibleReason = 'not-completed' | 'assisted' | 'repeat-attempt' | 'imported' | 'legacy' | 'unrated';

export const INELIGIBLE_TEXT: Record<IneligibleReason, string> = {
  'not-completed': 'Only completed games count toward records.',
  assisted: 'Assisted games are not compared with records.',
  'repeat-attempt': 'Repeat attempts of the same puzzle are not compared with first-attempt records.',
  imported: 'Imported puzzles are kept out of records: their rating label does not guarantee a comparable puzzle.',
  legacy: 'Games carried over from the previous version have no move history and are kept out of records.',
  unrated: 'Puzzles without a rating label have no record category.',
};

/** Comparable results share a rating version and label (e.g. `rating-1/hard`). */
export const cohortKey = (ratingVersion: string, label: DifficultyLabel): string => `${ratingVersion}/${label}`;

export function comparisonEligibility(s: Pick<SessionRecord, 'status' | 'assistance' | 'attempt' | 'puzzle' | 'legacy'>):
  | { eligible: true; label: DifficultyLabel; cohort: string }
  | { eligible: false; reason: IneligibleReason } {
  if (s.status !== 'completed') return { eligible: false, reason: 'not-completed' };
  if (isAssisted(s)) return { eligible: false, reason: 'assisted' };
  if (s.legacy || s.puzzle.origin === 'legacy') return { eligible: false, reason: 'legacy' };
  if (s.attempt !== 1) return { eligible: false, reason: 'repeat-attempt' };
  if (s.puzzle.origin !== 'generated' && s.puzzle.origin !== 'bank') return { eligible: false, reason: 'imported' };
  const label = s.puzzle.rating?.label;
  if (!label) return { eligible: false, reason: 'unrated' };
  return { eligible: true, label, cohort: cohortKey(s.puzzle.rating!.version, label) };
}
