/**
 * App-level storage service: opens the backend once, runs the legacy
 * migration, serializes session writes, and implements export/import.
 */

import { replayEvents, ReplayError } from '@/domain/sessions/reducer';
import { CELLS, decodeBoard, encodeBoard } from '@/domain/sudoku/core';
import { assessPuzzle, puzzleIdOf } from '@/domain/sudoku/puzzle';
import { ratePuzzle } from '@/domain/deductions/rating';
import type { SolveEvent } from '@/domain/sessions/events';
import type { SessionRecord } from '@/domain/sessions/session';
import { type Backend, type OpenResult, openBackend } from './db';
import { LEGACY_MIGRATION_KEY, LEGACY_SUMMARY_KEY, type LegacySummary, readLegacy } from './legacy';
import { EXPORT_FORMAT, ExportBundleSchema, type ExportBundle } from './schemas';
import { readPrefs, writePrefs } from './prefs';

let opening: Promise<OpenResult> | null = null;

/** The shared backend (opened lazily, once per page). */
export function getStorage(): Promise<OpenResult> {
  opening ??= openBackend();
  return opening;
}

/** Test hook: use a specific backend. */
export function setStorageForTests(result: OpenResult | null): void {
  opening = result ? Promise.resolve(result) : null;
}

/**
 * Run the Sudoku Space migration once. Returns user-facing notes describing
 * what was imported (empty when there was nothing to do).
 */
export async function migrateLegacy(backend: Backend, storage: Storage | undefined = globalThis.localStorage): Promise<string[]> {
  if (!storage) return [];
  // Two tabs opened together must not both migrate: serialize on a lock and
  // re-check the marker inside it.
  if (typeof navigator !== 'undefined' && navigator.locks) {
    return navigator.locks.request('sudoku-lab:migration', () => runMigration(backend, storage));
  }
  return runMigration(backend, storage);
}

async function runMigration(backend: Backend, storage: Storage): Promise<string[]> {
  if (await backend.getMeta(LEGACY_MIGRATION_KEY)) return [];
  const out = readLegacy(storage, new Date().toISOString(), readPrefs(storage));
  if (out.session) await backend.writeSession(out.session.record, out.session.events);
  if (out.summary) await backend.putMeta(LEGACY_SUMMARY_KEY, out.summary);
  if (out.prefs && !storage.getItem('sudoku-lab:prefs')) writePrefs(out.prefs, storage);
  // Only an IndexedDB backend makes the migration durable; memory mode retries next load.
  if (backend.kind === 'indexeddb') {
    await backend.putMeta(LEGACY_MIGRATION_KEY, { at: new Date().toISOString(), notes: out.notes });
  }
  return out.notes;
}

export async function getLegacySummary(backend: Backend): Promise<LegacySummary | undefined> {
  return backend.getMeta<LegacySummary>(LEGACY_SUMMARY_KEY);
}

/**
 * Serializes writes for one session so events land in order even if the UI
 * produces them faster than IndexedDB commits. Failures are surfaced through
 * `onError`; unsaved events stay queued for the next attempt.
 */
export class SessionWriter {
  private chain: Promise<void> = Promise.resolve();
  private pending: SolveEvent[] = [];
  private latest: SessionRecord | null = null;

  constructor(
    private backend: Backend,
    private onError: (err: unknown) => void,
  ) {}

  enqueue(record: SessionRecord, events: readonly SolveEvent[]): Promise<void> {
    this.latest = record;
    this.pending.push(...events);
    this.chain = this.chain.then(() => this.drain());
    return this.chain;
  }

  private async drain(): Promise<void> {
    if (!this.latest) return;
    const batch = this.pending.splice(0);
    const record = this.latest;
    try {
      await this.backend.writeSession(record, batch);
    } catch (err) {
      this.pending.unshift(...batch);
      this.onError(err);
    }
  }

  /** Resolves when every queued write has been attempted. */
  flush(): Promise<void> {
    return this.chain;
  }

  get unsavedCount(): number {
    return this.pending.length;
  }
}

// ---------------------------------------------------------------- export / import

