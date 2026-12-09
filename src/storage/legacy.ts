/**
 * One-time, non-destructive migration from Sudoku Space localStorage.
 *
 * - `sudoku:save` (an in-progress game snapshot) becomes a resumable session
 *   whose first event carries the imported board. No earlier history existed,
 *   so replay starts at the migration point and elapsed time starts at zero.
 * - `sudoku:stats` becomes a legacy summary (counts and best times per old
 *   difficulty label). It is displayed as summary-only data, never converted
 *   into synthetic sessions.
 * - `sudoku:settings` / `sudoku:audio` seed the new preferences.
 *
 * Original keys are left untouched so nothing is lost if migration is wrong.
 */

import { z } from 'zod';
import { CELLS, encodeBoard, isValidSolution } from '@/domain/sudoku/core';
import { assessPuzzle, puzzleIdOf } from '@/domain/sudoku/puzzle';
import { ratePuzzle, RATING_VERSION } from '@/domain/deductions/rating';
import { ENGINE_VERSION } from '@/domain/deductions/engine';
import { EVENT_SCHEMA_VERSION, type InterpretationSettings, type SolveEvent } from '@/domain/sessions/events';
import { SESSION_SCHEMA_VERSION, newSessionId, type SessionRecord } from '@/domain/sessions/session';
import { initialState, applyEvent } from '@/domain/sessions/reducer';
import { DEFAULT_PREFS, type Prefs } from './prefs';

export const LEGACY_MIGRATION_KEY = 'legacy-migration-v1';
export const LEGACY_SUMMARY_KEY = 'legacy-summary';

const grid = z.array(z.int().min(0).max(9)).length(CELLS);

const LegacySave = z.object({
  difficulty: z.string().max(16),
  state: z.object({
    puzzle: grid,
    solution: grid,
    cells: z
      .array(z.object({ value: z.int().min(0).max(9), given: z.boolean(), notes: z.int().min(0).max(0x3ff) }))
      .length(CELLS),
    autoNotes: z.boolean().optional(),
    autoErase: z.boolean().optional(),
    status: z.string().optional(),
  }),
});

const LegacyDiff = z.object({
  played: z.int().min(0),
  won: z.int().min(0),
  bestMs: z.number().min(0).nullable(),
});
const LegacyStats = z.record(z.string().max(16), LegacyDiff);

const LegacySettings = z
  .object({
    autoNotes: z.boolean(),
    autoErase: z.boolean(),
    highlight: z.boolean(),
    showTimer: z.boolean(),
  })
  .partial();

const LegacyAudio = z.object({ musicVolume: z.number().min(0).max(1) }).partial();

export interface LegacySummary {
  source: 'sudoku-space';
  migratedAt: string;
  /** Per old difficulty label (easy/medium/hard/extreme), rated by the old generator. */
  byDifficulty: Record<string, { played: number; won: number; bestMs: number | null }>;
  note: string;
}

export interface MigrationOutput {
  session: { record: SessionRecord; events: SolveEvent[] } | null;
  summary: LegacySummary | null;
  prefs: Prefs | null;
  notes: string[];
}

function readJson(storage: Storage, key: string): unknown {
  try {
    const raw = storage.getItem(`sudoku:${key}`);
    return raw ? JSON.parse(raw) : undefined;
  } catch {
    return undefined;
  }
}

