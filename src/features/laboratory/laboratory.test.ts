import { describe, expect, it } from 'vitest';
import { goldenById } from '@/domain/solvers/golden';
import { ALGORITHMS, ALGORITHM_BY_ID } from '@/domain/solvers/registry';
import { runSliced } from '@/domain/solvers/run';
import { EV, REMOVAL, eventAt, type Trace } from '@/domain/solvers/trace';
import type { SolverConfig, SolverResult } from '@/domain/solvers/types';
import { decodeBoard } from '@/domain/sudoku/core';
import { parseSource, sourceParams } from '../sources/spec';
import { countBefore, deductionAt, describeEvent, snapshotAt, traceCsv } from './describe';
import { comparisonRows, lanePositions, laneLabel, laneProblem, newLane, scrubMax, toSolverConfig, DEFAULT_BUDGETS } from './experiment';
import { coverState } from './ExactCoverView';

const noPause = () => Promise.resolve();
const hard = decodeBoard(goldenById('rated-hard')!.givens);

async function traced(id: string, options: Record<string, string | number> = {}): Promise<{ result: SolverResult; trace: Trace }> {
  const a = ALGORITHM_BY_ID[id];
  const config: SolverConfig = toSolverConfig({ ...newLane(id, 1), options: { ...newLane(id, 1).options, ...options } }, DEFAULT_BUDGETS, true);
  const r = await runSliced(a, hard, config, { trace: { maxEvents: 200_000 }, pause: noPause });
  return { result: r.result, trace: r.trace! };
}

describe('laboratory playback mapping', () => {
  it('maps one position onto runs of different lengths', () => {
    expect(lanePositions('step', 50, 0, [100, 30, 0])).toEqual([50, 30, 0]);
    expect(lanePositions('progress', 50, 0, [100, 30, 0])).toEqual([50, 15, 0]);
    expect(lanePositions('progress', 30, 1, [100, 30])).toEqual([100, 30]);
    expect(scrubMax('step', 1, [100, 30])).toBe(100);
    expect(scrubMax('progress', 1, [100, 30])).toBe(30);
  });

  it('counts indexed events strictly before a position', () => {
    const list = Int32Array.from([2, 5, 9]);
    expect([0, 2, 3, 6, 10].map((p) => countBefore(list, p))).toEqual([0, 0, 1, 2, 3]);
  });
});

describe('laboratory configurations', () => {
  it('rejects invalid option combinations and seeds', () => {
    expect(laneProblem(newLane('fc', 1))).toBeNull();
    expect(laneProblem({ ...newLane('naive', 1), options: { ...newLane('naive', 1).options, tieBreak: 'random' } })).toMatch(/random/i);
    expect(laneProblem({ ...newLane('fc', 1), seed: -1 })).toMatch(/seed/i);
    expect(laneProblem({ ...newLane('fc', 1), options: { stopAfter: 9 } })).toMatch(/from 1 to 2/);
    expect(laneProblem(newLane('nope', 1))).toMatch(/Unknown/);
  });

  it('labels a lane by the options that differ from the defaults', () => {
    expect(laneLabel(newLane('fc', 1))).toBe(ALGORITHM_BY_ID.fc.name);
    expect(laneLabel({ ...newLane('fc', 1), options: { ...newLane('fc', 1).options, stopAfter: 2 } })).toMatch(/\(.*2\)$/);
  });

  it('marks metrics a family does not share as not comparable, and missing ones as N/A', async () => {
    const fc = await traced('fc');
    const dlx = await traced('dlx');
    const rows = comparisonRows([fc.result, dlx.result], ['csp', 'exact-cover']);
    const by = Object.fromEntries(rows.map((r) => [r.key, r]));
    expect(by.nodes.cells[1].value).toBeNull();
    expect(by.rowSelections.cells[0].value).toBeNull();
    expect(by.backtracks.allComparable).toBe(true);
    expect(by.nodes.allComparable).toBe(false);
  });
});

describe('laboratory trace views', () => {
  it('describes every event of every solver in words', async () => {
    for (const a of ALGORITHMS) {
      const { trace } = await traced(a.id);
      const seen = new Set<number>();
      for (let i = 0; i < trace.recorded; i++) {
        const e = eventAt(trace, i);
        if (seen.has(e.kind) && i % 97) continue;
        seen.add(e.kind);
        const text = describeEvent(trace, e, a.family);
        expect(text.length, `${a.id} event ${e.name}`).toBeGreaterThan(3);
        expect(text).not.toMatch(/undefined|NaN/);
      }
    }
  });

  it('exports one CSV row per recorded event', async () => {
    const { trace } = await traced('mac');
    const lines = traceCsv(trace, 'csp').trimEnd().split('\r\n');
    expect(lines).toHaveLength(trace.recorded + 1);
    expect(lines[0]).toBe('index,kind,depth,cell,value,aux1,aux2,description');
  });

  it('re-derives each deduction with its evidence, matching the board changes that follow it', async () => {
    for (const id of ['logic', 'hybrid']) {
      const { trace } = await traced(id);
      const maxTier = Number(newLane(id, 1).options.maxTier);
      let checked = 0;
      for (let i = 0; i < trace.recorded; i++) {
        const e = eventAt(trace, i);
        if (e.kind !== EV.logicalDeduction) continue;
        const d = deductionAt(trace, i, maxTier);
        expect(d, `${id} deduction at ${i}`).not.toBeNull();
        expect(d!.cells.length).toBeGreaterThan(0);
        // The board events up to the next annotation are this deduction's effect
        // (a placement also removes its digit from the peers' candidates).
        const placed: string[] = [];
        const removed = new Map<number, number>();
        for (let j = i + 1; j < trace.recorded; j++) {
          const b = eventAt(trace, j);
          if (b.kind === EV.assign) placed.push(`${b.cell}:${b.value}`);
          else if (b.kind === EV.removeCandidate && b.aux1 === REMOVAL.logic) removed.set(b.cell, (removed.get(b.cell) ?? 0) | b.value);
          else break;
        }
        expect(placed.sort()).toEqual(d!.placements.map((p) => `${p.cell}:${p.digit}`).sort());
        for (const x of d!.eliminations) expect((removed.get(x.cell) ?? 0) & (1 << (x.digit - 1)), `${id} ${i} R${x.cell}#${x.digit}`).not.toBe(0);
        checked++;
      }
      expect(checked, id).toBeGreaterThan(10);
    }
    expect(deductionAt((await traced('fc')).trace, 0, 4)).toBeNull();
  });

  it('shows the solved board at the end and every exact-cover column covered', async () => {
    const { result, trace } = await traced('dlx');
    const end = snapshotAt(trace, trace.recorded);
    expect(Array.from(end.values)).toEqual(result.solution);
    const s = coverState(end.values, end.display);
    expect(s.covered.every((c) => c === 1)).toBe(true);
    const startState = coverState(snapshotAt(trace, 0).values, snapshotAt(trace, 0).display);
    expect(startState.covered.reduce((a, b) => a + b, 0)).toBe(hard.filter(Boolean).length * 4);
  });
});

describe('laboratory sources', () => {
  it('round-trips a suite puzzle through the URL and rejects unknown ones', () => {
    const q = sourceParams({ kind: 'golden', id: 'anti-naive' });
    expect(parseSource(q, { kind: 'current' }).spec).toEqual({ kind: 'golden', id: 'anti-naive' });
    const bad = parseSource(new URLSearchParams('source=golden&id=nope'), { kind: 'current' });
    expect(bad.spec).toEqual({ kind: 'current' });
    expect(bad.error).toBeTruthy();
  });
});
