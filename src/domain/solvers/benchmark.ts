/**
 * Benchmark planning and summaries (`bench-1`), shared by the Laboratory
 * worker and the Node benchmark script.
 *
 * A benchmark runs every (configuration, puzzle) pair: first `warmups`
 * unrecorded-for-statistics rounds, then `repeats` measured rounds. Each
 * round visits the pairs in an order shuffled from the recorded seed, so no
 * algorithm always runs first or last. Runs are headless: no trace, no
 * yields inside a run, time measured inside the solver.
 *
 * A measurement may time a batch of identical runs and divide by the batch
 * size, so runs shorter than the timer's resolution still give a usable
 * mean (browsers that are not cross-origin isolated tick in 0.1 ms steps).
 * A batch stops at its first run that does not finish, which is then
 * recorded on its own (and censored like any other timeout).
 *
 * Summaries treat timeouts as censored: a run stopped by its budget did not
 * finish, so its time is a lower bound, not a measurement. Time quantiles use
 * completed runs only and the timeout rate is reported beside them, never
 * folded into an average. Quantiles use linear interpolation between order
 * statistics (type 7).
 */

import type { Board } from '../sudoku/core';
import { mulberry32, shuffle } from '../sudoku/rng';
import { type AlgorithmDef, runHeadless } from './run';
import type { MetricValues, SolverConfig, SolverResult, SolverStatus } from './types';

export const BENCHMARK_VERSION = 'bench-1';

export interface BenchmarkPuzzle {
  id: string;
  label: string;
  givens: string;
  /** Technique rating, when the puzzle has one. */
  rating?: string | null;
  /** Where the puzzle came from, with its version (suite, generator seed, pasted). */
  source?: string;
}

export interface BenchmarkSpec {
  puzzles: BenchmarkPuzzle[];
  configs: SolverConfig[];
  warmups: number;
  repeats: number;
  seed: number;
  /** Identical runs timed together per measurement (default 1). */
  batch?: number;
}

export interface PlanItem {
  configIndex: number;
  puzzleIndex: number;
  /** Round number: negative for warm-up rounds (−warmups..−1), then 0..repeats−1. */
  round: number;
}

export interface BenchmarkRecord extends PlanItem {
  sequence: number;
  warmup: boolean;
  /** Runs timed together for this measurement; `elapsedComputeMs` is their mean. */
  batch: number;
  algorithmId: string;
  algorithmVersion: string;
  puzzleId: string;
  puzzleLabel: string;
  clues: number;
  rating: string | null;
  status: SolverStatus;
  stopReason?: string;
  elapsedComputeMs: number;
  initMs: number | null;
  solveMs: number | null;
  validateMs: number | null;
  solutionsFound: number;
  metrics: MetricValues;
}

export interface BenchmarkEnvironment {
  runtime: string;
  platform: string;
  hardwareConcurrency: number | null;
  /** Smallest positive step observed from the clock used for timing. */
  timerResolutionMs: number;
  crossOriginIsolated: boolean | null;
  startedAt: string;
  /** Sudoku Lab version that produced the results. */
  software: string;
  /** Where the solvers ran, e.g. "TypeScript in a Web Worker". */
  backend: string;
}

/** Every run in execution order. */
export function benchmarkPlan(spec: BenchmarkSpec): PlanItem[] {
  const pairs: [number, number][] = [];
  for (let c = 0; c < spec.configs.length; c++) for (let p = 0; p < spec.puzzles.length; p++) pairs.push([c, p]);
  const rng = mulberry32(spec.seed);
  const out: PlanItem[] = [];
  for (let round = -spec.warmups; round < spec.repeats; round++) {
    const order = shuffle(pairs.slice(), rng);
    for (const [configIndex, puzzleIndex] of order) out.push({ configIndex, puzzleIndex, round });
  }
  return out;
}

const FINISHED: ReadonlySet<SolverStatus> = new Set(['solved', 'unsatisfiable', 'stalled']);

/**
 * One measurement: `batch` headless runs timed together, reported as their
 * mean. With a batch of 1 this is the solver's own compute time. A run that
 * does not finish ends the batch and is reported alone.
 */
export function measure(algo: AlgorithmDef, givens: Board, config: SolverConfig, batch: number, now: () => number): { result: SolverResult; batch: number } {
  if (batch <= 1) return { result: runHeadless(algo, givens, config, now), batch: 1 };
  const t0 = now();
  let last: SolverResult | null = null;
  for (let k = 0; k < batch; k++) {
    const r = runHeadless(algo, givens, config, now);
    if (!FINISHED.has(r.status)) return { result: r, batch: 1 };
    last = r;
  }
  const t1 = now();
  return { result: { ...last!, elapsedComputeMs: (t1 - t0) / batch, phases: undefined }, batch };
}

/** Number of givens in an 81-character puzzle string. */
export const clueCount = (givens: string): number => givens.split('').filter((ch) => ch >= '1' && ch <= '9').length;

export function toRecord(item: PlanItem, sequence: number, puzzle: BenchmarkPuzzle, r: SolverResult, batch = 1): BenchmarkRecord {
  return {
    ...item,
    sequence,
    warmup: item.round < 0,
    batch,
    algorithmId: r.algorithmId,
    algorithmVersion: r.algorithmVersion,
    puzzleId: puzzle.id,
    puzzleLabel: puzzle.label,
    clues: clueCount(puzzle.givens),
    rating: puzzle.rating ?? null,
    status: r.status,
    stopReason: r.stopReason,
    elapsedComputeMs: r.elapsedComputeMs,
    initMs: r.phases?.initMs ?? null,
    solveMs: r.phases?.solveMs ?? null,
    validateMs: r.phases?.validateMs ?? null,
    solutionsFound: r.solutionsFound,
    metrics: r.metrics,
  };
}

