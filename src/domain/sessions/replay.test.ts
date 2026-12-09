import { describe, expect, it } from 'vitest';
import type { SolveEvent } from '@/domain/sessions/events';
import { type GameState, applyEvent, cmdPlace, cmdRedo, cmdUndo, initialState, replayEvents } from '@/domain/sessions/reducer';
import { stampEvent } from '@/domain/sessions/stamp';
import { decodeBoard } from '@/domain/sudoku/core';
import { buildSession, standardHistory } from '../../../tests/fixtures/history';
import { buildReplay, derive, effectsOf, notableEvents } from './replay';

describe('replay', () => {
  const specs = standardHistory();

  it('matches a fresh reducer replay of every prefix, including undo/redo effects', () => {
    for (const spec of specs) {
      const { record, events } = buildSession(spec);
      const r = buildReplay(record, events);
      expect(r.frames).toHaveLength(events.length);
      const input = { sessionId: record.id, puzzleId: record.puzzle.id, givens: decodeBoard(record.puzzle.givens), solution: decodeBoard(record.puzzle.solution!) };
      let freshBefore = replayEvents(input, []);
      for (let i = 0; i < events.length; i++) {
        const fresh = replayEvents(input, events.slice(0, i + 1));
        const got = r.frames[i].state;
        expect(got.values, `${spec.id} #${i} values`).toEqual(fresh.values);
        expect(got.notes, `${spec.id} #${i} notes`).toEqual(fresh.notes);
        expect(got.status).toBe(fresh.status);
        expect(got.undoStack).toEqual(fresh.undoStack);
        expect(got.redoStack).toEqual(fresh.redoStack);
        expect(got.assistance).toEqual(fresh.assistance);
        expect(got.lastSeq).toBe(fresh.lastSeq);
        expect(got.elapsedActiveMs).toBe(fresh.elapsedActiveMs);
        // Effects shown for any frame (stepping back included) equal those of an isolated replay.
        const before = i > 0 ? r.frames[i - 1].state : r.initial;
        expect(effectsOf(r.frames[i], before), `${spec.id} #${i} effects`).toEqual(effectsOf({ ...r.frames[i], state: fresh }, freshBefore));
        freshBefore = fresh;
      }
    }
  });

  it('describes undo as the reverse of its target and flags mistakes as notable', () => {
    const spec = specs.find((s) => s.mistakes > 0 && s.notes)!;
    const { record, events } = buildSession(spec);
    const r = buildReplay(record, events);
    const undo = r.frames.find((f) => f.event.kind === 'undo');
    if (undo) {
      const fx = effectsOf(undo, r.frames[undo.index - 1].state);
      expect(fx[0].valueAfter).toBe(0);
      expect(undo.state.values[fx[0].cell]).toBe(0);
    }
    const notable = notableEvents(r, 15_000);
    const mistake = notable.find((n) => n.kind === 'mistake');
    expect(mistake).toBeDefined();
    expect(derive(r.frames[mistake!.index], 15_000).correctness).toBe('incorrect');
    expect(notable.at(-1)?.kind).toBe('end');
  });

  it('gaps between meaningful actions sum to the last action time', () => {
    const { record, events } = buildSession(specs[0]);
    const r = buildReplay(record, events);
    const gaps = r.frames.flatMap((f) => (f.gapMs === null ? [] : [f.gapMs]));
    const lastAction = [...r.frames].reverse().find((f) => f.gapMs !== null)!.event.elapsedActiveMs;
    expect(gaps.reduce((a, b) => a + b, 0)).toBe(lastAction);
  });
});

describe('session trace export', () => {
  it('re-imports with the added summary ignored and the session re-verified', async () => {
    const { createMemoryBackend } = await import('@/storage/db');
    const { importSessions } = await import('@/storage/repository');
    const { historyBundle } = await import('../../../tests/fixtures/history');
    const bundle = historyBundle(standardHistory().slice(0, 1));
    const withSummary = { ...bundle, summary: { metricsVersion: 'metrics-1', stallThresholdMs: 15_000, metrics: { tampered: true } } };
    const backend = createMemoryBackend();
    const r = await importSessions(backend, JSON.stringify(withSummary));
    expect(r.imported).toBe(1);
    expect(r.rejected).toHaveLength(0);
  });
});

describe('undo/redo branches', () => {
  const P = '530070000600195000098000060800060003400803001700020006060000280000419005000080079';
  const SOL = '534678912672195348198342567859761423426853791713924856961537284287419635345286179';
  const SETTINGS = { errorMode: 'none', autoCandidates: false, noteCleanup: true, autoPause: true } as const;

  it('shows the right effects for redo and for undo after a redo, even once a new move clears the redo stack', () => {
    const input = { sessionId: 's-1', puzzleId: 'p', givens: decodeBoard(P), solution: decodeBoard(SOL) };
    let s: GameState = initialState(input);
    const events: SolveEvent[] = [];
    let t = 0;
    const push = (d: Parameters<typeof stampEvent>[1] | null) => {
      const e = stampEvent(s, d!, (t += 2000));
      s = applyEvent(s, e);
      events.push(e);
    };
    push({ kind: 'session_started', puzzleId: 'p', settings: SETTINGS });
    push(cmdPlace(s, 2, 4)); // #1
    push(cmdUndo(s)); // #2 reverts #1
    push(cmdRedo(s)); // #3 re-applies #1
    push(cmdUndo(s)); // #4 reverts #1 again
    push(cmdPlace(s, 3, 6)); // #5 clears the redo stack
    const record = { id: 's-1', puzzle: { id: 'p', givens: P, solution: SOL, clueCount: 30, origin: 'generated' as const } };
    const r = buildReplay(record, events);
    const fx = (i: number) => effectsOf(r.frames[i], i ? r.frames[i - 1].state : r.initial);

    expect(fx(2)).toEqual([expect.objectContaining({ cell: 2, valueBefore: 4, valueAfter: 0 })]);
    expect(fx(3)).toEqual([expect.objectContaining({ cell: 2, valueBefore: 0, valueAfter: 4 })]);
    expect(fx(4)).toEqual([expect.objectContaining({ cell: 2, valueBefore: 4, valueAfter: 0 })]);
    expect(r.frames[5].state.redoStack).toHaveLength(0);
    for (let i = 0; i < events.length; i++) {
      const fresh = replayEvents(input, events.slice(0, i + 1));
      const freshBefore = replayEvents(input, events.slice(0, i));
      expect(fx(i)).toEqual(effectsOf({ ...r.frames[i], state: fresh }, freshBefore));
      expect(r.frames[i].state.values).toEqual(fresh.values);
    }
  });
});
