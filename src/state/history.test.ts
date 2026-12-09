import { describe, expect, it, vi } from 'vitest';
import { decodeBoard } from '@/domain/sudoku/core';
import { applyEvent, cmdPlace, initialState } from '@/domain/sessions/reducer';
import { stampEvent } from '@/domain/sessions/stamp';
import type { SolveEvent } from '@/domain/sessions/events';
import { SESSION_SCHEMA_VERSION, type SessionRecord } from '@/domain/sessions/session';
import { createMemoryBackend } from '@/storage/db';
import { loadHistory } from './history';

const P = '530070000600195000098000060800060003400803001700020006060000280000419005000080079';
const SOL = '534678912672195348198342567859761423426853791713924856961537284287419635345286179';

function session(id: string, wrong: boolean): { record: SessionRecord; events: SolveEvent[] } {
  let s = initialState({ sessionId: id, puzzleId: 'p', givens: decodeBoard(P), solution: decodeBoard(SOL) });
  const events: SolveEvent[] = [];
  const push = (d: Parameters<typeof stampEvent>[1] | null, t: number) => {
    const e = stampEvent(s, d!, t);
    s = applyEvent(s, e);
    events.push(e);
  };
  push({ kind: 'session_started', puzzleId: 'p', settings: { errorMode: 'none', autoCandidates: false, noteCleanup: true, autoPause: true } }, 0);
  push(cmdPlace(s, 2, wrong ? 1 : 4), 3000);
  const record: SessionRecord = {
    schemaVersion: SESSION_SCHEMA_VERSION,
    id,
    puzzle: { id: 'p', givens: P, solution: SOL, clueCount: 30, origin: 'generated' },
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: `2026-12-0${id.endsWith('1') ? 1 : 2}T10:00:00.000Z`,
    status: 'active',
    elapsedActiveMs: 3000,
    lastSeq: s.lastSeq,
    settingsAtStart: { errorMode: 'none', autoCandidates: false, noteCleanup: true, autoPause: true },
    assistance: s.assistance,
    attempt: 1,
    filled: 31,
    versions: { engine: 'deduce-1', rating: 'rating-1', events: 1 },
  };
  return { record, events };
}

describe('loadHistory', () => {
  it('computes metrics once, then serves them from the cache', async () => {
    const backend = createMemoryBackend();
    for (const [id, wrong] of [['s-0000000000000001', true], ['s-0000000000000002', false]] as const) {
      const x = session(id, wrong);
      await backend.writeSession(x.record, x.events);
    }
    const read = vi.spyOn(backend, 'readSession');
    const first = await loadHistory(backend, 15_000);
    expect(first.entries.map((e) => [e.record.id, e.metrics?.mistakes])).toEqual([
      ['s-0000000000000002', 0],
      ['s-0000000000000001', 1],
    ]);
    expect(read).toHaveBeenCalledTimes(2);
    read.mockClear();
    await loadHistory(backend, 15_000);
    expect(read).not.toHaveBeenCalled();
    // A different stall threshold invalidates the cache.
    await loadHistory(backend, 20_000);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('reports sessions whose history cannot be replayed instead of guessing', async () => {
    const backend = createMemoryBackend();
    const x = session('s-0000000000000001', false);
    await backend.writeSession(x.record, x.events.slice(1)); // first event missing
    const h = await loadHistory(backend, 15_000);
    expect(h.entries[0].metrics).toBeNull();
    expect(h.unreadable[0].reason).toMatch(/could not be replayed/);
  });
});
