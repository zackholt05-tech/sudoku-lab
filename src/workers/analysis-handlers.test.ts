import { describe, expect, it } from 'vitest';
import { decisionPoints } from '@/domain/analysis/points';
import type { ActionAnalysis } from '@/domain/analysis/retrospective';
import { buildReplay } from '@/domain/sessions/replay';
import { encodeBoard } from '@/domain/sudoku/core';
import { buildSession, standardHistory } from '../../tests/fixtures/history';
import { analysisCacheSize, analysisHandlers } from './analysis-handlers';
import { WorkerClient, isCancelled } from './client';

const inline = () => new WorkerClient(null, analysisHandlers);

function fixture(i = 1) {
  const { record, events } = buildSession(standardHistory()[i]);
  const replay = buildReplay(record, events);
  return { record, replay, points: decisionPoints(replay), solution: record.puzzle.solution! };
}

describe('analysis worker handlers', () => {
  it('streams one analysis per decision point, in order, with progress, then a summary', async () => {
    const { points, solution } = fixture();
    const traces: ActionAnalysis[] = [];
    const progress: number[] = [];
    const r = await inline().request('reviewSession', { solution, points, stallMs: 15_000 }, {
      onTrace: (t) => traces.push(t as ActionAnalysis),
      onProgress: (p) => progress.push(p.done),
    });
    expect(traces.map((t) => t.index)).toEqual(points.map((p) => p.index));
    expect(progress.at(-1)).toBe(points.length);
    expect(r.analyzed).toBe(points.length);
    expect(r.summary.analyzed).toBe(points.length);
    expect(analysisCacheSize()).toBeGreaterThan(0);
  });

  it('cancels mid-run: the promise rejects and no further traces arrive', async () => {
    const { points, solution } = fixture(2);
    const ctrl = new AbortController();
    const traces: number[] = [];
    const run = inline().request('reviewSession', { solution, points, stallMs: 15_000 }, {
      signal: ctrl.signal,
      onTrace: (t) => {
        traces.push((t as ActionAnalysis).index);
        if (traces.length === 3) ctrl.abort();
      },
    });
    await expect(run).rejects.toSatisfy(isCancelled);
    expect(traces.length).toBeLessThan(points.length);
    expect(traces.length).toBeGreaterThanOrEqual(3);
  });

  it('answers a single point identically to the session run (cache-consistent)', async () => {
    const { points, solution } = fixture(3);
    const c = inline();
    const traces: ActionAnalysis[] = [];
    await c.request('reviewSession', { solution, points, stallMs: 15_000 }, { onTrace: (t) => traces.push(t as ActionAnalysis) });
    const target = points.find((p) => p.kind === 'place')!;
    const single = await c.request('reviewPoint', { solution, point: target, stallMs: 15_000 });
    expect(single).toEqual(traces.find((t) => t.index === target.index));
  });

  it('information: legal and logical measures; logical layer withheld on an invalid board', async () => {
    const { record } = fixture(0);
    const c = inline();
    const ok = await c.request('information', { values: record.puzzle.givens, givens: record.puzzle.givens, solution: record.puzzle.solution });
    expect(ok.legal.validity.status).toBe('valid');
    expect(ok.logical).not.toBeNull();
    expect(ok.logical!.totals.U).toBeLessThanOrEqual(ok.legal.totals.U);
    const dup = record.puzzle.givens.split('');
    const first = dup.findIndex((ch) => ch !== '0');
    dup[first % 9 === 8 ? first - 1 : first + 1] = dup[first];
    const bad = await c.request('information', { values: dup.join('') });
    expect(bad.legal.validity.status).toBe('contradiction');
    expect(bad.logical).toBeNull();
  });

  it('event series recomputes U at each replay state; solver series ends solved for an easy puzzle', async () => {
    const { replay, record } = fixture(0);
    const c = inline();
    const states = replay.frames.map((f) => encodeBoard(f.state.values));
    const series = await c.request('eventSeries', { states, solution: record.puzzle.solution! });
    expect(series).toHaveLength(states.length);
    const direct = analysisHandlers.information({ values: states[10], solution: record.puzzle.solution! });
    expect(series[10].U).toBeCloseTo(direct.legal.totals.U, 10);
    expect(series[10].sumK).toBe(direct.legal.totals.sumK);
    const solver = await c.request('solverSeries', { values: record.puzzle.givens, solution: record.puzzle.solution });
    expect(solver.status).toBe('solved');
    expect(solver.steps.at(-1)!.validity).toBe('solved');
    expect(solver.steps.at(-1)!.U).toBe(0);
    expect(solver.steps.every((s, i) => i === 0 || s.sumK <= solver.steps[i - 1].sumK)).toBe(true);
  });
});
