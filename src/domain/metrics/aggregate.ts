/**
 * Cross-session aggregation (`metrics-1`). Inputs are stored session records
 * with their per-session metrics; outputs always carry their sample size so
 * the UI can show denominators and suppress estimates that are too small.
 */

import { BOXES, CELLS, COLS, ROWS } from '../sudoku/core';
import type { DifficultyLabel } from '../sudoku/puzzle';
import type { SessionRecord } from '../sessions/session';
import { isAssisted } from '../sessions/session';
import { comparisonEligibility } from './eligibility';
import type { SessionMetrics } from './session-metrics';
import { type Describe, describe, median } from './stats';

export interface HistoryEntry {
  record: SessionRecord;
  /** Null when the session could not be replayed (shown as unreadable, never guessed). */
  metrics: SessionMetrics | null;
}

/** Below this many results an estimate is labeled exploratory. */
export const SMALL_N = 10;

export interface HistoryFilter {
  from?: string; // inclusive ISO date (YYYY-MM-DD), by session start
  to?: string; // inclusive ISO date
  labels?: readonly (DifficultyLabel | 'unrated')[];
  ratingVersion?: string;
  clues?: readonly [number, number];
  technique?: string; // hardest technique id
  attempt?: 'first' | 'repeat' | 'all';
  assistance?: 'unassisted' | 'assisted' | 'all';
  statuses?: readonly SessionRecord['status'][];
  origins?: readonly SessionRecord['puzzle']['origin'][];
}

export function applyFilter(entries: readonly HistoryEntry[], f: HistoryFilter): HistoryEntry[] {
  return entries.filter(({ record: r }) => {
    const day = r.createdAt.slice(0, 10);
    if (f.from && day < f.from) return false;
    if (f.to && day > f.to) return false;
    const label = r.puzzle.rating?.label ?? 'unrated';
    if (f.labels?.length && !f.labels.includes(label)) return false;
    if (f.ratingVersion && r.puzzle.rating?.version !== f.ratingVersion) return false;
    if (f.clues && (r.puzzle.clueCount < f.clues[0] || r.puzzle.clueCount > f.clues[1])) return false;
    if (f.technique && r.puzzle.rating?.hardestTechnique !== f.technique) return false;
    if (f.attempt === 'first' && r.attempt !== 1) return false;
    if (f.attempt === 'repeat' && r.attempt === 1) return false;
    if (f.assistance === 'unassisted' && isAssisted(r)) return false;
    if (f.assistance === 'assisted' && !isAssisted(r)) return false;
    if (f.statuses?.length && !f.statuses.includes(r.status)) return false;
    if (f.origins?.length && !f.origins.includes(r.puzzle.origin)) return false;
    return true;
  });
}

/** Eligible completions grouped by cohort, oldest first. */
export function cohorts(entries: readonly HistoryEntry[]): Map<string, { label: DifficultyLabel; entries: HistoryEntry[] }> {
  const out = new Map<string, { label: DifficultyLabel; entries: HistoryEntry[] }>();
  for (const e of entries) {
    const el = comparisonEligibility(e.record);
    if (!el.eligible) continue;
    const g = out.get(el.cohort) ?? { label: el.label, entries: [] };
    g.entries.push(e);
    out.set(el.cohort, g);
  }
  for (const g of out.values()) g.entries.sort((a, b) => completedAt(a).localeCompare(completedAt(b)));
  return out;
}

export const completedAt = (e: HistoryEntry): string => e.record.updatedAt;
export const solveMs = (e: HistoryEntry): number => e.record.elapsedActiveMs;

export interface PersonalRecord {
  bestMs: number;
  /** Every session tied at the best time. */
  sessionIds: string[];
  n: number;
}

export function personalRecord(cohort: readonly HistoryEntry[]): PersonalRecord | null {
  if (!cohort.length) return null;
  const best = Math.min(...cohort.map(solveMs));
  return { bestMs: best, sessionIds: cohort.filter((e) => solveMs(e) === best).map((e) => e.record.id), n: cohort.length };
}

/**
 * Personal percentile of `ms` against prior results (the current result is
 * not part of `reference`): 100 × (slower + ½ × equal) / N. Higher = faster.
 */
export function personalPercentile(ms: number, reference: readonly number[]): { percentile: number; n: number } | null {
  if (!reference.length) return null;
  let slower = 0;
  let equal = 0;
  for (const r of reference) {
    if (r > ms) slower++;
    else if (r === ms) equal++;
  }
  return { percentile: (100 * (slower + 0.5 * equal)) / reference.length, n: reference.length };
}

