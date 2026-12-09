/**
 * Local persistence backends.
 *
 * IndexedDB (`sudoku-lab`, version 1) holds puzzles, sessions, events
 * (checkpoints are checkpoint events inside the stream), metric caches,
 * benchmark runs, model metadata and small metadata records. When IndexedDB
 * is unavailable or fails to open, an in-memory backend with the same API
 * keeps the app usable and the UI shows that data will not persist.
 *
 * Everything read back is validated before use; records that fail validation
 * are reported as unreadable instead of crashing or being silently dropped.
 */

import { openDB, type IDBPDatabase } from 'idb';
import type { SolveEvent } from '@/domain/sessions/events';
import type { SessionRecord } from '@/domain/sessions/session';
import { SessionRecordSchema, SolveEventSchema } from './schemas';

export const DB_NAME = 'sudoku-lab';
export const DB_VERSION = 1;

export interface StoredSession {
  record: SessionRecord;
  events: SolveEvent[];
}

export interface UnreadableRecord {
  id: string;
  reason: string;
}

export interface SessionList {
  sessions: SessionRecord[];
  unreadable: UnreadableRecord[];
}

export interface Backend {
  readonly kind: 'indexeddb' | 'memory';
  /** Upsert a session record and append/overwrite events in one transaction. */
  writeSession(record: SessionRecord, events: readonly SolveEvent[]): Promise<void>;
  readSession(id: string): Promise<StoredSession | { unreadable: string } | null>;
  listSessions(): Promise<SessionList>;
  deleteSession(id: string): Promise<void>;
  clearSessions(): Promise<void>;
  getMeta<T>(key: string): Promise<T | undefined>;
  putMeta<T>(key: string, value: T): Promise<void>;
  deleteMeta(key: string): Promise<void>;
  putRecord(store: 'benchmarks' | 'models' | 'metricCache', value: { id: string }): Promise<void>;
  listRecords<T>(store: 'benchmarks' | 'models' | 'metricCache'): Promise<T[]>;
  deleteRecords(store: 'benchmarks' | 'models' | 'metricCache', ids?: string[]): Promise<void>;
}

function validateSession(raw: unknown, events: unknown[]): StoredSession | { unreadable: string } {
  const r = SessionRecordSchema.safeParse(raw);
  if (!r.success) return { unreadable: `Session record failed validation: ${r.error.issues[0]?.message ?? 'invalid'}` };
  const parsed: SolveEvent[] = [];
  for (const e of events) {
    const p = SolveEventSchema.safeParse(e);
    if (!p.success) return { unreadable: `An event failed validation: ${p.error.issues[0]?.message ?? 'invalid'}` };
    parsed.push(p.data as SolveEvent);
  }
  parsed.sort((a, b) => a.seq - b.seq);
  return { record: r.data as SessionRecord, events: parsed };
}

// ---------------------------------------------------------------- IndexedDB

class IdbBackend implements Backend {
  readonly kind = 'indexeddb' as const;
  constructor(private db: IDBPDatabase) {}

  async writeSession(record: SessionRecord, events: readonly SolveEvent[]): Promise<void> {
    const tx = this.db.transaction(['sessions', 'events'], 'readwrite');
    const evStore = tx.objectStore('events');
    await Promise.all([...events.map((e) => evStore.put(e)), tx.objectStore('sessions').put(record), tx.done]);
  }

  async readSession(id: string) {
    const tx = this.db.transaction(['sessions', 'events'], 'readonly');
    const raw = await tx.objectStore('sessions').get(id);
    if (!raw) return null;
    const events = await tx.objectStore('events').index('by-session').getAll(id);
    await tx.done;
    return validateSession(raw, events);
  }

  async listSessions(): Promise<SessionList> {
    const all = await this.db.getAll('sessions');
    const sessions: SessionRecord[] = [];
    const unreadable: UnreadableRecord[] = [];
    for (const raw of all) {
      const r = SessionRecordSchema.safeParse(raw);
      if (r.success) sessions.push(r.data as SessionRecord);
      else unreadable.push({ id: String((raw as { id?: unknown })?.id ?? 'unknown'), reason: r.error.issues[0]?.message ?? 'invalid' });
    }
    return { sessions, unreadable };
  }

  async deleteSession(id: string): Promise<void> {
    const tx = this.db.transaction(['sessions', 'events'], 'readwrite');
    const evStore = tx.objectStore('events');
    const keys = await evStore.index('by-session').getAllKeys(id);
    await Promise.all([...keys.map((k) => evStore.delete(k)), tx.objectStore('sessions').delete(id), tx.done]);
  }

  async clearSessions(): Promise<void> {
    const tx = this.db.transaction(['sessions', 'events'], 'readwrite');
    await Promise.all([tx.objectStore('sessions').clear(), tx.objectStore('events').clear(), tx.done]);
  }

  async getMeta<T>(key: string): Promise<T | undefined> {
    const row = await this.db.get('meta', key);
    return row?.value as T | undefined;
  }

  async putMeta<T>(key: string, value: T): Promise<void> {
    await this.db.put('meta', { key, value });
  }

