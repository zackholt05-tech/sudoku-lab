import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { decodeBoard, digitBit } from '../sudoku/core';
import type { EventDraft, SolveEvent } from './events';
import {
  type GameState,
  ReplayError,
  applyEvent,
  cmdApplyHint,
  cmdCheckpoint,
  cmdErase,
  cmdPlace,
  cmdRedo,
  cmdReveal,
  cmdSetting,
  cmdToggleNote,
  cmdUndo,
  incorrectCells,
  initialState,
  isCompleteFor,
  replayEvents,
} from './reducer';
import { stampEvent } from './stamp';
import { ActiveClock, formatDuration } from './clock';

const P = '530070000600195000098000060800060003400803001700020006060000280000419005000080079';
const SOL = '534678912672195348198342567859761423426853791713924856961537284287419635345286179';
const input = { sessionId: 's-test', puzzleId: 'sl1-test', givens: decodeBoard(P), solution: decodeBoard(SOL) };
const settings = { errorMode: 'conflicts', autoCandidates: false, noteCleanup: true, autoPause: true } as const;

class Runner {
  state: GameState = initialState(input);
  events: SolveEvent[] = [];
  t = 0;
  constructor() {
    this.push({ kind: 'session_started', puzzleId: 'sl1-test', settings: { ...settings } });
  }
  push(d: EventDraft | null): boolean {
    if (!d) return false;
    this.t += 1000;
    const e = stampEvent(this.state, d, this.t);
    this.state = applyEvent(this.state, e);
    this.events.push(e);
    return true;
  }
}

const EMPTY = [...P].map((c, i) => (c === '0' ? i : -1)).filter((i) => i >= 0);