/** Pure conversion of whatever legacy keys exist. Nothing is written here. */
export function readLegacy(storage: Storage, nowIso: string, basePrefs: Prefs = DEFAULT_PREFS): MigrationOutput {
  const notes: string[] = [];
  const out: MigrationOutput = { session: null, summary: null, prefs: null, notes };

  const settingsRaw = LegacySettings.safeParse(readJson(storage, 'settings'));
  const audioRaw = LegacyAudio.safeParse(readJson(storage, 'audio'));
  if (settingsRaw.success && readJson(storage, 'settings') !== undefined) {
    const s = settingsRaw.data;
    out.prefs = {
      ...basePrefs,
      peerHighlight: s.highlight ?? basePrefs.peerHighlight,
      matchHighlight: s.highlight ?? basePrefs.matchHighlight,
      showTimer: s.showTimer ?? basePrefs.showTimer,
      defaults: {
        ...basePrefs.defaults,
        autoCandidates: s.autoNotes ?? basePrefs.defaults.autoCandidates,
        noteCleanup: s.autoErase ?? basePrefs.defaults.noteCleanup,
      },
      audio: { ...basePrefs.audio, musicVolume: audioRaw.success ? (audioRaw.data.musicVolume ?? basePrefs.audio.musicVolume) : basePrefs.audio.musicVolume },
    };
    notes.push('Imported display and note preferences from Sudoku Space.');
  }

  const statsRaw = readJson(storage, 'stats');
  if (statsRaw !== undefined) {
    const st = LegacyStats.safeParse(statsRaw);
    if (st.success && Object.values(st.data).some((d) => d.played > 0)) {
      out.summary = {
        source: 'sudoku-space',
        migratedAt: nowIso,
        byDifficulty: st.data,
        note: 'Totals and best times recorded by Sudoku Space. Individual games were not stored, so they cannot be replayed or filtered, and its difficulty labels used an earlier rating.',
      };
      notes.push('Imported Sudoku Space totals as a summary-only record.');
    } else if (!st.success) {
      notes.push('Sudoku Space statistics were unreadable and were left untouched.');
    }
  }

  const saveRaw = readJson(storage, 'save');
  if (saveRaw !== undefined) {
    const sv = LegacySave.safeParse(saveRaw);
    if (!sv.success) {
      notes.push('The saved Sudoku Space game was unreadable and was left untouched.');
    } else if (sv.data.state.status && sv.data.state.status !== 'playing') {
      notes.push('The saved Sudoku Space game had already ended and was not resumed.');
    } else {
      const givens = sv.data.state.puzzle;
      const a = assessPuzzle(givens);
      const solution = sv.data.state.solution;
      const cellsOk = sv.data.state.cells.every((c, i) => (givens[i] !== 0 ? c.value === givens[i] && c.given : !c.given));
      if (a.uniqueness !== 'unique' || !isValidSolution(solution, givens) || a.solution?.join('') !== solution.join('') || !cellsOk) {
        notes.push('The saved Sudoku Space game did not pass validation and was not resumed.');
      } else {
        out.session = buildLegacySession(givens, solution, sv.data, nowIso, basePrefs);
        notes.push('Resumed the in-progress Sudoku Space game. Its moves before migration were not recorded.');
      }
    }
  }
  return out;
}

function buildLegacySession(
  givens: number[],
  solution: number[],
  save: z.infer<typeof LegacySave>,
  nowIso: string,
  prefs: Prefs,
): { record: SessionRecord; events: SolveEvent[] } {
  const id = newSessionId();
  const values = save.state.cells.map((c) => c.value);
  // Old notes used bits 1..9; the new layout uses bits 0..8.
  const notes = save.state.cells.map((c) => (c.value === 0 ? (c.notes >> 1) & 0x1ff : 0));
  const settings: InterpretationSettings = {
    ...prefs.defaults,
    autoCandidates: save.state.autoNotes ?? prefs.defaults.autoCandidates,
    noteCleanup: save.state.autoErase ?? prefs.defaults.noteCleanup,
  };
  const puzzleId = puzzleIdOf(givens);
  const started: SolveEvent = {
    schemaVersion: EVENT_SCHEMA_VERSION,
    sessionId: id,
    seq: 0,
    elapsedActiveMs: 0,
    kind: 'session_started',
    puzzleId,
    settings,
    importedState: { values: encodeBoard(values), notes },
  };
  // Validate through the reducer before accepting.
  const state = applyEvent(initialState({ sessionId: id, puzzleId, givens, solution }), started);
  const rating = ratePuzzle(givens);
  const record: SessionRecord = {
    schemaVersion: SESSION_SCHEMA_VERSION,
    id,
    puzzle: {
      id: puzzleId,
      givens: encodeBoard(givens),
      solution: encodeBoard(solution),
      clueCount: givens.filter(Boolean).length,
      origin: 'legacy',
      rating,
    },
    createdAt: nowIso,
    updatedAt: nowIso,
    status: 'active',
    elapsedActiveMs: 0,
    lastSeq: 0,
    settingsAtStart: settings,
    assistance: state.assistance,
    attempt: 1,
    filled: state.values.filter((v, i) => v !== 0 && givens[i] === 0).length,
    versions: { engine: ENGINE_VERSION, rating: RATING_VERSION, events: EVENT_SCHEMA_VERSION },
    legacy: {
      source: 'sudoku-space',
      note: `Continued from a Sudoku Space save (old label: ${save.difficulty}). Moves and time before migration were not recorded.`,
    },
  };
  return { record, events: [started] };
}
