import { describe, expect, it } from 'vitest';
import { CELLS, decodeBoard, encodeBoard, isValidSolution } from '../sudoku/core';
import { countSolutions } from '../sudoku/solve';
import { benchmarkPlan, measure, quantile, summarize, toRecord, type BenchmarkSpec } from './benchmark';
import { ALGORITHM_X, DLX } from './exact-cover';
import { GOLDEN } from './golden';
import { ALGORITHMS, algorithm, defaultOptions } from './registry';
import { type AlgorithmDef, runHeadless, runSliced } from './run';
import { encodeSudoku } from './sat';
import { EV, TraceCursor, eventAt, indexTrace, nextIn, prevIn, traceHash } from './trace';
import { buildSearchTree } from './tree';
import type { SolverConfig } from './types';

const cfg = (a: AlgorithmDef, options: Record<string, boolean | number | string> = {}, extra: Partial<SolverConfig> = {}): SolverConfig => ({
  algorithmId: a.id,
  options,
  seed: 7,
  budget: { maxMs: 60_000, maxTraceEvents: 400_000 },
  ...extra,
});
const hasStopAfter = (a: AlgorithmDef) => a.options.some((o) => o.key === 'stopAfter');
const exact = ALGORITHMS.filter((a) => a.complete);
const fixture = (id: string) => GOLDEN.find((f) => f.id === id)!;
const noPause = async () => {};

describe('golden suite data', () => {
  it('matches the reference solver', () => {
    for (const f of GOLDEN) {
      const b = decodeBoard(f.givens);
      const r = countSolutions(b, { cap: 2 });
      const expected = { unique: 1, multiple: 2, unsatisfiable: 0, invalid: 0 }[f.expect];
      expect(r.count, f.id).toBe(expected);
      if (f.expect === 'unique') expect(encodeBoard(r.firstSolution!), f.id).toBe(f.solution);
    }
  });

  it('keeps the minimal puzzles minimal', () => {
    for (const id of ['minimal', 'requires-search']) {
      const b = decodeBoard(fixture(id).givens);
      for (let i = 0; i < CELLS; i++) {
        if (!b[i]) continue;
        const v = b[i];
        b[i] = 0;
        expect(countSolutions(b, { cap: 2 }).count, `${id} cell ${i}`).toBe(2);
        b[i] = v;
      }
    }
  });
});

describe('every exact solver on the golden suite', () => {
  for (const a of exact)
    it(`${a.id} reports the expected outcome`, () => {
      for (const f of GOLDEN) {
        const r = runHeadless(a, decodeBoard(f.givens), cfg(a, hasStopAfter(a) ? { stopAfter: 2 } : {}));
        const label = `${a.id} on ${f.id}`;
        if (f.expect === 'invalid') {
          expect(r.status, label).toBe('invalid');
          continue;
        }
        if (f.expect === 'unsatisfiable') {
          expect(r.status, label).toBe('unsatisfiable');
          expect(r.solution, label).toBeUndefined();
          continue;
        }
        expect(r.status, label).toBe('solved');
        expect(r.solutionsFound, label).toBe(f.expect === 'unique' ? 1 : 2);
        expect(isValidSolution(r.solution!, decodeBoard(f.givens)), label).toBe(true);
        if (f.solution) expect(encodeBoard(r.solution!), label).toBe(f.solution);
      }
    });
});

describe('human-style logic', () => {
  it('never guesses and never claims a wrong solve', () => {
    const logic = algorithm('logic');
    for (const f of GOLDEN) {
      const r = runHeadless(logic, decodeBoard(f.givens), cfg(logic));
      expect(r.status, f.id).toBe(f.logic);
      if (r.status === 'solved') expect(encodeBoard(r.solution!)).toBe(f.solution);
      if (f.expect !== 'unique') expect(r.status, f.id).not.toBe('solved');
      // No search counters: logic only deduces.
      expect(r.metrics.nodes, f.id).toBeNull();
    }
    expect(fixture('requires-search').logic).toBe('stalled');
    expect(fixture('rated-expert').logic).toBe('solved');
  });

  it('limits techniques by tier and the hybrid finishes with search', () => {
    const f = decodeBoard(fixture('rated-hard').givens);
    expect(runHeadless(algorithm('logic'), f, cfg(algorithm('logic'), { maxTier: 1 })).status).toBe('stalled');
    const h = runHeadless(algorithm('hybrid'), f, cfg(algorithm('hybrid'), { maxTier: 1 }));
    expect(h.status).toBe('solved');
    expect(h.metrics.deductions).toBeGreaterThan(0);
    expect(h.metrics.nodes).toBeGreaterThan(0);
    expect(encodeBoard(h.solution!)).toBe(fixture('rated-hard').solution);
  });
});

