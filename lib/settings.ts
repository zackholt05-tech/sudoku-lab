import { loadJSON, saveJSON } from './storage';

export interface Settings {
  strikes: boolean; // true = 3-strikes mode; false = unlimited mistakes
  autoNotes: boolean; // auto-fill candidate pencil marks
}

const KEY = 'settings';
const DEFAULT: Settings = { strikes: true, autoNotes: false };

export function loadSettings(): Settings {
  return { ...DEFAULT, ...loadJSON<Partial<Settings>>(KEY, {}) };
}

export function saveSettings(s: Settings): void {
  saveJSON(KEY, s);
}
