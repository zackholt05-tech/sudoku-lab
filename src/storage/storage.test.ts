import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { decodeBoard } from '@/domain/sudoku/core';
import { puzzleIdOf } from '@/domain/sudoku/puzzle';
import { cmdPlace, initialState, applyEvent } from '@/domain/sessions/reducer';
import { stampEvent } from '@/domain/sessions/stamp';
import { EVENT_SCHEMA_VERSION, type SolveEvent } from '@/domain/sessions/events';
import { SESSION_SCHEMA_VERSION, type SessionRecord } from '@/domain/sessions/session';
import { createMemoryBackend, openBackend, type Backend } from './db';
import { LEGACY_MIGRATION_KEY, LEGACY_SUMMARY_KEY, readLegacy } from './legacy';
import { SessionWriter, exportSessions, importSessions, migrateLegacy } from './repository';
import { DEFAULT_PREFS, PREFS_KEY, readPrefs } from './prefs';

const P = '530070000600195000098000060800060003400803001700020006060000280000419005000080079';
const SOL = '534678912672195348198342567859761423426853791713924856961537284287419635345286179';
const settings = { errorMode: 'conflicts', autoCandidates: false, noteCleanup: true, autoPause: true } as const;

class MemStorage implements Storage {
  private m = new Map<string, string>();
  get length() {
    return this.m.size;
  }
  clear() {
    this.m.clear();
  }
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v));
  }
}

function makeSession(id = 's-00112233445566aa'): { record: SessionRecord; events: SolveEvent[] } {
  const givens = decodeBoard(P);
  const puzzleId = puzzleIdOf(P);
  let state = initialState({ sessionId: id, puzzleId, givens, solution: decodeBoard(SOL) });
  const events: SolveEvent[] = [];
  const push = (d: Parameters<typeof stampEvent>[1]) => {
    const e = stampEvent(state, d, events.length * 1000);
    state = applyEvent(state, e);
    events.push(e);
  };
  push({ kind: 'session_started', puzzleId, settings: { ...settings } });
  push(cmdPlace(state, 2, 4)!);
  const record: SessionRecord = {
    schemaVersion: SESSION_SCHEMA_VERSION,
    id,
    puzzle: { id: puzzleId, givens: P, solution: SOL, clueCount: 30, origin: 'fixture' },
    createdAt: '2026-12-08T10:00:00.000Z',
    updatedAt: '2026-12-08T10:01:00.000Z',
    status: 'active',
    elapsedActiveMs: 1000,
    lastSeq: state.lastSeq,
    settingsAtStart: { ...settings },
    assistance: state.assistance,
    attempt: 1,
    filled: 1,
    versions: { engine: 'deduce-1', rating: 'rating-1', events: EVENT_SCHEMA_VERSION },
  };
  return { record, events };
}

const backends: [string, () => Promise<Backend>][] = [
  ['indexeddb', async () => (await openBackend(new IDBFactory())).backend],
  ['memory', async () => createMemoryBackend()],
];