  async deleteMeta(key: string): Promise<void> {
    await this.db.delete('meta', key);
  }

  async putRecord(store: 'benchmarks' | 'models' | 'metricCache', value: { id: string }): Promise<void> {
    await this.db.put(store, value);
  }

  async listRecords<T>(store: 'benchmarks' | 'models' | 'metricCache'): Promise<T[]> {
    return (await this.db.getAll(store)) as T[];
  }

  async deleteRecords(store: 'benchmarks' | 'models' | 'metricCache', ids?: string[]): Promise<void> {
    const tx = this.db.transaction(store, 'readwrite');
    await Promise.all([...(ids ? ids.map((id) => tx.store.delete(id)) : [tx.store.clear()]), tx.done]);
  }
}

export async function openIdb(factory?: IDBFactory): Promise<IDBPDatabase> {
  if (factory) (globalThis as { indexedDB?: IDBFactory }).indexedDB = factory;
  const opened: IDBPDatabase = await openDB(DB_NAME, DB_VERSION, {
    // A newer version opened in another tab: close so its upgrade can proceed.
    // This tab's next write fails loudly and asks the user to reload.
    blocking() {
      opened.close();
    },
    upgrade(db, oldVersion) {
      // Additive migrations only: each block creates what its version introduced.
      if (oldVersion < 1) {
        db.createObjectStore('puzzles', { keyPath: 'id' });
        const sessions = db.createObjectStore('sessions', { keyPath: 'id' });
        sessions.createIndex('by-status', 'status');
        sessions.createIndex('by-updated', 'updatedAt');
        sessions.createIndex('by-puzzle', 'puzzle.id');
        const events = db.createObjectStore('events', { keyPath: ['sessionId', 'seq'] });
        events.createIndex('by-session', 'sessionId');
        db.createObjectStore('metricCache', { keyPath: 'id' });
        db.createObjectStore('benchmarks', { keyPath: 'id' });
        db.createObjectStore('models', { keyPath: 'id' });
        db.createObjectStore('meta', { keyPath: 'key' });
      }
    },
  });
  return opened;
}

// ---------------------------------------------------------------- memory

class MemoryBackend implements Backend {
  readonly kind = 'memory' as const;
  private sessions = new Map<string, SessionRecord>();
  private events = new Map<string, Map<number, SolveEvent>>();
  private meta = new Map<string, unknown>();
  private records = { benchmarks: new Map<string, unknown>(), models: new Map<string, unknown>(), metricCache: new Map<string, unknown>() };

  async writeSession(record: SessionRecord, events: readonly SolveEvent[]) {
    const m = this.events.get(record.id) ?? new Map<number, SolveEvent>();
    for (const e of events) m.set(e.seq, structuredClone(e));
    this.events.set(record.id, m);
    this.sessions.set(record.id, structuredClone(record));
  }
  async readSession(id: string) {
    const r = this.sessions.get(id);
    if (!r) return null;
    return validateSession(structuredClone(r), [...(this.events.get(id)?.values() ?? [])].map((e) => structuredClone(e)));
  }
  async listSessions() {
    return { sessions: [...this.sessions.values()].map((r) => structuredClone(r)), unreadable: [] };
  }
  async deleteSession(id: string) {
    this.sessions.delete(id);
    this.events.delete(id);
  }
  async clearSessions() {
    this.sessions.clear();
    this.events.clear();
  }
  async getMeta<T>(key: string) {
    return structuredClone(this.meta.get(key)) as T | undefined;
  }
  async putMeta<T>(key: string, value: T) {
    this.meta.set(key, structuredClone(value));
  }
  async deleteMeta(key: string) {
    this.meta.delete(key);
  }
  async putRecord(store: keyof MemoryBackend['records'], value: { id: string }) {
    this.records[store].set(value.id, structuredClone(value));
  }
  async listRecords<T>(store: keyof MemoryBackend['records']) {
    return [...this.records[store].values()].map((v) => structuredClone(v)) as T[];
  }
  async deleteRecords(store: keyof MemoryBackend['records'], ids?: string[]) {
    if (!ids) this.records[store].clear();
    else for (const id of ids) this.records[store].delete(id);
  }
}

export function createMemoryBackend(): Backend {
  return new MemoryBackend();
}

export interface OpenResult {
  backend: Backend;
  /** Why persistence fell back to memory, if it did. */
  warning?: string;
}

/** Open IndexedDB, falling back to memory with an explanatory warning. */
export async function openBackend(factory?: IDBFactory): Promise<OpenResult> {
  const hasIdb = factory ?? (typeof indexedDB !== 'undefined' ? indexedDB : undefined);
  if (!hasIdb) {
    return { backend: createMemoryBackend(), warning: 'IndexedDB is unavailable in this browser; progress will not be saved after closing the page.' };
  }
  try {
    const db = await openIdb(factory);
    return { backend: new IdbBackend(db) };
  } catch (err) {
    return {
      backend: createMemoryBackend(),
      warning: `Local storage could not be opened (${err instanceof Error ? err.message : 'unknown error'}); progress will not be saved after closing the page.`,
    };
  }
}
