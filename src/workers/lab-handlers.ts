/**
 * Laboratory worker handlers: traced experiment runs and headless benchmarks.
 *
 * `solve` runs in slices so a stop request returns the trace so far with
 * status "cancelled"; it also indexes the trace for jumps and builds the
 * bounded search tree here, off the main thread. `benchmark` runs each solve
 * to completion with no yields inside a run (yields would be timed) and
 * yields between runs to report progress and honour stop and cancel.
 */

import { type BenchmarkEnvironment, type BenchmarkRecord, benchmarkPlan, measure, timerResolution, toRecord } from '@/domain/solvers/benchmark';
import { ALGORITHM_BY_ID } from '@/domain/solvers/registry';
import { runSliced } from '@/domain/solvers/run';
import { BenchmarkSpecSchema, SolveRequestSchema } from '@/domain/solvers/schemas';
import { type Trace, type TraceIndex, indexTrace } from '@/domain/solvers/trace';
import { type SearchTree, buildSearchTree } from '@/domain/solvers/tree';
import type { SolverResult } from '@/domain/solvers/types';
import { decodeBoard } from '@/domain/sudoku/core';
import { CancelledError, type HandlerContext } from './protocol';

const tick = () => new Promise<void>((r) => setTimeout(r, 0));
const now = () => performance.now();

export interface SolveResponse {
  result: SolverResult;
  trace?: Trace;
  index?: TraceIndex;
  tree?: SearchTree;
}

export interface BenchmarkResponse {
  records: BenchmarkRecord[];
  environment: BenchmarkEnvironment;
  /** True when a stop request ended the benchmark before every run finished. */
  stopped: boolean;
  plannedRuns: number;
}

let cachedResolution: number | null = null;

export function environment(): BenchmarkEnvironment {
  cachedResolution ??= timerResolution(now);
  const nav = (globalThis as { navigator?: Navigator }).navigator;
  const proc = (globalThis as { process?: { version?: string; platform?: string } }).process;
  return {
    runtime: nav?.userAgent ?? `Node ${proc?.version ?? '?'}`,
    platform: (nav as { userAgentData?: { platform?: string } } | undefined)?.userAgentData?.platform ?? nav?.platform ?? proc?.platform ?? 'unknown',
    hardwareConcurrency: nav?.hardwareConcurrency ?? null,
    timerResolutionMs: cachedResolution,
    crossOriginIsolated: (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated ?? null,
    startedAt: new Date().toISOString(),
    software: `Sudoku Lab ${process.env.APP_VERSION ?? 'dev'}`,
    backend: nav ? 'TypeScript in a Web Worker' : 'TypeScript in Node',
  };
}

function algo(id: string) {
  const a = ALGORITHM_BY_ID[id];
  if (!a) throw new Error(`Unknown algorithm "${id}".`);
  return a;
}

export const labHandlers = {
  async solve(payload: unknown, ctx: HandlerContext): Promise<SolveResponse> {
    const req = SolveRequestSchema.parse(payload);
    const a = algo(req.config.algorithmId);
    const { result, trace } = await runSliced(a, decodeBoard(req.givens), req.config, {
      trace: req.trace ? { maxEvents: req.config.budget.maxTraceEvents ?? 250_000 } : null,
      stopRequested: () => {
        if (ctx.cancelled()) throw new CancelledError();
        return ctx.stopRequested();
      },
      onProgress: (p) => ctx.progress({ done: p.work, label: `${p.work.toLocaleString('en-US')} steps · depth ${p.depth}` }),
    });
    if (!trace) return { result };
    return { result, trace, index: indexTrace(trace), tree: buildSearchTree(trace, req.treeNodes ?? 1500) };
  },

  async benchmark(payload: unknown, ctx: HandlerContext): Promise<BenchmarkResponse> {
    const spec = BenchmarkSpecSchema.parse(payload);
    for (const c of spec.configs) algo(c.algorithmId);
    const env = environment();
    const plan = benchmarkPlan(spec);
    const boards = spec.puzzles.map((p) => decodeBoard(p.givens));
    const records: BenchmarkRecord[] = [];
    for (let i = 0; i < plan.length; i++) {
      await tick();
      if (ctx.cancelled()) throw new CancelledError();
      if (ctx.stopRequested()) return { records, environment: env, stopped: true, plannedRuns: plan.length };
      const item = plan[i];
      const config = spec.configs[item.configIndex];
      const m = measure(algo(config.algorithmId), boards[item.puzzleIndex], config, spec.batch ?? 1, now);
      records.push(toRecord(item, i, spec.puzzles[item.puzzleIndex], m.result, m.batch));
      ctx.progress({ done: i + 1, total: plan.length, label: `${config.algorithmId} · ${spec.puzzles[item.puzzleIndex].label}${item.round < 0 ? ' (warm-up)' : ''}` });
    }
    return { records, environment: env, stopped: false, plannedRuns: plan.length };
  },

  environment(): BenchmarkEnvironment {
    return environment();
  },
};

export type LabHandlers = typeof labHandlers;