describe.each(backends)('%s backend', (_name, make) => {
  let b: Backend;
  beforeEach(async () => {
    b = await make();
  });

  it('opens the intended backend', () => {
    expect(b.kind).toBe(_name);
  });

  it('round-trips a session and its events', async () => {
    const { record, events } = makeSession();
    await b.writeSession(record, events);
    const r = await b.readSession(record.id);
    expect(r && 'record' in r && r.events.map((e) => e.seq)).toEqual([0, 1]);
    expect((await b.listSessions()).sessions).toHaveLength(1);
  });

  it('appends events across writes and deletes cleanly', async () => {
    const { record, events } = makeSession();
    await b.writeSession(record, events.slice(0, 1));
    await b.writeSession(record, events.slice(1));
    const r = await b.readSession(record.id);
    expect(r && 'record' in r && r.events).toHaveLength(2);
    await b.deleteSession(record.id);
    expect(await b.readSession(record.id)).toBeNull();
  });

  it('reports invalid stored records instead of crashing', async () => {
    const { record, events } = makeSession();
    await b.writeSession({ ...record, filled: 999 } as SessionRecord, events);
    const r = await b.readSession(record.id);
    expect(r && 'unreadable' in r).toBe(true);
  });

  it('exports and re-imports, skipping duplicates and rejecting tampered streams', async () => {
    const { record, events } = makeSession();
    await b.writeSession(record, events);
    const bundle = await exportSessions(b);
    const text = JSON.stringify(bundle);

    const fresh = createMemoryBackend();
    expect(await importSessions(fresh, text)).toMatchObject({ imported: 1, duplicates: 0 });
    expect(await importSessions(fresh, text)).toMatchObject({ imported: 0, duplicates: 1 });

    const tampered = structuredClone(bundle);
    tampered.sessions[0].record.id = 's-ffffffffffffffff';
    for (const e of tampered.sessions[0].events) e.sessionId = 's-ffffffffffffffff';
    const place = tampered.sessions[0].events[1];
    if (place.kind === 'place') place.changes[0].cell = 0; // a given
    const rep = await importSessions(fresh, JSON.stringify(tampered));
    expect(rep.rejected).toHaveLength(1);

    // Forged summary fields are replaced by values derived from the stream.
    const forged = structuredClone(bundle);
    forged.sessions[0].record.id = 's-eeeeeeeeeeeeeeee';
    for (const e of forged.sessions[0].events) e.sessionId = 's-eeeeeeeeeeeeeeee';
    forged.sessions[0].record.assistance.hintsApplied = 0;
    forged.sessions[0].record.assistance.reveals = 0;
    forged.sessions[0].record.status = 'completed';
    forged.sessions[0].record.filled = 51;
    forged.sessions[0].record.elapsedActiveMs = 5;
    await importSessions(fresh, JSON.stringify(forged));
    const got = await fresh.readSession('s-eeeeeeeeeeeeeeee');
    expect(got && 'record' in got && got.record).toMatchObject({ status: 'active', filled: 1, elapsedActiveMs: 1000 });

    // A forged solution (so a wrong board could "complete") is rejected.
    const wrongSol = structuredClone(bundle);
    wrongSol.sessions[0].record.id = 's-dddddddddddddddd';
    for (const e of wrongSol.sessions[0].events) e.sessionId = 's-dddddddddddddddd';
    wrongSol.sessions[0].record.puzzle.solution = '1' + SOL.slice(1);
    expect((await importSessions(fresh, JSON.stringify(wrongSol))).rejected[0].reason).toMatch(/solution/);

    // A puzzle ID that does not match the givens is rejected.
    const wrongId = structuredClone(bundle);
    wrongId.sessions[0].record.id = 's-cccccccccccccccc';
    for (const e of wrongId.sessions[0].events) e.sessionId = 's-cccccccccccccccc';
    wrongId.sessions[0].record.puzzle.id = 'sl1-0000000000000000';
    expect((await importSessions(fresh, JSON.stringify(wrongId))).rejected[0].reason).toMatch(/Puzzle ID/);

    await expect(importSessions(fresh, '{"format":"other"}')).rejects.toThrow(/not a Sudoku Lab export/);
    await expect(importSessions(fresh, 'nope')).rejects.toThrow(/not valid JSON/);
  });
});

describe('session writer', () => {
  it('keeps failed events queued and retries them in order', async () => {
    const inner = createMemoryBackend();
    let fail = true;
    const flaky: Backend = {
      ...inner,
      kind: 'memory',
      writeSession: async (r, e) => {
        if (fail) throw new Error('QuotaExceededError');
        return inner.writeSession(r, e);
      },
    } as Backend;
    const errors: unknown[] = [];
    const w = new SessionWriter(flaky, (e) => errors.push(e));
    const { record, events } = makeSession();
    await w.enqueue(record, events.slice(0, 1));
    expect(errors).toHaveLength(1);
    expect(w.unsavedCount).toBe(1);
    fail = false;
    await w.enqueue(record, events.slice(1));
    expect(w.unsavedCount).toBe(0);
    const r = await inner.readSession(record.id);
    expect(r && 'record' in r && r.events.map((e) => e.seq)).toEqual([0, 1]);
  });
});

