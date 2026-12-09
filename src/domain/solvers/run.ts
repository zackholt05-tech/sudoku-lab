/**
 * Running a Laboratory solver: input validation, option resolution, budgets,
 * timing, solution validation and result assembly.
 *
 * Solvers are explicit-stack state machines that advance a bounded number of
 * steps per call, so one algorithm can run
 * - headless: to completion in one synchronous loop with no trace and no
 *   yields, checking budgets every few steps and timing initialization,
 *   search and validation separately (benchmarks; yields would contaminate
 *   timings); or
 * - sliced: yielding to the event loop every few milliseconds so a worker
 *   can report progress and honour a stop request. Only time spent inside the
 *   solver is counted, and a stopped run keeps its trace up to the stop.
 * Recording a trace never changes a solver's decisions or random draws.
 */

import { CELLS, type Board, conflictCells, encodeBoard, isValidSolution } from '../sudoku/core';
import { sha256Hex } from '../sudoku/sha256';
import type { Trace } from './trace';
import { type Family, type OptionValue, type SolverConfig, type SolverResult, type SolverStatus, type StopReason, metricRecord } from './types';

/** What a solver reports when its search ends on its own. */
export interface Outcome {
  status: 'solved' | 'unsatisfiable' | 'stalled';
  message?: string;
  solution?: number[];
  solutionsFound: number;
}

export interface SolverRun {
  /** Advance up to `steps` units of work; returns true once the search has ended. */
  advance(steps: number): boolean;
  /** Work counted against `budget.maxNodes` (value trials, selections, decisions or deductions). */
  readonly work: number;
  readonly depth: number;
  /** Final outcome; only meaningful after `advance` returned true. */
  outcome(): Outcome;
  /** Solutions found so far (also meaningful after a stop). */
  readonly solutionsFound: number;
  metrics(): Partial<Record<string, number>>;
  /** The trace so far (only when created with trace options). */
  trace(): Trace | undefined;
}

export interface TraceOptions {
  maxEvents: number;
}

export type OptionDef =
  | { key: string; label: string; kind: 'choice'; choices: readonly { value: string; label: string }[]; default: string; help?: string }
  | { key: string; label: string; kind: 'number'; min: number; max: number; default: number; help?: string }
  | { key: string; label: string; kind: 'boolean'; default: boolean; help?: string };

export interface AlgorithmDef {
  id: string;
  name: string;
  family: Family;
  version: string;
  summary: string;
  /** Exact solvers explore the whole space within their budget; logic may stall. */
  complete: boolean;
  options: readonly OptionDef[];
  /** Explains why a resolved option combination is not allowed, or null when it is valid. */
  invalidReason?(options: Record<string, OptionValue>): string | null;
  /** Build a run for valid givens and resolved options. */
  create(givens: Board, config: SolverConfig, trace: TraceOptions | null): SolverRun;
}

export const puzzleIdOf = (givens: Board): string => `p-${sha256Hex(encodeBoard(givens)).slice(0, 16)}`;

/** Reject malformed or self-contradictory givens before any search. */
export function checkGivens(givens: Board): string | null {
  if (givens.length !== CELLS) return `Expected 81 cells, got ${givens.length}.`;
  for (let i = 0; i < CELLS; i++) {
    const v = givens[i];
    if (!Number.isInteger(v) || v < 0 || v > 9) return `Cell ${i + 1} holds ${String(v)}, which is not a digit.`;
  }
  const dup = conflictCells(givens);
  if (dup.size) return `The givens repeat a digit in a row, column or box (${dup.size} cells involved).`;
  return null;
}

/** Fill every option with its default and reject unknown or out-of-range values. */
export function resolveOptions(algo: AlgorithmDef, options: Record<string, OptionValue>): { options: Record<string, OptionValue>; error: string | null } {
  const out: Record<string, OptionValue> = {};
  for (const k of Object.keys(options)) if (!algo.options.some((d) => d.key === k)) return { options: out, error: `Unknown option "${k}" for ${algo.name}.` };
  for (const def of algo.options) {
    const v = options[def.key] ?? def.default;
    if (def.kind === 'choice' && !def.choices.some((c) => c.value === v)) return { options: out, error: `${def.label}: "${String(v)}" is not an option.` };
    if (def.kind === 'number' && (typeof v !== 'number' || !Number.isInteger(v) || v < def.min || v > def.max))
      return { options: out, error: `${def.label} must be a whole number from ${def.min} to ${def.max}.` };
    if (def.kind === 'boolean' && typeof v !== 'boolean') return { options: out, error: `${def.label} must be on or off.` };
    out[def.key] = v;
  }
  return { options: out, error: algo.invalidReason?.(out) ?? null };
}

interface Finish {
  status: SolverStatus;
  stopReason?: StopReason;
  message?: string;
  computeMs: number;
  phases?: SolverResult['phases'];
}

function assemble(algo: AlgorithmDef, givens: Board, config: SolverConfig, run: SolverRun | null, f: Finish): SolverResult {
  const out = f.status === 'timeout' || f.status === 'cancelled' || !run ? null : run.outcome();
  const result: SolverResult = {
    status: f.status,
    solutionsFound: run ? (out?.solutionsFound ?? run.solutionsFound) : 0,
    elapsedComputeMs: f.computeMs,
    metrics: metricRecord(run ? run.metrics() : {}),
    algorithmId: algo.id,
    algorithmVersion: algo.version,
    puzzleId: puzzleIdOf(givens),
    config,
  };
  if (f.stopReason) result.stopReason = f.stopReason;
  if (f.phases) result.phases = f.phases;
  const message = f.message ?? out?.message;
  if (message) result.message = message;
  if (f.status === 'solved' && out?.solution) result.solution = out.solution;
  return result;
}