/** Type-7 quantile of sorted values (null when empty). */
export function quantile(sorted: readonly number[], q: number): number | null {
  if (!sorted.length) return null;
  const h = (sorted.length - 1) * q;
  const lo = Math.floor(h);
  const hi = Math.ceil(h);
  return sorted[lo] + (h - lo) * (sorted[hi] - sorted[lo]);
}

export interface SummaryRow {
  configIndex: number;
  algorithmId: string;
  /** Puzzle id, or null for the row pooling every puzzle. */
  puzzleId: string | null;
  puzzleLabel: string;
  n: number;
  completed: number;
  timeouts: number;
  errors: number;
  completionRate: number;
  timeoutRate: number;
  statuses: Partial<Record<SolverStatus, number>>;
  /** Over completed runs only (timeouts are censored). */
  medianMs: number | null;
  q1Ms: number | null;
  q3Ms: number | null;
  iqrMs: number | null;
  p90Ms: number | null;
  /** Median of each metric over completed runs (null when not applicable). */
  medianMetrics: Record<string, number | null>;
  /** Completed runs per second of compute time spent on them. */
  throughputPerS: number | null;
  /** The median measurement spans under two timer steps, so timings are not resolvable. */
  belowResolution: boolean;
}

function summarizeGroup(records: BenchmarkRecord[], configIndex: number, puzzleId: string | null, puzzleLabel: string, resolutionMs: number): SummaryRow {
  const statuses: Partial<Record<SolverStatus, number>> = {};
  for (const r of records) statuses[r.status] = (statuses[r.status] ?? 0) + 1;
  const done = records.filter((r) => FINISHED.has(r.status));
  const times = done.map((r) => r.elapsedComputeMs).sort((a, b) => a - b);
  const q1 = quantile(times, 0.25);
  const q3 = quantile(times, 0.75);
  const median = quantile(times, 0.5);
  const medianMetrics: Record<string, number | null> = {};
  const keys = new Set<string>();
  for (const r of done) for (const [k, v] of Object.entries(r.metrics)) if (v !== null) keys.add(k);
  for (const k of keys) {
    const vals = done.map((r) => r.metrics[k]).filter((v): v is number => v !== null && v !== undefined).sort((a, b) => a - b);
    medianMetrics[k] = quantile(vals, 0.5);
  }
  const n = records.length;
  const timeouts = statuses.timeout ?? 0;
  const spentMs = times.reduce((a, b) => a + b, 0);
  return {
    configIndex,
    algorithmId: records[0]?.algorithmId ?? '',
    puzzleId,
    puzzleLabel,
    n,
    completed: done.length,
    timeouts,
    errors: (statuses.error ?? 0) + (statuses.invalid ?? 0),
    completionRate: n ? done.length / n : 0,
    timeoutRate: n ? timeouts / n : 0,
    statuses,
    medianMs: median,
    q1Ms: q1,
    q3Ms: q3,
    iqrMs: q1 !== null && q3 !== null ? q3 - q1 : null,
    p90Ms: quantile(times, 0.9),
    medianMetrics,
    throughputPerS: spentMs > 0 ? done.length / (spentMs / 1000) : null,
    // A batched measurement spans `batch` runs, so its effective resolution is finer.
    belowResolution: median !== null && median * done.reduce((m, r) => Math.min(m, r.batch ?? 1), Infinity) < 2 * resolutionMs,
  };
}

/** One row per (configuration, puzzle) and one pooled row per configuration; warm-ups excluded. */
export function summarize(records: readonly BenchmarkRecord[], spec: BenchmarkSpec, resolutionMs: number): SummaryRow[] {
  const measured = records.filter((r) => !r.warmup);
  const rows: SummaryRow[] = [];
  for (let c = 0; c < spec.configs.length; c++) {
    const mine = measured.filter((r) => r.configIndex === c);
    if (!mine.length) continue;
    for (const p of spec.puzzles) {
      const group = mine.filter((r) => r.puzzleId === p.id);
      if (group.length) rows.push(summarizeGroup(group, c, p.id, p.label, resolutionMs));
    }
    rows.push(summarizeGroup(mine, c, null, 'All puzzles', resolutionMs));
  }
  return rows;
}

/** Smallest positive step of a clock, sampled a few thousand times. */
export function timerResolution(now: () => number, samples = 2000): number {
  let best = Number.POSITIVE_INFINITY;
  for (let s = 0; s < samples; s++) {
    const a = now();
    let b = now();
    let guard = 0;
    while (b === a && guard++ < 1_000_000) b = now();
    if (b > a && b - a < best) best = b - a;
  }
  return Number.isFinite(best) ? best : 0;
}

const csvCell = (v: unknown): string => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Raw records as CSV (one row per run, metrics as columns). */
export function recordsCsv(records: readonly BenchmarkRecord[], metricKeys: readonly string[]): string {
  const head = ['sequence', 'round', 'warmup', 'batch', 'config_index', 'algorithm_id', 'algorithm_version', 'puzzle_id', 'puzzle_label', 'clues', 'rating', 'status', 'stop_reason', 'elapsed_compute_ms', 'init_ms', 'solve_ms', 'validate_ms', 'solutions_found', ...metricKeys];
  const lines = [head.join(',')];
  for (const r of records)
    lines.push(
      [r.sequence, r.round, r.warmup, r.batch, r.configIndex, r.algorithmId, r.algorithmVersion, r.puzzleId, r.puzzleLabel, r.clues, r.rating, r.status, r.stopReason ?? '', r.elapsedComputeMs, r.initMs, r.solveMs, r.validateMs, r.solutionsFound, ...metricKeys.map((k) => r.metrics[k])]
        .map(csvCell)
        .join(','),
    );
  return lines.join('\n') + '\n';
}
