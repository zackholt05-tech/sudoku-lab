import type { Difficulty } from '@/sudoku/types';
import { loadJSON, saveJSON } from './storage';

export interface DiffStats {
  played: number;
  won: number;
  bestMs: number | null;
  currentStreak: number;
  bestStreak: number;
}

export type Stats = Record<Difficulty, DiffStats>;

const STATS_KEY = 'stats';
const ACH_KEY = 'achievements';

const emptyDiff = (): DiffStats => ({
  played: 0,
  won: 0,
  bestMs: null,
  currentStreak: 0,
  bestStreak: 0,
});

export function loadStats(): Stats {
  return loadJSON<Stats>(STATS_KEY, {
    easy: emptyDiff(),
    medium: emptyDiff(),
    hard: emptyDiff(),
    extreme: emptyDiff(),
  });
}

export function recordResult(
  difficulty: Difficulty,
  won: boolean,
  elapsedMs: number,
): { stats: Stats; newBest: boolean } {
  const stats = loadStats();
  const d = stats[difficulty] ?? emptyDiff();
  d.played += 1;
  let newBest = false;
  if (won) {
    d.won += 1;
    d.currentStreak += 1;
    d.bestStreak = Math.max(d.bestStreak, d.currentStreak);
    if (d.bestMs == null || elapsedMs < d.bestMs) {
      d.bestMs = elapsedMs;
      newBest = true;
    }
  } else {
    d.currentStreak = 0;
  }
  stats[difficulty] = d;
  saveJSON(STATS_KEY, stats);
  return { stats, newBest };
}

export function loadUnlocked(): string[] {
  return loadJSON<string[]>(ACH_KEY, []);
}

/** Persist newly-earned achievement ids; return the ones that are new. */
export function unlockAchievements(ids: string[]): string[] {
  const cur = new Set(loadUnlocked());
  const newly = ids.filter((id) => !cur.has(id));
  if (newly.length) {
    newly.forEach((id) => cur.add(id));
    saveJSON(ACH_KEY, [...cur]);
  }
  return newly;
}
