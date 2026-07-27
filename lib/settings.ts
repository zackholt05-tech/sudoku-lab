import { loadJSON, saveJSON } from './storage';
import { DEFAULT_THEME, type ThemeId } from './themes';

export interface Settings {
  strikes: boolean; // true = 3-strikes mode; false = unlimited mistakes
  autoNotes: boolean; // auto-fill candidate pencil marks
  autoErase: boolean; // placing a digit clears it from peers' pencil marks
  highlight: boolean; // highlight peers (row/col/box) + same-number cells
  showTimer: boolean; // show the timer in the HUD
  theme: ThemeId; // visual + audio theme
}

const KEY = 'settings';
const DEFAULT: Settings = {
  strikes: true,
  autoNotes: false,
  autoErase: true,
  highlight: true,
  showTimer: true,
  theme: DEFAULT_THEME,
};

export function loadSettings(): Settings {
  return { ...DEFAULT, ...loadJSON<Partial<Settings>>(KEY, {}) };
}

export function saveSettings(s: Settings): void {
  saveJSON(KEY, s);
}
