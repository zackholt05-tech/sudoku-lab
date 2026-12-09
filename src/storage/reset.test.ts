import { describe, expect, it } from 'vitest';
import { cmdPlace } from '@/domain/sessions/reducer';
import { decodeBoard } from '@/domain/sudoku/core';
import { assessPuzzle, makePuzzleRecord } from '@/domain/sudoku/puzzle';
import { SessionController } from '@/state/session-controller';
import { createMemoryBackend } from './db';
import { LEGACY_MIGRATION_KEY, LEGACY_SUMMARY_KEY } from './legacy';
import { resetHistory } from './reset';
import { type TabMessage, onTabMessage } from './tabs';

const P = '530070000600195000098000060800060003400803001700020006060000280000419005000080079';
const FIRST_EMPTY = P.indexOf('0');
const settings = { errorMode: 'conflicts', autoCandidates: false, noteCleanup: true, autoPause: true } as const;
const puzzle = makePuzzleRecord(assessPuzzle(decodeBoard(P)), 'fixture');

function harness() {
  const backend = createMemoryBackend();
  const deps = { backend, now: () => 0, wallNow: () => new Date('2026-12-09T12:00:00Z'), heartbeatMs: 0 };
  return { backend, deps };
}

describe('resetHistory', () => {
  it('deletes sessions, events, caches and the legacy summary, and keeps the migration marker and models', async () => {
    const { backend, deps } = harness();
    const c = await SessionController.start(puzzle, settings, deps);
    c.dispatch(cmdPlace(c.state, FIRST_EMPTY, 3));
    await c.dispose();
    await backend.putRecord('metricCache', { id: 'm1' });
    await backend.putRecord('benchmarks', { id: 'b1' });
    await backend.putRecord('models', { id: 'model-1' });
    await backend.putMeta(LEGACY_SUMMARY_KEY, { played: 3 });
    await backend.putMeta(LEGACY_MIGRATION_KEY, { at: 'then' });

    const r = await resetHistory(backend);

    expect(r).toEqual({ ok: true, deleted: 1 });
    expect((await backend.listSessions()).sessions).toEqual([]);
    expect(await backend.readSession(c.sessionId)).toBeNull();
    expect(await backend.listRecords('metricCache')).toEqual([]);
    expect(await backend.listRecords('benchmarks')).toEqual([]);
    expect(await backend.listRecords('models')).toHaveLength(1);
    expect(await backend.getMeta(LEGACY_SUMMARY_KEY)).toBeUndefined();
    expect(await backend.getMeta(LEGACY_MIGRATION_KEY)).toEqual({ at: 'then' });
  });

  it('tells this tab to stop before clearing and to reload after', async () => {
    const { backend } = harness();
    const seen: string[] = [];
    const off = onTabMessage((m: TabMessage) => {
      if (m.type === 'history-reset') seen.push(m.phase);
    });
    await resetHistory(backend);
    off();
    expect(seen).toEqual(['stop', 'done']);
  });

  it('leaves nothing behind when the open game is discarded first', async () => {
    const { backend, deps } = harness();
    const c = await SessionController.start(puzzle, settings, deps);
    c.dispatch(cmdPlace(c.state, FIRST_EMPTY, 3));
    // What the Play screen does on `stop`: discard waits for the in-flight write.
    await c.discard();
    await resetHistory(backend);
    expect(c.dispatch(cmdPlace(c.state, FIRST_EMPTY, 4))).toBeNull();
    await c.heartbeat();
    await c.dispose();
    expect((await backend.listSessions()).sessions).toEqual([]);
  });
});
