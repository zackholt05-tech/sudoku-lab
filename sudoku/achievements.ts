import type { Difficulty } from './types';

export interface AchievementCtx {
  difficulty: Difficulty;
  won: boolean;
  mistakes: number;
  hintsUsed: number;
  elapsedMs: number;
  streak: number;
}

export interface Achievement {
  id: string;
  name: string;
  desc: string;
  test: (c: AchievementCtx) => boolean;
}

export const ACHIEVEMENTS: Achievement[] = [
  { id: 'first-win', name: 'Liftoff', desc: 'Win your first puzzle', test: (c) => c.won },
  { id: 'flawless', name: 'Flawless', desc: 'Win with no mistakes', test: (c) => c.won && c.mistakes === 0 },
  { id: 'no-hints', name: 'Self-Reliant', desc: 'Win without a hint', test: (c) => c.won && c.hintsUsed === 0 },
  { id: 'hard-win', name: 'Deep Space', desc: 'Win a Hard puzzle', test: (c) => c.won && c.difficulty === 'hard' },
  { id: 'extreme-win', name: 'Event Horizon', desc: 'Win an Extreme puzzle', test: (c) => c.won && c.difficulty === 'extreme' },
  { id: 'speed-medium', name: 'Warp Speed', desc: 'Win Medium under 5:00', test: (c) => c.won && c.difficulty === 'medium' && c.elapsedMs < 300_000 },
  { id: 'streak-3', name: 'On a Roll', desc: 'Win 3 in a row', test: (c) => c.won && c.streak >= 3 },
  { id: 'streak-10', name: 'Unstoppable', desc: 'Win 10 in a row', test: (c) => c.won && c.streak >= 10 },
  { id: 'ace-hard', name: 'Ace', desc: 'Win Hard with no mistakes or hints', test: (c) => c.won && c.difficulty === 'hard' && c.mistakes === 0 && c.hintsUsed === 0 },
  { id: 'ace-extreme', name: 'Legend', desc: 'Win Extreme flawlessly, no hints', test: (c) => c.won && c.difficulty === 'extreme' && c.mistakes === 0 && c.hintsUsed === 0 },
];

export function achievementsEarned(ctx: AchievementCtx): string[] {
  return ACHIEVEMENTS.filter((a) => a.test(ctx)).map((a) => a.id);
}

export function achievementById(id: string): Achievement | undefined {
  return ACHIEVEMENTS.find((a) => a.id === id);
}