export async function exportSessions(backend: Backend, ids?: string[]): Promise<ExportBundle> {
  const { sessions } = await backend.listSessions();
  const chosen = ids ? sessions.filter((s) => ids.includes(s.id)) : sessions;
  const out: ExportBundle['sessions'] = [];
  for (const s of chosen) {
    const r = await backend.readSession(s.id);
    if (r && 'record' in r) out.push({ record: r.record, events: r.events });
  }
  return { format: EXPORT_FORMAT, version: 1, exportedAt: new Date().toISOString(), sessions: out };
}

export interface ImportReport {
  imported: number;
  duplicates: number;
  rejected: { id: string; reason: string }[];
}

export const MAX_IMPORT_BYTES = 25 * 1024 * 1024;

/**
 * Rebuild a session record from what can be verified: the puzzle's identity
 * and unique solution are recomputed, and every summary field (status,
 * assistance, time, progress, settings, rating) is derived by replaying the
 * events. Values from the file are only kept for descriptive metadata.
 */
export function verifySession(record: SessionRecord, rawEvents: readonly SolveEvent[]): { record: SessionRecord; events: SolveEvent[] } {
  const events = rawEvents.slice().sort((a, b) => a.seq - b.seq);
  if (events.some((e) => e.sessionId !== record.id)) throw new ReplayError('Events reference another session.');
  const givens = decodeBoard(record.puzzle.givens);
  if (puzzleIdOf(givens) !== record.puzzle.id) throw new ReplayError('Puzzle ID does not match its givens.');
  const assessed = assessPuzzle(givens);
  if (assessed.uniqueness !== 'unique' || !assessed.solution) throw new ReplayError('Puzzle does not have a verified unique solution.');
  const solution = encodeBoard(assessed.solution);
  if (record.puzzle.solution !== null && record.puzzle.solution !== solution) throw new ReplayError('Stored solution is not the puzzle\'s solution.');
  const first = events[0];
  if (!first || first.kind !== 'session_started') throw new ReplayError('Stream does not begin with session_started.');
  if (first.puzzleId !== record.puzzle.id) throw new ReplayError('Stream was started on a different puzzle.');

  const final = replayEvents({ sessionId: record.id, puzzleId: record.puzzle.id, givens, solution: assessed.solution }, events);
  let filled = 0;
  for (let i = 0; i < CELLS; i++) if (givens[i] === 0 && final.values[i] !== 0) filled++;
  const verified: SessionRecord = {
    ...record,
    puzzle: { ...record.puzzle, solution, clueCount: assessed.clueCount, rating: ratePuzzle(givens) },
    status: final.status,
    lastSeq: final.lastSeq,
    assistance: final.assistance,
    settingsAtStart: { ...first.settings },
    filled,
    // Terminal sessions take their duration from the stream; active ones may
    // carry a later heartbeat, which never feeds completion metrics.
    elapsedActiveMs: final.status === 'active' ? Math.max(final.elapsedActiveMs, record.elapsedActiveMs) : final.elapsedActiveMs,
  };
  return { record: verified, events };
}

/** Validate and import an export bundle. Existing session IDs are skipped, never overwritten. */
export async function importSessions(backend: Backend, text: string): Promise<ImportReport> {
  if (text.length > MAX_IMPORT_BYTES) throw new Error('The file is larger than the 25 MB import limit.');
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('The file is not valid JSON.');
  }
  const parsed = ExportBundleSchema.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(`The file is not a Sudoku Lab export (${issue?.path.join('.') || 'root'}: ${issue?.message}).`);
  }
  const existing = new Set((await backend.listSessions()).sessions.map((s) => s.id));
  const report: ImportReport = { imported: 0, duplicates: 0, rejected: [] };
  for (const { record, events } of parsed.data.sessions) {
    if (existing.has(record.id)) {
      report.duplicates++;
      continue;
    }
    try {
      const v = verifySession(record as SessionRecord, events as SolveEvent[]);
      await backend.writeSession(v.record, v.events);
      existing.add(record.id);
      report.imported++;
    } catch (err) {
      report.rejected.push({ id: record.id, reason: err instanceof Error ? err.message : 'invalid' });
    }
  }
  return report;
}
