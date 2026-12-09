import { describe, expect, it } from 'vitest';
import { decodeBoard } from '@/domain/sudoku/core';
import { assessPuzzle, makePuzzleRecord } from '@/domain/sudoku/puzzle';
import { cmdErase, cmdPlace, cmdToggleNote, cmdUndo } from '@/domain/sessions/reducer';
import { createMemoryBackend } from '@/storage/db';
import { CHECKPOINT_EVERY, SessionController, nextAttempt } from './session-controller';

const P = '530070000600195000098000060800060003400803001700020006060000280000419005000080079';
const SOL = '534678912672195348198342567859761423426853791713924856961537284287419635345286179';
const EMPTY = [...P].map((c, i) => (c === '0' ? i : -1)).filter((i) => i >= 0);
const settings = { errorMode: 'conflicts', autoCandidates: false, noteCleanup: true, autoPause: true } as const;
const puzzle = makePuzzleRecord(assessPuzzle(decodeBoard(P)), 'fixture');

function harness() {
  const backend = createMemoryBackend();
  let t = 0;
  const deps = { backend, now: () => t, wallNow: () => new Date('2026-12-08T12:00:00Z'), heartbeatMs: 0 };
  return { backend, deps, advance: (ms: number) => (t += ms) };
}

describe('session controller', () => {
  it('plays, persists, and reloads to an identical state', async () => {
    const h = harness();
    const c = await SessionController.start(puzzle, settings, h.deps);
    h.advance(5000);
    c.dispatch(cmdToggleNote(c.state, EMPTY[1], 4));
    h.advance(1000);
    c.dispatch(cmdPlace(c.state, EMPTY[0], 4));
    c.dispatch(cmdPlace(c.state, EMPTY[2], 9));
    c.dispatch(cmdUndo(c.state));
    await c.flush();

    const r = await SessionController.open(h.backend, c.sessionId, { now: () => 0, heartbeatMs: 0 });
    if (!r.ok) throw new Error(r.reason);
    const { actions: a1, ...s1 } = r.controller.state;
    const { actions: a2, ...s2 } = c.state;
    expect(s1).toEqual(s2);
    expect([...a1.keys()]).toEqual([...a2.keys()]);
    expect(r.controller.elapsed()).toBe(6000);
    await r.controller.dispose();
    await c.dispose();
  });

  it('counts only visible, unpaused time and persists it by heartbeat', async () => {
    const h = harness();
    const c = await SessionController.start(puzzle, settings, h.deps);
    h.advance(3000);
    c.setVisible(false);
    h.advance(60_000);
    expect(c.elapsed()).toBe(3000);
    expect(c.state.paused).toBe('visibility');
    c.setVisible(true);
    // autoPause keeps the board paused until the player resumes.
    expect(c.state.paused).toBe('visibility');
    h.advance(10_000);
    expect(c.elapsed()).toBe(3000);
    c.resume();
    h.advance(2000);
    await c.heartbeat();
    const stored = await h.backend.readSession(c.sessionId);
    expect(stored && 'record' in stored && stored.record.elapsedActiveMs).toBe(5000);
    await c.dispose();
  });

  it('auto-resumes after hiding when auto-pause is off', async () => {
    const h = harness();
    const c = await SessionController.start(puzzle, { ...settings, autoPause: false }, h.deps);
    c.setVisible(false);
    c.setVisible(true);
    expect(c.state.paused).toBe(false);
    await c.dispose();
  });

  it('completes automatically and records the final time', async () => {
    const h = harness();
    const c = await SessionController.start(puzzle, settings, h.deps);
    for (const i of EMPTY) {
      h.advance(100);
      c.dispatch(cmdPlace(c.state, i, Number(SOL[i])));
    }
    expect(c.state.status).toBe('completed');
    h.advance(99_999);
    expect(c.elapsed()).toBe(EMPTY.length * 100);
    await c.flush();
    const stored = await h.backend.readSession(c.sessionId);
    if (!stored || !('record' in stored)) throw new Error('missing');
    expect(stored.record.status).toBe('completed');
    expect(stored.record.elapsedActiveMs).toBe(EMPTY.length * 100);
    expect(stored.events.filter((e) => e.kind === 'checkpoint').length).toBeGreaterThanOrEqual(Math.floor(EMPTY.length / CHECKPOINT_EVERY));
    expect(stored.events.at(-2)?.kind).toBe('session_completed');
    await c.dispose();
  });

  it('ignores commands in read-only mode and does not run the clock', async () => {
    const h = harness();
    const c = await SessionController.start(puzzle, settings, h.deps);
    c.setReadOnly(true);
    h.advance(5000);
    expect(c.dispatch(cmdPlace(c.state, EMPTY[0], 4))).toBeNull();
    expect(c.elapsed()).toBe(0);
    c.setReadOnly(false);
    expect(c.dispatch(cmdPlace(c.state, EMPTY[0], 4))).not.toBeNull();
    await c.dispose();
  });

  it('notifies subscribers with a new snapshot per change', async () => {
    const h = harness();
    const c = await SessionController.start(puzzle, settings, h.deps);
    const seen: unknown[] = [];
    c.subscribe(() => seen.push(c.getSnapshot()));
    c.dispatch(cmdPlace(c.state, EMPTY[0], 4));
    c.dispatch(cmdErase(c.state, EMPTY[0]));
    expect(seen.length).toBeGreaterThanOrEqual(2);
    expect(seen[0]).not.toBe(seen[1]);
    await c.dispose();
  });

  it('reports a tampered history as unreadable instead of crashing', async () => {
    const h = harness();
    const c = await SessionController.start(puzzle, settings, h.deps);
    c.dispatch(cmdPlace(c.state, EMPTY[0], 4));
    await c.dispose();
    const stored = await h.backend.readSession(c.sessionId);
    if (!stored || !('record' in stored)) throw new Error('missing');
    const evs = structuredClone(stored.events);
    const place = evs[1];
    if (place.kind === 'place') place.changes[0].valueBefore = 7;
    await h.backend.deleteSession(c.sessionId);
    await h.backend.writeSession(stored.record, evs);
    const r = await SessionController.open(h.backend, c.sessionId, { heartbeatMs: 0 });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toMatch(/could not be replayed/);
  });

  it('numbers attempts per puzzle', async () => {
    const h = harness();
    expect(await nextAttempt(h.backend, puzzle.id)).toBe(1);
    const c = await SessionController.start(puzzle, settings, h.deps);
    await c.dispose();
    expect(await nextAttempt(h.backend, puzzle.id)).toBe(2);
  });
});
