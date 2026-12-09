/**
 * Technique-based difficulty rating, version `rating-1`.
 *
 * Rule: solve with the deduction engine in canonical order. The label follows
 * the hardest technique tier the solve path needed (1 Easy, 2 Medium, 3 Hard,
 * 4 Expert). If the supported techniques stall, the puzzle "requires search
 * under rating-1" and gets no label — that is a statement about this technique
 * set, not about human solvability in general. Clue count is recorded
 * separately and never affects the label.
 */

import { type Board, countFilled } from '../sudoku/core';
import type { DifficultyLabel } from '../sudoku/puzzle';
import { solveLogically } from './engine';
import { TECHNIQUE_BY_ID, type TechniqueId } from './types';

export const RATING_VERSION = 'rating-1';

export interface PuzzleRating {
  version: typeof RATING_VERSION;
  label: DifficultyLabel | null;
  requiresSearch: boolean;
  hardestTier: number;
  hardestTechnique: TechniqueId | null;
  /** Sum of technique weights over the logical solve path. */
  score: number;
  steps: number;
  techniqueCounts: Partial<Record<TechniqueId, number>>;
  clueCount: number;
}

const TIER_LABEL: Record<number, DifficultyLabel> = { 1: 'easy', 2: 'medium', 3: 'hard', 4: 'expert' };
export const LABEL_TIER: Record<DifficultyLabel, number> = { easy: 1, medium: 2, hard: 3, expert: 4 };

export function ratePuzzle(givens: Board): PuzzleRating {
  const r = solveLogically(givens, { skipHash: true });
  const counts: Partial<Record<TechniqueId, number>> = {};
  let hardestTier = 0;
  let hardest: TechniqueId | null = null;
  let score = 0;
  for (const s of r.steps) {
    const info = TECHNIQUE_BY_ID[s.technique];
    counts[s.technique] = (counts[s.technique] ?? 0) + 1;
    score += info.weight;
    if (info.tier > hardestTier) {
      hardestTier = info.tier;
      hardest = s.technique;
    }
  }
  const requiresSearch = r.status !== 'solved';
  return {
    version: RATING_VERSION,
    label: requiresSearch ? null : TIER_LABEL[Math.max(1, hardestTier)],
    requiresSearch,
    hardestTier,
    hardestTechnique: hardest,
    score: Math.round(score * 10) / 10,
    steps: r.steps.length,
    techniqueCounts: counts,
    clueCount: countFilled(givens),
  };
}

export function ratingLabelText(r: PuzzleRating | undefined): string {
  if (!r) return 'Unrated';
  if (r.requiresSearch) return 'Requires search';
  return r.label ? r.label[0].toUpperCase() + r.label.slice(1) : 'Unrated';
}
