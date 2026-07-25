import type { Difficulty } from './types';
import { hashSeed } from './rng';

/** Local date key like "2026-07-25". */
export function todayKey(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`;
}

export function yesterdayKey(d: Date = new Date()): string {
  return todayKey(new Date(d.getTime() - 86_400_000));
}

// Difficulty by day of week (Sun..Sat) — a gentle weekly rhythm.
const BY_DOW: Difficulty[] = ['medium', 'easy', 'medium', 'hard', 'medium', 'hard', 'extreme'];

/** Deterministic difficulty + seed for a given date — same puzzle for everyone. */
export function dailyConfig(dateKey: string): { difficulty: Difficulty; seed: number } {
  const dow = new Date(`${dateKey}T00:00:00`).getDay();
  return { difficulty: BY_DOW[dow] ?? 'medium', seed: hashSeed(`daily:${dateKey}`) };
}