/** Rolling median and mean over the last `window` results at each point (shorter at the start). */
export function rolling(values: readonly number[], window: number): { median: number; mean: number; n: number }[] {
  return values.map((_, i) => {
    const slice = values.slice(Math.max(0, i - window + 1), i + 1);
    return { median: median(slice)!, mean: slice.reduce((a, b) => a + b, 0) / slice.length, n: slice.length };
  });
}

export interface WindowChange {
  recent: Describe;
  prior: Describe;
  /** Relative change of the median (negative = faster). */
  medianChange: number;
}

/** Compare the last N results with the N before them; null without 2N results. */
export function windowChange(values: readonly number[], n: number): WindowChange | null {
  if (values.length < 2 * n || n < 1) return null;
  const recent = describe(values.slice(-n))!;
  const prior = describe(values.slice(-2 * n, -n))!;
  return { recent, prior, medianChange: (recent.median - prior.median) / prior.median };
}

// ------------------------------------------------------------------ spatial

export type CellMeasure = 'latency' | 'order' | 'actions' | 'errors';

export interface CellAggregate {
  /** Null where the cell was never eligible or has no observations. */
  value: number | null;
  /** Sessions in which the cell was eligible (the opportunity count). */
  opportunities: number;
  /** Observations behind the value (placements, sessions with an order, …). */
  observations: number;
}

/**
 * Per-cell aggregates across sessions:
 * - latency: median player-placement latency (ms) over all placements at the cell;
 * - order: median first-fill order, normalized per session to 0..1 by the
 *   number of cells that session filled;
 * - actions: player placements + erasures per opportunity;
 * - errors: mistakes per opportunity.
 */
export function cellAggregates(entries: readonly HistoryEntry[], measure: CellMeasure): CellAggregate[] {
  const withMetrics = entries.filter((e): e is HistoryEntry & { metrics: SessionMetrics } => e.metrics !== null);
  return Array.from({ length: CELLS }, (_, i) => {
    let opportunities = 0;
    const samples: number[] = [];
    let total = 0;
    for (const { metrics: m } of withMetrics) {
      if (!m.cells.eligible[i]) continue;
      opportunities++;
      if (measure === 'latency') samples.push(...m.cells.latencies[i]);
      else if (measure === 'order') {
        const o = m.cells.firstOrder[i];
        const filled = m.cells.firstOrder.filter((x) => x !== null).length;
        if (o !== null && filled > 1) samples.push((o - 1) / (filled - 1));
      } else if (measure === 'actions') total += m.cells.placements[i] + m.cells.erasures[i];
      else total += m.cells.mistakes[i];
    }
    if (!opportunities) return { value: null, opportunities: 0, observations: 0 };
    if (measure === 'latency' || measure === 'order') return { value: median(samples), opportunities, observations: samples.length };
    return { value: total / opportunities, opportunities, observations: total };
  });
}

export interface RegionAggregate {
  kind: 'row' | 'col' | 'box';
  index: number;
  placements: number;
  mistakes: number;
  opportunities: number;
  /** Median placement latency over the region's cells, or null. */
  medianLatencyMs: number | null;
  /** Mistakes per player placement in the region, or null without placements. */
  mistakeRate: number | null;
}

export function regionAggregates(entries: readonly HistoryEntry[]): RegionAggregate[] {
  const ms = entries.map((e) => e.metrics).filter((m): m is SessionMetrics => m !== null);
  const groups: [RegionAggregate['kind'], readonly (readonly number[])[]][] = [
    ['row', ROWS],
    ['col', COLS],
    ['box', BOXES],
  ];
  const out: RegionAggregate[] = [];
  for (const [kind, units] of groups) {
    units.forEach((cells, index) => {
      let placements = 0;
      let mistakes = 0;
      let opportunities = 0;
      const lat: number[] = [];
      for (const m of ms) {
        for (const c of cells) {
          if (!m.cells.eligible[c]) continue;
          opportunities++;
          placements += m.cells.placements[c];
          mistakes += m.cells.mistakes[c];
          lat.push(...m.cells.latencies[c]);
        }
      }
      out.push({ kind, index, placements, mistakes, opportunities, medianLatencyMs: median(lat), mistakeRate: placements ? mistakes / placements : null });
    });
  }
  return out;
}
