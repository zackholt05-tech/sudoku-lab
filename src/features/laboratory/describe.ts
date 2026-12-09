/**
 * Plain-language descriptions of solver trace events, statuses and
 * at-step counters for the Laboratory, plus the trace and result exports.
 * Everything here reads a recorded trace; nothing re-runs a solver. The one
 * derived view, a deduction's evidence, re-applies the deterministic
 * deduction engine to the replayed state the deduction was made from.
 */

import { CONTRADICTION } from '@/domain/solvers/csp';
import { describeColumn } from '@/domain/solvers/exact-cover';
import type { AlgorithmDef } from '@/domain/solvers/run';
import { EV, EVENT_NAMES, REMOVAL, REC, type DecodedEvent, type Trace, TraceCursor, eventAt } from '@/domain/solvers/trace';
import { METRICS, type SolverResult, type SolverStatus } from '@/domain/solvers/types';
import { nextDeduction } from '@/domain/deductions/engine';
import { TECHNIQUE_BY_ID, type Deduction, type TechniqueId } from '@/domain/deductions/types';
import { techniquesUpTo } from '@/domain/solvers/logic';
import { cellLabel, maskDigits } from '@/domain/sudoku/core';
import { toCsv } from '@/lib/download';

export const STATUS_TEXT: Record<SolverStatus, string> = {
  solved: 'Solved',
  unsatisfiable: 'No solution',
  stalled: 'Stalled',
  timeout: 'Budget reached',
  cancelled: 'Stopped',
  invalid: 'Invalid input',
  error: 'Error',
};

export const STATUS_TONE: Record<SolverStatus, 'ok' | 'warn' | 'err' | 'neutral'> = {
  solved: 'ok',
  unsatisfiable: 'neutral',
  stalled: 'warn',
  timeout: 'warn',
  cancelled: 'warn',
  invalid: 'err',
  error: 'err',
};

/** One-sentence explanation of a final status. */
export function statusDetail(r: SolverResult): string {
  switch (r.status) {
    case 'solved':
      return r.message ?? 'Found a solution and verified it against the givens and every unit.';
    case 'timeout':
      return r.stopReason === 'nodes'
        ? `Stopped at the step budget (${r.config.budget.maxNodes?.toLocaleString('en-US')} steps) before finishing. This says nothing about whether a solution exists.`
        : `Stopped at the time budget (${r.config.budget.maxMs.toLocaleString('en-US')} ms of compute) before finishing. This says nothing about whether a solution exists.`;
    case 'cancelled':
      return 'Stopped on request. The trace up to the stop is kept; the search did not finish.';
    default:
      return r.message ?? STATUS_TEXT[r.status];
  }
}

const digits = (mask: number) => maskDigits(mask).join(' ');
const at = (cell: number) => (cell >= 0 ? cellLabel(cell) : '—');

function word(trace: Trace, i: number): string {
  return trace.dictionary[i] ?? '';
}

/** Describe one event in words. */
export function describeEvent(trace: Trace, e: DecodedEvent, family: AlgorithmDef['family']): string {
  switch (e.kind) {
    case EV.selectVariable:
      if (family === 'exact-cover') return `Choose column “${describeColumn(e.aux1)}” (${e.aux2} row${e.aux2 === 1 ? '' : 's'} left)`;
      return `Choose ${at(e.cell)} (${e.aux1} option${e.aux1 === 1 ? '' : 's'}${e.value ? `: ${digits(e.value)}` : ''})`;
    case EV.tryValue:
      return `Try ${e.value} in ${at(e.cell)}`;
    case EV.assign:
      return `Place ${e.value} in ${at(e.cell)}`;
    case EV.unassign:
      return `Take ${e.value} back out of ${at(e.cell)}`;
    case EV.removeCandidate: {
      const what = `Remove ${digits(e.value)} from ${at(e.cell)}`;
      if (e.aux1 === REMOVAL.forwardCheck) return `${what} (forward check from ${at(e.aux2)})`;
      if (e.aux1 === REMOVAL.arcConsistency) return `${what} (arc consistency: ${at(e.aux2)} can only be ${digits(e.value)})`;
      if (e.aux1 === REMOVAL.sat) return `${what} (variable set false)`;
      return `${what} (deduction)`;
    }
    case EV.restoreCandidate:
      return `Restore ${digits(e.value)} to ${at(e.cell)}`;
    case EV.propagate:
      return `Propagate from ${at(e.cell)}`;
    case EV.contradiction:
      if (family === 'exact-cover') return `Dead end: column “${describeColumn(e.aux1)}” has no rows left`;
      if (family === 'sat') return `Conflict: clause ${e.aux1} is false under the current assignment`;
      if (family === 'logic' || (family === 'hybrid' && e.depth === 0)) return `Contradiction${e.cell >= 0 ? ` at ${at(e.cell)}` : ''}: no solution can exist`;
      if (e.aux1 === CONTRADICTION.conflict) return `${e.value} in ${at(e.cell)} repeats the ${e.value} at ${at(e.aux2)}`;
      if (e.aux1 === CONTRADICTION.rootWipeout) return `${at(e.cell)} has no digit left before any decision`;
      return `${at(e.cell)} has no digit left after placing ${e.value} in ${at(e.aux2)}`;
    case EV.backtrack:
      return family === 'sat' ? `Backtrack: flip the decision at level ${e.depth}` : `Backtrack to depth ${e.depth}`;
    case EV.logicalDeduction: {
      const id = word(trace, e.aux1) as TechniqueId;
      const name = TECHNIQUE_BY_ID[id]?.name ?? id;
      return `${name}: ${word(trace, e.aux2)}`;
    }
    case EV.exactCoverSelect:
      return `Select row “${at(e.cell)} is ${e.value}”`;
    case EV.exactCoverDeselect:
      return `Deselect row “${at(e.cell)} is ${e.value}”`;
    case EV.satDecision:
      return `Decide: ${at(e.cell)} ${e.aux1 ? 'is' : 'is not'} ${e.value}`;
    case EV.satPropagate:
      return `Unit propagation: ${at(e.cell)} ${e.aux1 ? 'is' : 'is not'} ${e.value}`;
    case EV.solution:
      return `Solution ${e.value} found`;
    case EV.stop:
      return 'Search ended';
  }
  return EVENT_NAMES[e.kind as keyof typeof EVENT_NAMES] ?? 'Event';
}