describe('legacy Sudoku Space migration', () => {
  function legacyStorage() {
    const s = new MemStorage();
    const puzzle = [...P].map(Number);
    const solution = [...SOL].map(Number);
    const cells = puzzle.map((v) => ({ value: v, given: v !== 0, notes: 0, wrong: false }));
    cells[2] = { value: 4, given: false, notes: 0, wrong: false };
    cells[3] = { value: 0, given: false, notes: (1 << 6) | (1 << 8), wrong: false }; // notes 6 and 8
    s.setItem(
      'sudoku:save',
      JSON.stringify({
        difficulty: 'medium',
        filled: 31,
        isDaily: false,
        state: { puzzle, solution, cells, status: 'playing', autoNotes: false, autoErase: true, score: 120, combo: 2 },
      }),
    );
    s.setItem(
      'sudoku:stats',
      JSON.stringify({
        easy: { played: 4, won: 3, bestMs: 182000, currentStreak: 2, bestStreak: 3 },
        medium: { played: 1, won: 0, bestMs: null, currentStreak: 0, bestStreak: 0 },
      }),
    );
    s.setItem('sudoku:settings', JSON.stringify({ strikes: true, autoNotes: true, autoErase: false, highlight: false, showTimer: true, theme: 'matrix' }));
    s.setItem('sudoku:achievements', JSON.stringify(['first-win']));
    return s;
  }

  it('converts a save into a resumable session with remapped notes', () => {
    const out = readLegacy(legacyStorage(), '2026-12-08T00:00:00.000Z');
    expect(out.session).not.toBeNull();
    const started = out.session!.events[0];
    expect(started.kind === 'session_started' && started.importedState?.values[2]).toBe('4');
    expect(started.kind === 'session_started' && started.importedState?.notes[3]).toBe((1 << 5) | (1 << 7));
    expect(out.session!.record.legacy?.source).toBe('sudoku-space');
    expect(out.session!.record.elapsedActiveMs).toBe(0);
  });

  it('keeps totals as summary-only data without streaks', () => {
    const out = readLegacy(legacyStorage(), '2026-12-08T00:00:00.000Z');
    expect(out.summary?.byDifficulty.easy).toEqual({ played: 4, won: 3, bestMs: 182000 });
    expect(JSON.stringify(out.summary)).not.toMatch(/Streak/);
  });

  it('maps preferences and ignores themes and strikes', () => {
    const out = readLegacy(legacyStorage(), 'x');
    expect(out.prefs?.defaults.autoCandidates).toBe(true);
    expect(out.prefs?.defaults.noteCleanup).toBe(false);
    expect(out.prefs?.peerHighlight).toBe(false);
    expect(out.prefs?.theme).toBe(DEFAULT_PREFS.theme);
  });

  it('rejects corrupted saves and leaves original keys untouched', async () => {
    const s = legacyStorage();
    const bad = JSON.parse(s.getItem('sudoku:save')!);
    bad.state.solution[0] = 9;
    s.setItem('sudoku:save', JSON.stringify(bad));
    const out = readLegacy(s, 'x');
    expect(out.session).toBeNull();
    expect(out.notes.join(' ')).toMatch(/did not pass validation/);

    const { backend } = await openBackend(new IDBFactory());
    await migrateLegacy(backend, s);
    expect(s.getItem('sudoku:save')).not.toBeNull();
    expect(s.getItem('sudoku:stats')).not.toBeNull();
    expect(await backend.getMeta(LEGACY_SUMMARY_KEY)).toBeTruthy();
  });

  it('runs once per database', async () => {
    const s = legacyStorage();
    const { backend } = await openBackend(new IDBFactory());
    expect(backend.kind).toBe('indexeddb');
    const first = await migrateLegacy(backend, s);
    expect(first.length).toBeGreaterThan(0);
    expect(await backend.getMeta(LEGACY_MIGRATION_KEY)).toBeTruthy();
    expect((await backend.listSessions()).sessions).toHaveLength(1);
    expect(await migrateLegacy(backend, s)).toEqual([]);
    expect((await backend.listSessions()).sessions).toHaveLength(1);
    expect(readPrefs(s).defaults.autoCandidates).toBe(true);
    expect(s.getItem(PREFS_KEY)).not.toBeNull();
  });
});

describe('prefs', () => {
  it('falls back field by field on bad data', () => {
    const s = new MemStorage();
    s.setItem(PREFS_KEY, JSON.stringify({ theme: 'neon', showTimer: false, audio: { musicVolume: 7 } }));
    const p = readPrefs(s);
    expect(p.theme).toBe('dark');
    expect(p.showTimer).toBe(false);
    expect(p.audio.musicVolume).toBe(0.6);
    s.setItem(PREFS_KEY, '{oops');
    expect(readPrefs(s)).toEqual(DEFAULT_PREFS);
  });
});
