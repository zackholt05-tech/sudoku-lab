import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { PEERS, decodeBoard, digitBit, legalMasks } from '../sudoku/core';
import type { EventDraft, SolveEvent } from '../sessions/events';
import { type GameState, applyEvent, cmdErase, cmdPlace, cmdToggleNote, cmdUndo, initialState } from '../sessions/reducer';
import { stampEvent } from '../sessions/stamp';
import { computeSessionMetrics } from './session-metrics';
import { describe as stats, quantile } from './stats';

const P = '530070000600195000098000060800060003400803001700020006060000280000419005000080079';
const SOL = '534678912672195348198342567859761423426853791713924856961537284287419635345286179';
const RECORD = { id: 's-0000000000000001', puzzle: { id: 'x', givens: P, solution: SOL, clueCount: 30, origin: 'generated' as const } };
const SETTINGS = { errorMode: 'none', autoCandidates: false, noteCleanup: true, autoPause: true } as const;

type Step = [number, EventDraft | ((s: GameState) => EventDraft | null)];
function run(steps: Step[]): SolveEvent[] {
  let s = initialState({ sessionId: RECORD.id, puzzleId: 'x', givens: decodeBoard(P), solution: decodeBoard(SOL) });
  const out: SolveEvent[] = [];
  for (const [t, d] of steps) {
    const draft = typeof d === 'function' ? d(s) : d;
    if (!draft) continue;
    const e = stampEvent(s, draft, t);
    s = applyEvent(s, e);
    out.push(e);
  }
  return out;
}

describe('stats', () => {
  it('uses type-7 quantiles and sample SD', () => {
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(quantile([1, 2, 3, 4], 0.25)).toBe(1.75);
    const d = stats([2, 4, 4, 4, 5, 5, 7, 9])!;
    expect(d.mean).toBe(5);
    expect(d.sd).toBeCloseTo(2.138, 3);
    expect(d.cv).toBeCloseTo(0.4276, 3);
    expect(stats([3])!.sd).toBeNull();
    expect(stats([])).toBeNull();
  });
});

describe('computeSessionMetrics (metrics-1 golden fixture)', () => {
  const events = run([
    [0, { kind: 'session_started', puzzleId: 'x', settings: SETTINGS }],
    [4000, (s) => cmdPlace(s, 2, 1)], // wrong: solution has 4
    [5000, (s) => cmdUndo(s)],
    [25_000, (s) => cmdPlace(s, 2, 4)], // correct, after a 20 s interval
    [26_000, (s) => cmdToggleNote(s, 3, 2)], // add note 2 at R1C4
    [27_000, (s) => cmdToggleNote(s, 3, 2)], // remove it (solution digit is 6 → consistent)
    [28_000, (s) => cmdErase(s, 2)], // erase the correct 4
    [28_500, { kind: 'pause' }],
  ]);
  const m = computeSessionMetrics(RECORD, events, 15_000);

  it('counts actions, mistakes and accuracy', () => {
    expect(m.activeMs).toBe(28_500);
    expect(m.counts).toMatchObject({ placements: 2, erasures: 1, noteAdds: 1, noteRemovals: 1, undos: 1, pauses: 1, hintsApplied: 0 });
    expect(m.mistakes).toBe(1);
    expect(m.conflictPlacements).toBe(0);
    expect(m.accuracy).toBe(0.5);
    expect(m.firstActionMs).toBe(4000);
  });

  it('segments active time into intervals and stalls', () => {
    expect(m.latency.placement).toMatchObject({ n: 2, mean: 12_000, median: 12_000 });
    expect(m.latency.note).toMatchObject({ n: 2, median: 1000 });
    expect(m.latency.erase).toMatchObject({ n: 1, median: 1000 });
    expect(m.stalls).toMatchObject({ count: 1, excessMs: 5000, longestGapMs: 20_000, interactionMs: 23_500 });
    expect(m.stalls.spans).toEqual([{ gapStart: 5000, start: 20_000, end: 25_000 }]);
    expect(m.segments).toEqual({ openingMs: 28_500, middleMs: 0, endMs: 0, nonMonotoneSteps: 1 });
  });

  it('measures candidate effects and per-cell activity', () => {
    // R1C3 before the correct 4: row {5,3,7}, column {8}, box {5,3,6,9,8} → legal {1,2,4}.
    expect(m.candidates.filledReduction).toBe(2);
    const board = decodeBoard(P);
    const legal = legalMasks(board);
    const expectedPeers = PEERS[2].filter((p) => board[p] === 0 && legal[p] & digitBit(4)).length;
    expect(m.candidates.peerReduction).toBe(expectedPeers);
    expect(m.candidates).toMatchObject({ removalConsistent: 1, removalSolutionDigit: 0, removalConsistency: 1 });
    expect(m.cells.placements[2]).toBe(2);
    expect(m.cells.mistakes[2]).toBe(1);
    expect(m.cells.latencies[2]).toEqual([4000, 20_000]);
    expect(m.cells.firstOrder[2]).toBe(1);
    expect(m.cells.eligible.filter(Boolean)).toHaveLength(51);
    expect(m.timeline.map((x) => x.kind)).toEqual(['mistake', 'undo', 'place', 'note-add', 'note-remove', 'erase', 'pause']);
  });

  it('handles a session with no actions', () => {
    const empty = computeSessionMetrics(RECORD, run([[0, { kind: 'session_started', puzzleId: 'x', settings: SETTINGS }]]));
    expect(empty).toMatchObject({ activeMs: 0, accuracy: null, firstActionMs: null, latency: { placement: null } });
    expect(empty.stalls.excessMs).toBe(0);
  });

  it('keeps interval accounting consistent on random sessions', () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ dt: fc.integer({ min: 0, max: 40_000 }), op: fc.integer({ min: 0, max: 3 }), cell: fc.integer({ min: 0, max: 80 }), d: fc.integer({ min: 1, max: 9 }) }), {
          maxLength: 60,
        }),
        (ops) => {
          let t = 0;
          const steps: Step[] = [[0, { kind: 'session_started', puzzleId: 'x', settings: SETTINGS }]];
          for (const o of ops) {
            t += o.dt;
            steps.push([t, (s) => [cmdPlace(s, o.cell, o.d), cmdToggleNote(s, o.cell, o.d), cmdErase(s, o.cell), cmdUndo(s)][o.op]]);
          }
          const r = computeSessionMetrics(RECORD, run(steps), 15_000);
          const seg = r.segments.openingMs + r.segments.middleMs + r.segments.endMs;
          return (
            seg === r.activeMs &&
            r.stalls.excessMs <= r.activeMs &&
            r.stalls.interactionMs + r.stalls.excessMs === r.activeMs &&
            (r.accuracy === null || (r.accuracy >= 0 && r.accuracy <= 1)) &&
            r.mistakes <= r.counts.placements
          );
        },
      ),
      { numRuns: 150 },
    );
  });
});
