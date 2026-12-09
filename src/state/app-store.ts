/**
 * App-wide client state: preferences, storage readiness, Zen, dialogs and the
 * status strip. Session gameplay lives in SessionController, not here.
 */

import { create } from 'zustand';
import type { Backend } from '@/storage/db';
import { DEFAULT_PREFS, PREFS_KEY, type Prefs, type ThemePref, parsePrefs, readPrefs, writePrefs } from '@/storage/prefs';
import { getStorage, migrateLegacy } from '@/storage/repository';
import { broadcast, onTabMessage } from '@/storage/tabs';

export interface StatusInfo {
  puzzleId?: string;
  mode?: string;
  unsaved?: number;
  readOnly?: boolean;
}

interface AppState {
  prefs: Prefs;
  prefsLoaded: boolean;
  storage: { status: 'idle' | 'opening' | 'ready'; backend: Backend | null; warning?: string; migrationNotes: string[] };
  zen: boolean;
  dialog: null | 'settings' | 'help';
  status: StatusInfo;
  /** Bumped whenever another tab (or this one) changes stored sessions. */
  sessionsVersion: number;

  loadPrefs(): void;
  setPrefs(patch: Partial<Prefs> | ((p: Prefs) => Partial<Prefs>)): void;
  initStorage(): Promise<Backend>;
  setZen(z: boolean): void;
  openDialog(d: AppState['dialog']): void;
  setStatus(s: StatusInfo): void;
  bumpSessions(): void;
  dismissMigrationNotes(): void;
}

export function resolveTheme(pref: ThemePref): 'dark' | 'light' {
  if (pref !== 'system') return pref;
  return typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

function applyTheme(pref: ThemePref): void {
  if (typeof document !== 'undefined') document.documentElement.dataset.theme = resolveTheme(pref);
}

let storagePromise: Promise<Backend> | null = null;
let tabListener = false;

export const useApp = create<AppState>((set, get) => ({
  prefs: DEFAULT_PREFS,
  prefsLoaded: false,
  storage: { status: 'idle', backend: null, migrationNotes: [] },
  zen: false,
  dialog: null,
  status: {},
  sessionsVersion: 0,

  loadPrefs() {
    const prefs = readPrefs();
    applyTheme(prefs.theme);
    set({ prefs, prefsLoaded: true });
    if (!tabListener) {
      tabListener = true;
      onTabMessage((m) => {
        if (m.type === 'sessions-changed' || (m.type === 'history-reset' && m.phase === 'done'))
          set((s) => ({ sessionsVersion: s.sessionsVersion + 1 }));
      });
      // Other tabs' preference changes. The storage event carries the new value
      // itself; re-reading localStorage on a broadcast can return a stale copy
      // in browsers that propagate storage between processes asynchronously.
      window.addEventListener('storage', (e) => {
        if (e.storageArea !== localStorage || (e.key !== null && e.key !== PREFS_KEY)) return;
        const p = e.key === null ? readPrefs() : parsePrefs(e.newValue);
        applyTheme(p.theme);
        set({ prefs: p });
      });
    }
  },

  setPrefs(patch) {
    const cur = get().prefs;
    const next = { ...cur, ...(typeof patch === 'function' ? patch(cur) : patch) };
    writePrefs(next);
    applyTheme(next.theme);
    set({ prefs: next });
  },

  initStorage() {
    storagePromise ??= (async () => {
      set((s) => ({ storage: { ...s.storage, status: 'opening' } }));
      const { backend, warning } = await getStorage();
      let migrationNotes: string[] = [];
      try {
        migrationNotes = await migrateLegacy(backend);
      } catch (err) {
        migrationNotes = [`Sudoku Space data could not be migrated: ${err instanceof Error ? err.message : 'unknown error'}. The original data was left untouched.`];
      }
      if (migrationNotes.length) get().loadPrefs();
      set({ storage: { status: 'ready', backend, warning, migrationNotes } });
      return backend;
    })();
    return storagePromise;
  },

  setZen(zen) {
    set({ zen });
  },

  openDialog(dialog) {
    set({ dialog });
  },

  setStatus(status) {
    set({ status });
  },

  bumpSessions() {
    set((s) => ({ sessionsVersion: s.sessionsVersion + 1 }));
    broadcast({ type: 'sessions-changed' });
  },

  dismissMigrationNotes() {
    set((s) => ({ storage: { ...s.storage, migrationNotes: [] } }));
  },
}));
