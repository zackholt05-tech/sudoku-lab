/**
 * Small user preferences in localStorage (theme, display toggles, defaults for
 * new sessions, audio). Everything else lives in IndexedDB. Values are
 * validated on read and fall back to defaults field by field.
 */

import { z } from 'zod';
import type { InterpretationSettings } from '@/domain/sessions/events';

export const PREFS_KEY = 'sudoku-lab:prefs';

const PrefsSchema = z.object({
  theme: z.enum(['dark', 'light', 'system']).catch('dark'),
  peerHighlight: z.boolean().catch(true),
  matchHighlight: z.boolean().catch(true),
  showTimer: z.boolean().catch(true),
  showRemaining: z.boolean().catch(true),
  zenShortcut: z.boolean().catch(true),
  zenHideTimer: z.boolean().catch(true),
  stallThresholdSec: z.number().min(3).max(600).catch(15),
  lastTarget: z.enum(['easy', 'medium', 'hard', 'expert']).catch('medium'),
  defaults: z
    .object({
      errorMode: z.enum(['none', 'conflicts', 'correctness']).catch('conflicts'),
      autoCandidates: z.boolean().catch(false),
      noteCleanup: z.boolean().catch(true),
      autoPause: z.boolean().catch(true),
    })
    .catch({ errorMode: 'conflicts', autoCandidates: false, noteCleanup: true, autoPause: true }),
  audio: z
    .object({
      musicEnabled: z.boolean().catch(false),
      musicVolume: z.number().min(0).max(1).catch(0.6),
      track: z.string().max(32).catch('graphite'),
      effectsEnabled: z.boolean().catch(false),
      effectsVolume: z.number().min(0).max(1).catch(0.5),
    })
    .catch({ musicEnabled: false, musicVolume: 0.6, track: 'graphite', effectsEnabled: false, effectsVolume: 0.5 }),
});

export type Prefs = z.infer<typeof PrefsSchema>;
export type ThemePref = Prefs['theme'];

export const DEFAULT_PREFS: Prefs = PrefsSchema.parse({});

/** Parse a stored prefs string; invalid fields fall back to their defaults. */
export function parsePrefs(raw: string | null | undefined): Prefs {
  try {
    return raw ? PrefsSchema.parse(JSON.parse(raw)) : DEFAULT_PREFS;
  } catch {
    return DEFAULT_PREFS;
  }
}

export function readPrefs(storage: Storage | undefined = globalThis.localStorage): Prefs {
  try {
    return parsePrefs(storage?.getItem(PREFS_KEY));
  } catch {
    return DEFAULT_PREFS;
  }
}

export function writePrefs(p: Prefs, storage: Storage | undefined = globalThis.localStorage): boolean {
  try {
    storage?.setItem(PREFS_KEY, JSON.stringify(p));
    return true;
  } catch {
    return false;
  }
}

export const defaultSettings = (p: Prefs): InterpretationSettings => ({ ...p.defaults });