describe('session reducer', () => {
  it('places, cleans peer notes atomically and undoes everything at once', () => {
    const r = new Runner();
    const cell = EMPTY[0]; // R1C3
    const peer = EMPTY[1]; // R1C4 shares row 1
    r.push(cmdToggleNote(r.state, peer, 4));
    expect(r.state.notes[peer]).toBe(digitBit(4));
    r.push(cmdPlace(r.state, cell, 4));
    expect(r.state.values[cell]).toBe(4);
    expect(r.state.notes[peer]).toBe(0);
    const place = r.events.at(-1)!;
    expect(place.kind === 'place' && place.changes.length).toBe(2);
    r.push(cmdUndo(r.state));
    expect(r.state.values[cell]).toBe(0);
    expect(r.state.notes[peer]).toBe(digitBit(4));
    r.push(cmdRedo(r.state));
    expect(r.state.values[cell]).toBe(4);
    expect(r.state.notes[peer]).toBe(0);
  });

  it('never edits givens', () => {
    const r = new Runner();
    expect(cmdPlace(r.state, 0, 1)).toBeNull();
    expect(cmdErase(r.state, 0)).toBeNull();
    expect(cmdToggleNote(r.state, 0, 2)).toBeNull();
  });

  it('invalidates the redo branch on a new edit but keeps history chronological', () => {
    const r = new Runner();
    r.push(cmdPlace(r.state, EMPTY[0], 4));
    r.push(cmdUndo(r.state));
    expect(r.state.redoStack).toHaveLength(1);
    r.push(cmdPlace(r.state, EMPTY[1], 6));
    expect(r.state.redoStack).toHaveLength(0);
    expect(cmdRedo(r.state)).toBeNull();
    expect(r.events.map((e) => e.seq)).toEqual(r.events.map((_, i) => i));
  });

  it('erases values first, then notes', () => {
    const r = new Runner();
    r.push(cmdToggleNote(r.state, EMPTY[0], 1));
    r.push(cmdErase(r.state, EMPTY[0]));
    expect(r.state.notes[EMPTY[0]]).toBe(0);
    expect(cmdErase(r.state, EMPTY[0])).toBeNull();
  });

  it('tracks assistance and reveals', () => {
    const r = new Runner();
    r.push({ kind: 'hint_requested', outcome: 'chain', targetCell: EMPTY[0] });
    r.push(cmdApplyHint(r.state, EMPTY[0], Number(SOL[EMPTY[0]]), { technique: 'hidden-single', stateHash: 'x', engineVersion: 'deduce-1', chainLength: 1 }));
    r.push(cmdReveal(r.state, EMPTY[1]));
    expect(r.state.assistance).toMatchObject({ hintRequests: 1, hintsApplied: 1, reveals: 1 });
    r.push(cmdSetting(r.state, 'autoCandidates', true));
    expect(r.state.assistance.autoCandidatesUsed).toBe(true);
  });

  it('completes only on the verified solution', () => {
    const r = new Runner();
    for (const i of EMPTY) r.push(cmdPlace(r.state, i, Number(SOL[i])));
    expect(isCompleteFor(r.state)).toBe(true);
    r.push({ kind: 'session_completed' });
    expect(r.state.status).toBe('completed');
    expect(cmdPlace(r.state, EMPTY[0], 1)).toBeNull();

    const bad = new Runner();
    bad.push(cmdPlace(bad.state, EMPTY[0], 1));
    expect(incorrectCells(bad.state)).toEqual([EMPTY[0]]);
    expect(() => bad.push({ kind: 'session_completed' })).toThrow(ReplayError);
  });

  it('blocks edits while paused', () => {
    const r = new Runner();
    r.push({ kind: 'pause' });
    expect(cmdPlace(r.state, EMPTY[0], 4)).toBeNull();
    r.push({ kind: 'resume' });
    expect(cmdPlace(r.state, EMPTY[0], 4)).not.toBeNull();
  });

  it('validates checkpoints and rejects tampered streams', () => {
    const r = new Runner();
    r.push(cmdPlace(r.state, EMPTY[0], 4));
    r.push(cmdCheckpoint(r.state));
    expect(replayEvents(input, r.events).values).toEqual(r.state.values);

    const tampered = structuredClone(r.events);
    const cp = tampered.at(-1)!;
    if (cp.kind === 'checkpoint') cp.stateHash = 'deadbeefdeadbeef';
    expect(() => replayEvents(input, tampered)).toThrow(ReplayError);

    const gap = r.events.filter((e) => e.seq !== 1);
    expect(() => replayEvents(input, gap)).toThrow(ReplayError);
  });

  it('property: random action sequences replay exactly, keep givens, and undo to the start', () => {
    const action = fc.oneof(
      fc.record({ k: fc.constant('place' as const), i: fc.nat(EMPTY.length - 1), d: fc.integer({ min: 1, max: 9 }) }),
      fc.record({ k: fc.constant('note' as const), i: fc.nat(EMPTY.length - 1), d: fc.integer({ min: 1, max: 9 }) }),
      fc.record({ k: fc.constant('erase' as const), i: fc.nat(EMPTY.length - 1), d: fc.constant(0) }),
      fc.record({ k: fc.constant('undo' as const), i: fc.constant(0), d: fc.constant(0) }),
      fc.record({ k: fc.constant('redo' as const), i: fc.constant(0), d: fc.constant(0) }),
    );
    fc.assert(
      fc.property(fc.array(action, { maxLength: 60 }), fc.boolean(), (actions, cleanup) => {
        const r = new Runner();
        r.push(cmdSetting(r.state, 'noteCleanup', cleanup));
        for (const a of actions) {
          const cell = EMPTY[a.i];
          if (a.k === 'place') r.push(cmdPlace(r.state, cell, a.d));
          else if (a.k === 'note') r.push(cmdToggleNote(r.state, cell, a.d));
          else if (a.k === 'erase') r.push(cmdErase(r.state, cell));
          else if (a.k === 'undo') r.push(cmdUndo(r.state));
          else r.push(cmdRedo(r.state));
        }
        const replayed = replayEvents(input, r.events);
        expect(replayed.values).toEqual(r.state.values);
        expect(replayed.notes).toEqual(r.state.notes);
        for (let i = 0; i < 81; i++) if (input.givens[i]) expect(r.state.values[i]).toBe(input.givens[i]);
        while (r.push(cmdUndo(r.state))) {
          /* unwind */
        }
        expect(r.state.values).toEqual(input.givens);
        expect(r.state.notes.every((n) => n === 0)).toBe(true);
      }),
      { numRuns: 150 },
    );
  });
});

describe('active clock', () => {
  it('counts only running segments', () => {
    let now = 1000;
    const c = new ActiveClock(500, () => now);
    expect(c.elapsed()).toBe(500);
    c.start();
    now += 2000;
    expect(c.elapsed()).toBe(2500);
    c.stop();
    now += 60_000; // paused / hidden
    expect(c.elapsed()).toBe(2500);
    c.start();
    now += 250;
    c.stop();
    expect(c.elapsed()).toBe(2750);
  });

  it('ignores a monotonic clock going backwards', () => {
    let now = 1000;
    const c = new ActiveClock(0, () => now);
    c.start();
    now = 500;
    expect(c.elapsed()).toBe(0);
  });

  it('formats durations', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(65_400)).toBe('1:05');
    expect(formatDuration(3_725_000)).toBe('1:02:05');
  });
});
