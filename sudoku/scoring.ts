import type { Difficulty } from './types';

export const DIFF_MULT: Record<Difficulty, number> = { easy: 1, medium: 2, hard: 3, extreme: 5 };
export const BASE_PLACEMENT = 8;
export const UNIT_BONUS = 40;
export const MISTAKE_PENALTY = 25;
export const MAX_COMBO = 20;

const PAR_SECONDS: Record<Difficulty, number> = { easy: 300, medium: 600, hard: 900, extreme: 1500 };

/** Points for a correct placement, scaled by difficulty and current combo. */
export function placementScore(difficulty: Difficulty, combo: number): number {
  const comboMult = 1 + Math.min(combo, MAX_COMBO) * 0.1;
  return Math.round(BASE_PLACEMENT * DIFF_MULT[difficulty] * comboMult);
}

/** End-of-game bonus for finishing under par. */
export function speedBonus(difficulty: Difficulty, elapsedMs: number): number {
  const under = Math.max(0, PAR_SECONDS[difficulty] - elapsedMs / 1000);
  return Math.round(under * DIFF_MULT[difficulty]);
}

export function formatTime(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