export type EventTone = 'decision' | 'place' | 'undo' | 'prune' | 'fail' | 'note' | 'done';

export function eventTone(kind: number): EventTone {
  switch (kind) {
    case EV.selectVariable:
    case EV.tryValue:
    case EV.satDecision:
    case EV.exactCoverSelect:
      return 'decision';
    case EV.assign:
    case EV.satPropagate:
      return 'place';
    case EV.unassign:
    case EV.restoreCandidate:
    case EV.backtrack:
    case EV.exactCoverDeselect:
      return 'undo';
    case EV.removeCandidate:
    case EV.logicalDeduction:
      return 'prune';
    case EV.contradiction:
      return 'fail';
    case EV.solution:
    case EV.stop:
      return 'done';
    default:
      return 'note';
  }
}

/** Board state after `position` events (replays from the nearest checkpoint). */
export function snapshotAt(trace: Trace, position: number): { values: Uint8Array; display: number[] } {
  const c = new TraceCursor(trace);
  c.seek(position);
  return { values: c.values.slice(), display: c.displayDomains() };
}

/**
 * The deduction behind the `logical_deduction` event at index `e`, with its
 * evidence cells, eliminations and placements. The trace stores only the
 * technique and explanation; the engine is deterministic, so applying it to
 * the replayed state before the event (with the run's technique limit)
 * yields the same deduction. Returns null when the event is not a deduction,
 * the state is not maintained, or the re-derived technique does not match.
 */
export function deductionAt(trace: Trace, e: number, maxTier: number): Deduction | null {
  if (e < 0 || e >= trace.recorded || trace.domainMode !== 'maintained') return null;
  const ev = eventAt(trace, e);
  if (ev.kind !== EV.logicalDeduction) return null;
  const c = new TraceCursor(trace);
  c.seek(e);
  const d = nextDeduction({ values: Array.from(c.values), masks: Array.from(c.domains) }, { techniques: techniquesUpTo(maxTier), skipHash: true });
  return d && d.technique === trace.dictionary[ev.aux1] ? d : null;
}

/** Number of indexed events before `position` (events [0, position) have happened). */
export function countBefore(list: Int32Array, position: number): number {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid] < position) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** The last event of one of `kinds` strictly before `position`, scanning back at most `limit` events. */
export function lastEventOf(trace: Trace, position: number, kinds: readonly number[], limit = 50_000): DecodedEvent | null {
  const end = Math.min(position, trace.recorded);
  for (let i = end - 1; i >= Math.max(0, end - limit); i--) if (kinds.includes(trace.events[i * REC])) return eventAt(trace, i);
  return null;
}

/** Metric keys a result defines (non-null), in registry order. */
export function definedMetrics(r: SolverResult): string[] {
  return METRICS.filter((m) => r.metrics[m.key] !== null && r.metrics[m.key] !== undefined).map((m) => m.key);
}

/** Every recorded event as CSV, with its description. */
export function traceCsv(trace: Trace, family: AlgorithmDef['family']): string {
  const rows = [];
  for (let i = 0; i < trace.recorded; i++) {
    const e = eventAt(trace, i);
    rows.push({ index: i, kind: e.name, depth: e.depth, cell: e.cell >= 0 ? cellLabel(e.cell) : '', value: e.value, aux1: e.aux1, aux2: e.aux2, description: describeEvent(trace, e, family) });
  }
  return toCsv(rows);
}

/** A run's result and trace summary as JSON (events are exported separately as CSV). */
export function resultJson(r: SolverResult, trace: Trace | undefined, givens: string, extra: Record<string, unknown>) {
  return {
    kind: 'sudoku-lab-solver-run',
    givens,
    result: r,
    trace: trace
      ? { version: trace.version, domainMode: trace.domainMode, recordedEvents: trace.recorded, totalEvents: trace.total, truncated: trace.truncated, checkpoints: trace.checkpoints.length }
      : null,
    timingNote: trace ? 'Compute time includes trace recording; use the Benchmark tab for timing comparisons.' : 'Headless run.',
    ...extra,
  };
}