describe('cross-checks', () => {
  it('Algorithm X and DLX explore the same tree', () => {
    for (const tieBreak of ['stable', 'random'])
      for (const f of GOLDEN.filter((g) => g.expect !== 'invalid')) {
        const b = decodeBoard(f.givens);
        const x = runHeadless(ALGORITHM_X, b, cfg(ALGORITHM_X, { stopAfter: 2, tieBreak }));
        const d = runHeadless(DLX, b, cfg(DLX, { stopAfter: 2, tieBreak }));
        expect(d.metrics, `${f.id} ${tieBreak}`).toEqual(x.metrics);
        expect(d.solution).toEqual(x.solution);
      }
  });

  it('records the same decisions with and without a trace', async () => {
    const boards = ['rated-hard', 'requires-search', 'empty', 'unsatisfiable'].map((id) => decodeBoard(fixture(id).givens));
    for (const a of ALGORITHMS)
      for (const b of boards) {
        const options: Record<string, string> = a.options.some((o) => o.key === 'tieBreak') && a.id !== 'naive' ? { tieBreak: 'random' } : {};
        const h = runHeadless(a, b, cfg(a, options));
        const t = await runSliced(a, b, cfg(a, options), { trace: { maxEvents: 400_000 }, pause: noPause });
        expect(t.result.status, a.id).toBe(h.status);
        expect(t.result.metrics, a.id).toEqual(h.metrics);
        expect(t.result.solution, a.id).toEqual(h.solution);
      }
  });

  it('produces identical traces for identical configurations', async () => {
    const b = decodeBoard(fixture('requires-search').givens);
    for (const a of ALGORITHMS) {
      const one = await runSliced(a, b, cfg(a), { trace: { maxEvents: 100_000 }, pause: noPause });
      const two = await runSliced(a, b, cfg(a), { trace: { maxEvents: 100_000 }, pause: noPause });
      expect(traceHash(two.trace!), a.id).toBe(traceHash(one.trace!));
    }
  });
});

describe('traces', () => {
  it('replay reproduces every checkpoint and the final board, forwards and backwards', async () => {
    const b = decodeBoard(fixture('requires-search').givens);
    for (const a of ALGORITHMS) {
      const { result, trace } = await runSliced(a, b, cfg(a), { trace: { maxEvents: 400_000 }, pause: noPause });
      const t = trace!;
      const cursor = new TraceCursor(t);
      for (const cp of [...t.checkpoints].reverse()) {
        cursor.seek(cp.event);
        expect(Array.from(cursor.values), a.id).toEqual(Array.from(cp.values));
        expect(Array.from(cursor.domains), a.id).toEqual(Array.from(cp.domains));
      }
      // Seeking backwards then forwards matches a fresh replay.
      const mid = Math.floor(t.recorded / 2);
      const fresh = new TraceCursor(t);
      fresh.seek(mid);
      cursor.seek(t.recorded);
      cursor.seek(mid);
      expect(Array.from(cursor.values)).toEqual(Array.from(fresh.values));
      expect(Array.from(cursor.domains)).toEqual(Array.from(fresh.domains));
      cursor.seek(t.recorded);
      if (result.status === 'solved' && !t.truncated) expect(Array.from(cursor.values), a.id).toEqual(result.solution);
      // Givens never change.
      for (let i = 0; i < CELLS; i++) if (b[i]) for (const at of [0, mid, t.recorded]) {
        cursor.seek(at);
        expect(cursor.values[i]).toBe(b[i]);
      }
    }
  });

  it('truncates at the event limit and says so', async () => {
    const a = algorithm('naive');
    const { result, trace } = await runSliced(a, decodeBoard(fixture('anti-naive').givens), cfg(a), { trace: { maxEvents: 5000 }, pause: noPause });
    expect(result.status).toBe('solved');
    expect(trace!.truncated).toBe(true);
    expect(trace!.recorded).toBe(5000);
    expect(trace!.total).toBeGreaterThan(5000);
  });

  it('indexes jumps and builds a bounded search tree', async () => {
    const a = algorithm('fc');
    const { result, trace } = await runSliced(a, decodeBoard(fixture('requires-search').givens), cfg(a), { trace: { maxEvents: 400_000 }, pause: noPause });
    const ix = indexTrace(trace!);
    expect(ix.backtracks.length).toBe(result.metrics.backtracks);
    expect(ix.contradictions.length).toBe(result.metrics.contradictions);
    const first = nextIn(ix.contradictions, -1);
    expect(eventAt(trace!, first).kind).toBe(EV.contradiction);
    expect(prevIn(ix.contradictions, first)).toBe(-1);
    const tree = buildSearchTree(trace!, 100_000);
    expect(tree.total).toBe(result.metrics.nodes);
    // Forward checking places every open cell by search, so the solution path has one node per empty cell.
    expect(tree.state.filter((s) => s === 'solution').length).toBe(decodeBoard(fixture('requires-search').givens).filter((v) => v === 0).length);
    expect(tree.state.some((s) => s === 'failed')).toBe(true);
    for (let i = 0; i < tree.kept; i++) if (tree.parent[i] >= 0) expect(tree.depth[tree.parent[i]]).toBe(tree.depth[i] - 1);
    const small = buildSearchTree(trace!, 10);
    expect(small.kept).toBe(10);
    expect(small.truncated).toBe(true);
  });
});

