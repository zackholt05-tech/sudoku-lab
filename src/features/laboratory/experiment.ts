/**
 * Pure helpers for Laboratory experiments: lane configurations and their
 * validation, the shared budgets, how one playback position maps onto runs
 * of different lengths, and which metrics may be compared across lanes.
 */

import { ALGORITHM_BY_ID, defaultOptions } from '@/domain/solvers/registry';
import { resolveOptions } from '@/domain/solvers/run';
import { type Family, METRICS, type OptionValue, type SolverConfig, type SolverResult } from '@/domain/solvers/types';

export const MAX_LANES = 4;

/** One algorithm configuration in an experiment or benchmark. */
export interface LaneConfig {
  /** Stable identity for React keys; not part of the solver config. */
  key: number;
  algorithmId: string;
  options: Record<string, OptionValue>;
  seed: number;
}

export interface Budgets {
  /** Compute-time limit per run, milliseconds. */
  maxMs: number;
  /** Search-step limit per run. */
  maxNodes: number;
  /** Trace events kept per traced run. */
  maxTraceEvents: number;
}

export const DEFAULT_BUDGETS: Budgets = { maxMs: 10_000, maxNodes: 5_000_000, maxTraceEvents: 250_000 };

export const BUDGET_LIMITS = {
  maxMs: { min: 10, max: 600_000 },
  maxNodes: { min: 1, max: 1_000_000_000 },
  maxTraceEvents: { min: 0, max: 2_000_000 },
} as const;

export function newLane(algorithmId: string, key: number, seed = 1): LaneConfig {
  const a = ALGORITHM_BY_ID[algorithmId];
  return { key, algorithmId, options: a ? defaultOptions(a) : {}, seed };
}

export const DEFAULT_LANES: LaneConfig[] = [newLane('fc', 1), newLane('dlx', 2)];

/** Why a lane cannot run (unknown algorithm, invalid options or seed), or null. */
export function laneProblem(l: LaneConfig): string | null {
  const a = ALGORITHM_BY_ID[l.algorithmId];
  if (!a) return `Unknown algorithm “${l.algorithmId}”.`;
  if (!Number.isInteger(l.seed) || l.seed < 0 || l.seed > 0xffffffff) return 'The seed must be a whole number from 0 to 4294967295.';
  return resolveOptions(a, l.options).error;
}

export function budgetProblem(b: Budgets): string | null {
  for (const k of Object.keys(BUDGET_LIMITS) as (keyof Budgets)[]) {
    const { min, max } = BUDGET_LIMITS[k];
    const v = b[k];
    if (!Number.isInteger(v) || v < min || v > max) return `${BUDGET_TEXT[k]} must be a whole number from ${min.toLocaleString('en-US')} to ${max.toLocaleString('en-US')}.`;
  }
  return null;
}

export const BUDGET_TEXT: Record<keyof Budgets, string> = {
  maxMs: 'Time budget (ms)',
  maxNodes: 'Step budget',
  maxTraceEvents: 'Trace limit (events)',
};

export function toSolverConfig(l: LaneConfig, b: Budgets, traced: boolean): SolverConfig {
  const a = ALGORITHM_BY_ID[l.algorithmId];
  const options = a ? resolveOptions(a, l.options).options : l.options;
  return {
    algorithmId: l.algorithmId,
    options,
    seed: l.seed,
    budget: traced ? { maxMs: b.maxMs, maxNodes: b.maxNodes, maxTraceEvents: b.maxTraceEvents } : { maxMs: b.maxMs, maxNodes: b.maxNodes },
  };
}

/** Short label for a lane: algorithm name plus the options that differ from its defaults. */
export function laneLabel(l: LaneConfig): string {
  const a = ALGORITHM_BY_ID[l.algorithmId];
  if (!a) return l.algorithmId;
  const changed = a.options.filter((o) => l.options[o.key] !== undefined && l.options[o.key] !== o.default);
  if (!changed.length) return a.name;
  const parts = changed.map((o) => {
    const v = l.options[o.key];
    if (o.kind === 'choice') return o.choices.find((c) => c.value === v)?.label ?? String(v);
    if (o.kind === 'boolean') return `${o.label} ${v ? 'on' : 'off'}`;
    return `${o.label} ${String(v)}`;
  });
  return `${a.name} (${parts.join(', ')})`;
}

export type SyncMode = 'step' | 'progress';

/**
 * Positions (events applied) of every lane for one playback value. By step,
 * every lane shows the same event count, clamped to its own length. By
 * progress, the focused lane is at `pos` and the others at the same fraction
 * of their own trace.
 */
export function lanePositions(sync: SyncMode, pos: number, focus: number, recorded: readonly number[]): number[] {
  if (sync === 'step') return recorded.map((r) => Math.max(0, Math.min(pos, r)));
  const rf = recorded[focus] ?? 0;
  const frac = rf > 0 ? Math.max(0, Math.min(1, pos / rf)) : 1;
  return recorded.map((r, i) => (i === focus ? Math.min(pos, r) : Math.round(frac * r)));
}

/** The largest playback value: the longest trace by step, the focused trace by progress. */
export function scrubMax(sync: SyncMode, focus: number, recorded: readonly number[]): number {
  if (sync === 'step') return recorded.reduce((m, r) => Math.max(m, r), 0);
  return recorded[focus] ?? 0;
}

export interface ComparisonCell {
  value: number | null;
  /** False when this lane's family is outside the metric's comparable set while another lane's is in it. */
  comparable: boolean;
}

export interface ComparisonRow {
  key: string;
  label: string;
  description: string;
  cells: ComparisonCell[];
  /** True when every lane defines the metric and all families are comparable. */
  allComparable: boolean;
}

/**
 * Metric rows for side-by-side results. A metric appears when at least one
 * lane defines it. A value is marked not comparable when its family is not
 * in the metric's comparable set (e.g. search nodes of a CSP against
 * exact-cover row selections are different units of work).
 */
export function comparisonRows(results: readonly (Pick<SolverResult, 'metrics'> | null)[], families: readonly Family[]): ComparisonRow[] {
  const rows: ComparisonRow[] = [];
  for (const m of METRICS) {
    const values = results.map((r) => (r ? (r.metrics[m.key] ?? null) : null));
    if (values.every((v) => v === null)) continue;
    const cells = values.map((value, i) => ({ value, comparable: m.comparableAcross.includes(families[i]) }));
    rows.push({ key: m.key, label: m.label, description: m.description, cells, allComparable: cells.every((c) => c.value !== null && c.comparable) });
  }
  return rows;
}
