import type { Difficulty } from '@/sudoku/types';
import type { GameState } from '@/sudoku/game';
import { loadJSON, saveJSON, removeKey } from './storage';

// --- Daily streak ---
export interface DailyRecord {
  lastDate: string | null;
  streak: number;
  best: number;
  completed: string[];
}

const DAILY_KEY = 'daily';

export function loadDaily(): DailyRecord {
  return loadJSON<DailyRecord>(DAILY_KEY, { lastDate: null, streak: 0, best: 0, completed: [] });
}

export function isDailyDone(dateKey: string): boolean {
  return loadDaily().completed.includes(dateKey);
}

/** Record a daily win; streak continues if the previous day was the last win. */
export function recordDailyWin(dateKey: string, prevDateKey: string): DailyRecord {
  const rec = loadDaily();
  if (rec.completed.includes(dateKey)) return rec;
  rec.streak = rec.lastDate === prevDateKey ? rec.streak + 1 : 1;
  rec.best = Math.max(rec.best, rec.streak);
  rec.lastDate = dateKey;
  rec.completed = [...rec.completed, dateKey].slice(-90);
  saveJSON(DAILY_KEY, rec);
  return rec;
}

// --- Resume an in-progress game ---
export interface SavedGame {
  difficulty: Difficulty;
  filled: number;
  isDaily: boolean;
  state: GameState;
}

const SAVE_KEY = 'save';

export function saveGame(state: GameState, isDaily: boolean): void {
  if (state.status !== 'playing') {
    clearSave();
    return;
  }
  const filled = state.cells.filter((c) => c.value !== 0).length;
  // Drop undo history from the snapshot to keep the save small.
  saveJSON<SavedGame>(SAVE_KEY, {
    difficulty: state.difficulty,
    filled,
    isDaily,
    state: { ...state, past: [], future: [] },
  });
}

export function loadSave(): SavedGame | null {
  return loadJSON<SavedGame | null>(SAVE_KEY, null);
}

export function clearSave(): void {
  removeKey(SAVE_KEY);
}