describe('budgets, stops and validation', () => {
  const anti = decodeBoard(fixture('anti-naive').givens);

  it('stops at the node budget as a timeout', () => {
    const r = runHeadless(algorithm('naive'), anti, cfg(algorithm('naive'), {}, { budget: { maxMs: 60_000, maxNodes: 1000, maxTraceEvents: 0 } }));
    expect(r.status).toBe('timeout');
    expect(r.stopReason).toBe('nodes');
    expect(r.metrics.valueTrials).toBe(1000);
    expect(r.solution).toBeUndefined();
  });

  it('stops at the time budget with a controlled clock', () => {
    let t = 0;
    const r = runHeadless(algorithm('naive'), anti, cfg(algorithm('naive'), {}, { budget: { maxMs: 50, maxTraceEvents: 0 } }), () => (t += 1));
    expect(r.status).toBe('timeout');
    expect(r.stopReason).toBe('time');
  });

  it('keeps the partial trace when stopped', async () => {
    let slices = 0;
    const a = algorithm('naive');
    const { result, trace } = await runSliced(a, anti, cfg(a), { trace: { maxEvents: 10_000 }, sliceMs: 0, pause: noPause, stopRequested: () => ++slices >= 3 });
    expect(result.status).toBe('cancelled');
    expect(result.stopReason).toBe('cancelled');
    expect(trace!.recorded).toBeGreaterThan(0);
  });

  it('rejects malformed options and invalid combinations', () => {
    const b = decodeBoard(fixture('rated-easy').givens);
    expect(runHeadless(algorithm('naive'), b, cfg(algorithm('naive'), { bogus: 1 })).status).toBe('invalid');
    expect(runHeadless(algorithm('naive'), b, cfg(algorithm('naive'), { stopAfter: 3 })).status).toBe('invalid');
    const combo = runHeadless(algorithm('naive'), b, cfg(algorithm('naive'), { tieBreak: 'random' }));
    expect(combo.status).toBe('invalid');
    expect(combo.message).toMatch(/no ties/);
    expect(runHeadless(DLX, b, cfg(DLX, { column: 'first', tieBreak: 'random' })).status).toBe('invalid');
    expect(defaultOptions(algorithm('mac'))).toMatchObject({ propagation: 'mac', varOrder: 'mrv' });
  });

  it('refuses to report an invalid solution as solved', () => {
    const liar: AlgorithmDef = {
      ...algorithm('naive'),
      id: 'liar',
      create: () => ({
        work: 0,
        depth: 0,
        solutionsFound: 1,
        advance: () => true,
        outcome: () => ({ status: 'solved', solution: new Array(81).fill(1), solutionsFound: 1 }),
        metrics: () => ({}),
        trace: () => undefined,
      }),
    };
    const r = runHeadless(liar, decodeBoard(fixture('rated-easy').givens), cfg(liar));
    expect(r.status).toBe('error');
    expect(r.solution).toBeUndefined();
  });
});

describe('SAT encoding', () => {
  it('has the documented size', () => {
    const b = decodeBoard(fixture('rated-easy').givens);
    const cnf = encodeSudoku(b);
    expect(cnf.alo).toBe(324);
    expect(cnf.clauses).toBe(324 + 324 * 36 + b.filter(Boolean).length);
    expect(cnf.units).toBe(b.filter(Boolean).length);
  });
});