/** A finished search's status, after validating any claimed solution. */
function settle(run: SolverRun, givens: Board): { status: SolverStatus; message?: string } {
  const out = run.outcome();
  if (out.status === 'solved' && !(out.solution && isValidSolution(out.solution, givens)))
    return { status: 'error', message: 'The solver reported a solution that fails validation, so it is not shown as solved.' };
  return { status: out.status };
}

interface Prepared {
  config: SolverConfig;
  error: SolverResult | null;
}

function prepare(algo: AlgorithmDef, givens: Board, config: SolverConfig): Prepared {
  const bad = checkGivens(givens);
  if (bad) return { config, error: assemble(algo, givens, config, null, { status: 'invalid', message: bad, computeMs: 0 }) };
  const { options, error } = resolveOptions(algo, config.options);
  const cfg: SolverConfig = { ...config, options };
  if (error) return { config: cfg, error: assemble(algo, givens, cfg, null, { status: 'invalid', message: error, computeMs: 0 }) };
  return { config: cfg, error: null };
}

const nowMs = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** Steps per budget check in headless runs (keeps clock reads off the hot path). */
const HEADLESS_CHUNK = 256;

/** Run to completion synchronously with no trace and no yields (benchmarks, tests). */
export function runHeadless(algo: AlgorithmDef, givens: Board, config: SolverConfig, now: () => number = nowMs): SolverResult {
  const p = prepare(algo, givens, config);
  if (p.error) return p.error;
  const t0 = now();
  let run: SolverRun;
  try {
    run = algo.create(givens, p.config, null);
  } catch (e) {
    return assemble(algo, givens, p.config, null, { status: 'error', message: e instanceof Error ? e.message : String(e), computeMs: now() - t0 });
  }
  const t1 = now();
  const maxNodes = p.config.budget.maxNodes ?? Number.POSITIVE_INFINITY;
  let stop: StopReason | undefined;
  for (;;) {
    if (run.advance(Math.max(1, Math.min(HEADLESS_CHUNK, maxNodes - run.work)))) break;
    if (run.work >= maxNodes) stop = 'nodes';
    else if (now() - t1 > p.config.budget.maxMs) stop = 'time';
    if (stop) break;
  }
  const t2 = now();
  const s = stop ? { status: 'timeout' as const } : settle(run, givens);
  const t3 = now();
  return assemble(algo, givens, p.config, run, {
    status: s.status,
    stopReason: stop,
    message: 'message' in s ? s.message : undefined,
    computeMs: t3 - t0,
    phases: { initMs: t1 - t0, solveMs: t2 - t1, validateMs: t3 - t2 },
  });
}

export interface SlicedOptions {
  /** Record a trace with at most this many events. */
  trace: TraceOptions | null;
  /** Polled between slices; true stops the run with status "cancelled". */
  stopRequested?: () => boolean;
  onProgress?: (p: { work: number; depth: number; computeMs: number; solutionsFound: number }) => void;
  sliceMs?: number;
  now?: () => number;
  /** Yield to the event loop between slices (injectable for tests). */
  pause?: () => Promise<void>;
}

const defaultPause = () => new Promise<void>((r) => setTimeout(r, 0));

/**
 * Run in slices of a few milliseconds, yielding between them. Only time
 * inside slices is counted. A stopped run keeps its trace up to the stop.
 */
export async function runSliced(algo: AlgorithmDef, givens: Board, config: SolverConfig, opts: SlicedOptions): Promise<{ result: SolverResult; trace?: Trace }> {
  const now = opts.now ?? nowMs;
  const pause = opts.pause ?? defaultPause;
  const sliceMs = opts.sliceMs ?? 12;
  const p = prepare(algo, givens, config);
  if (p.error) return { result: p.error };
  const t0 = now();
  let run: SolverRun;
  try {
    run = algo.create(givens, p.config, opts.trace);
  } catch (e) {
    return { result: assemble(algo, givens, p.config, null, { status: 'error', message: e instanceof Error ? e.message : String(e), computeMs: now() - t0 }) };
  }
  let compute = now() - t0;
  const maxNodes = p.config.budget.maxNodes ?? Number.POSITIVE_INFINITY;
  let stop: StopReason | undefined;
  let done = false;
  while (!done && !stop) {
    const s0 = now();
    for (;;) {
      done = run.advance(Math.max(1, Math.min(32, maxNodes - run.work)));
      if (done) break;
      if (run.work >= maxNodes) stop = 'nodes';
      else if (compute + (now() - s0) > p.config.budget.maxMs) stop = 'time';
      if (stop || now() - s0 >= sliceMs) break;
    }
    compute += now() - s0;
    if (done || stop) break;
    opts.onProgress?.({ work: run.work, depth: run.depth, computeMs: compute, solutionsFound: run.solutionsFound });
    await pause();
    if (opts.stopRequested?.()) stop = 'cancelled';
  }
  const v0 = now();
  const s = stop ? { status: stop === 'cancelled' ? ('cancelled' as const) : ('timeout' as const) } : settle(run, givens);
  compute += now() - v0;
  const result = assemble(algo, givens, p.config, run, { status: s.status, stopReason: stop, message: 'message' in s ? s.message : undefined, computeMs: compute });
  return { result, trace: run.trace() };
}
