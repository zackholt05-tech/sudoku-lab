import { describe, expect, it } from 'vitest';
import { boardValidity, informationFor } from '@/domain/candidates/information';
import { checkState, stateFromBoard } from '@/domain/deductions/state';
import { ratePuzzle } from '@/domain/deductions/rating';
import { encodeBoard, legalMasks } from '@/domain/sudoku/core';
import { analysisHandlers } from '@/workers/analysis-handlers';
import { FIXTURE_NAMES, loadFixture } from '../sources/fixtures';
import { type LoadedSource, type SourceSpec, type Timeline, parseSource, sourceQuery } from './sources';
import { buildView, informationJson, stateCsv, timelineCsv } from './view';

describe('information sources', () => {
  it('round-trips every source kind through the URL', () => {
    const specs: SourceSpec[] = [
      { kind: 'current' },
      { kind: 'session', session: 's-1', event: 12 },
      { kind: 'session', session: 's-2', event: null },
      { kind: 'seed', seed: 4294967295, target: 'expert' },
      { kind: 'fixture', name: 'unsatisfiable' },
      { kind: 'import', puzzle: '1'.padEnd(81, '0') },
    ];
    for (const s of specs) expect(parseSource(new URLSearchParams(sourceQuery(s))).spec).toEqual(s);
  });

  it('falls back to the classic fixture with a message for malformed links', () => {
    for (const q of ['?source=seed&seed=-1&difficulty=easy', '?source=seed&seed=1&difficulty=impossible', '?source=fixture&fixture=nope', '?source=import&p=123', '?source=session', '?source=other']) {
      const r = parseSource(new URLSearchParams(q));
      expect(r.spec).toEqual({ kind: 'fixture', name: 'classic' });
      expect(r.error).toBeTruthy();
    }
    expect(parseSource(new URLSearchParams('')).error).toBeUndefined();
  });
});

describe('information fixtures', () => {
  it('reference values: empty 729 candidates and 81·log2 9 bits; solved zero', () => {
    const empty = loadFixture('empty');
    const e = informationFor(empty.values);
    expect(e.totals.sumK).toBe(729);
    expect(e.totals.U).toBeCloseTo(256.76, 2);
    const solved = loadFixture('solved');
    const s = informationFor(solved.values, { givens: solved.givens, solution: solved.solution });
    expect(s.validity.status).toBe('solved');
    expect(s.totals).toEqual({ unresolved: 0, sumK: 0, U: 0, meanH: null });
  });

  it('invalid fixtures are reported as invalid, never as resolved', () => {
    const c = loadFixture('contradiction');
    expect(boardValidity(c.values, c.solution).status).toBe('contradiction');
    const u = loadFixture('unsatisfiable');
    expect(checkState(stateFromBoard(u.values)).status).toBe('valid');
    expect(boardValidity(u.values).status).toBe('no-completion');
    expect(boardValidity(u.values, u.solution).status).toBe('no-completion');
  });

  it('the hard fixture is a unique Expert puzzle and every fixture has 81 cells', () => {
    const h = loadFixture('hard');
    expect(ratePuzzle(h.givens).label).toBe('expert');
    for (const n of FIXTURE_NAMES) expect(loadFixture(n).values).toHaveLength(81);
  });
});

describe('information exports', () => {
  const f = loadFixture('classic');
  const source: LoadedSource = { spec: { kind: 'fixture', name: 'classic' }, title: f.title, description: f.description, givens: f.givens, solution: f.solution, uniqueness: 'unique', values: f.values };
  const solve = analysisHandlers.solverSeries({ values: encodeBoard(f.values), solution: encodeBoard(f.solution!) });
  const timeline: Timeline = {
    mode: 'solver',
    basis: 'test',
    steps: [{ values: f.values, notes: null, masks: null, label: 'Start', cells: [] }, ...solve.steps.map((s, i) => ({ values: Array.from(s.values, Number), notes: null, masks: s.masks, label: `Step ${i + 1}`, cells: s.cells }))],
    series: [solve.start, ...solve.steps],
  };

  it('state CSV has a header and one row per cell; JSON carries totals and labels', () => {
    const view = buildView(source, timeline.steps[0], timeline.series[0], 'Local legal candidates', null);
    const csv = stateCsv(view).trim().split('\n');
    expect(csv).toHaveLength(82);
    expect(csv[0]).toBe('cell,row,col,box,status,value,given,legal,basis,logical,notes,k,h_bits');
    expect(csv[1].startsWith('R1C1,1,1,1,given,5,1')).toBe(true);
    expect(csv[3]).toContain('R1C3,1,3,1,open,,0,124,124,,,3,1.584963');
    const json = informationJson(source, timeline, 0, view);
    expect(json.format).toBe('sudoku-lab-information');
    expect(json.state.cells).toHaveLength(81);
    expect(json.state.totals.sumK).toBe(informationFor(f.values).totals.sumK);
    expect(json.timeline.points).toHaveLength(timeline.steps.length);
  });

  it('timeline values match recomputation at every selected state', () => {
    for (let i = 0; i < timeline.steps.length; i++) {
      const view = buildView(source, timeline.steps[i], timeline.series[i], 'solver', null);
      expect(view.measured.totals.U).toBeCloseTo(timeline.series[i].U, 10);
      expect(view.measured.totals.sumK).toBe(timeline.series[i].sumK);
      if (i > 0) for (let c = 0; c < 81; c++) expect(view.basis[c] & ~legalMasks(timeline.steps[i].values)[c]).toBe(0);
    }
    const rows = timelineCsv(timeline).trim().split('\n');
    expect(rows).toHaveLength(timeline.steps.length + 1);
    expect(rows.at(-1)!.endsWith(',0,solved')).toBe(true);
  });

  it('withholds U and mean h from exports for a state without a valid interpretation', () => {
    const c = loadFixture('contradiction');
    const src: LoadedSource = { spec: { kind: 'fixture', name: 'contradiction' }, title: c.title, description: c.description, givens: c.givens, solution: c.solution, uniqueness: null, values: c.values };
    const point = analysisHandlers.solverSeries({ values: encodeBoard(c.values), solution: c.solution ? encodeBoard(c.solution) : null }).start;
    expect(point.validity).toBe('contradiction');
    const tl: Timeline = { mode: 'solver', basis: 'test', steps: [{ values: c.values, notes: null, masks: null, label: 'Start', cells: [] }], series: [point] };
    const view = buildView(src, tl.steps[0], point, 'Local legal candidates', null);
    const json = informationJson(src, tl, 0, view);
    expect(json.state.totals.U).toBeNull();
    expect(json.state.totals.meanH).toBeNull();
    expect(json.state.units.every((u) => u.U === null)).toBe(true);
    expect(json.timeline.points[0].U).toBeNull();
    expect(timelineCsv(tl).trim().split('\n')[1]).toMatch(/,,contradiction$/);
  });
});