describe('benchmark plan and summary', () => {
  const spec: BenchmarkSpec = {
    puzzles: [
      { id: 'a', label: 'A', givens: fixture('rated-easy').givens },
      { id: 'b', label: 'B', givens: fixture('rated-hard').givens },
    ],
    configs: [cfg(algorithm('mrv')), cfg(algorithm('dlx'))],
    warmups: 2,
    repeats: 3,
    seed: 11,
  };

  it('rotates every pair through warm-up and measured rounds', () => {
    const plan = benchmarkPlan(spec);
    expect(plan.length).toBe(4 * 5);
    expect(plan.filter((p) => p.round < 0).length).toBe(8);
    expect(benchmarkPlan(spec)).toEqual(plan);
    const firsts = new Set([-2, -1, 0, 1, 2].map((r) => JSON.stringify(plan.find((p) => p.round === r))));
    expect(firsts.size).toBeGreaterThan(1);
  });

  it('summarizes completed runs and treats timeouts as censored', () => {
    const plan = benchmarkPlan(spec);
    const records = plan.map((item, i) => {
      const a = algorithm(spec.configs[item.configIndex].algorithmId);
      const r = runHeadless(a, decodeBoard(spec.puzzles[item.puzzleIndex].givens), spec.configs[item.configIndex]);
      return toRecord(item, i, spec.puzzles[item.puzzleIndex], { ...r, elapsedComputeMs: item.round + 10 });
    });
    records[records.length - 1] = { ...records[records.length - 1], status: 'timeout', elapsedComputeMs: 999 };
    const rows = summarize(records, spec, 0.001);
    expect(rows.length).toBe(6);
    const pooled = rows.filter((r) => r.puzzleId === null);
    expect(pooled.map((r) => r.n)).toEqual([6, 6]);
    const censored = rows.find((r) => r.timeouts === 1)!;
    expect(censored.completed).toBe(censored.n - 1);
    expect(censored.p90Ms).toBeLessThan(999);
    // Throughput counts finished runs per second of their own compute time.
    const done = records.filter((r) => r.configIndex === censored.configIndex && r.puzzleId === censored.puzzleId && !r.warmup && r.status !== 'timeout');
    expect(censored.throughputPerS).toBeCloseTo(done.length / (done.reduce((a, r) => a + r.elapsedComputeMs, 0) / 1000));
    expect(records[0].clues).toBe(spec.puzzles[records[0].puzzleIndex].givens.replace(/0/g, '').length);
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(quantile([], 0.5)).toBeNull();
  });

  it('times a batch of runs as one measurement and resolves finer than the timer', () => {
    // A clock ticking 1 ms per read: one run reads it several times.
    let t = 0;
    const clock = () => (t += 1);
    const a = algorithm('dlx');
    const b = decodeBoard(fixture('rated-easy').givens);
    const single = measure(a, b, cfg(a), 1, clock);
    const batched = measure(a, b, cfg(a), 8, clock);
    expect(single.batch).toBe(1);
    expect(batched.batch).toBe(8);
    expect(batched.result.status).toBe('solved');
    expect(batched.result.phases).toBeUndefined();
    expect(batched.result.solution).toEqual(single.result.solution);
    // A batch spans every run's clock reads, so its mean sits near one run's span.
    expect(batched.result.elapsedComputeMs).toBeGreaterThan(0);

    const item = { configIndex: 0, puzzleIndex: 0, round: 0 };
    const rec = (ms: number, batch: number) => toRecord(item, 0, spec.puzzles[0], { ...single.result, elapsedComputeMs: ms }, batch);
    const oneSpec = { ...spec, configs: [spec.configs[0]], puzzles: [spec.puzzles[0]] };
    expect(summarize([rec(0.1, 1)], oneSpec, 0.1)[0].belowResolution).toBe(true);
    expect(summarize([rec(0.1, 10)], oneSpec, 0.1)[0].belowResolution).toBe(false);
  });

  it('ends a batch at a run that does not finish and reports it alone', () => {
    const a = algorithm('naive');
    const b = decodeBoard(fixture('anti-naive').givens);
    const m = measure(a, b, { ...cfg(a), budget: { maxMs: 60_000, maxNodes: 1000 } }, 5, () => 0);
    expect(m.result.status).toBe('timeout');
    expect(m.batch).toBe(1);
  });
});
