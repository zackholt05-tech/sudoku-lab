/**
 * Pure derivations for the Analytics module: UI filter → history filter,
 * per-cohort overview rows, aggregate accuracy and exports. Every value is
 * computed from stored sessions; nothing is estimated when data is missing.
 */

import {
  type HistoryEntry,
  type HistoryFilter,
  type PersonalRecord,
  type WindowChange,
  cohorts,
  personalRecord,
  rolling,
  solveMs,
  windowChange,
} from '@/domain/metrics/aggregate';
import { comparisonEligibility } from '@/domain/metrics/eligibility';
import { METRICS_VERSION } from '@/domain/metrics/session-metrics';
import { type Describe, describe } from '@/domain/metrics/stats';
import { isAssisted } from '@/domain/sessions/session';
import type { DifficultyLabel } from '@/domain/sudoku/puzzle';

export type RangePreset = 'all' | '7' | '30' | '90';

export interface AnalyticsFilter {
  range: RangePreset;
  labels: (DifficultyLabel | 'unrated')[];
  ratingVersion: string;
  clueMin: number | null;
  clueMax: number | null;
  technique: string;
  attempt: 'first' | 'repeat' | 'all';
  assistance: 'unassisted' | 'assisted' | 'all';
  status: 'completed' | 'abandoned' | 'active' | 'all';
}

export const DEFAULT_FILTER: AnalyticsFilter = {
  range: 'all',
  labels: [],
  ratingVersion: '',
  clueMin: null,
  clueMax: null,
  technique: '',
  attempt: 'all',
  assistance: 'all',
  status: 'all',
};

/** `today` is a YYYY-MM-DD date (local); presets include today. */
export function toHistoryFilter(f: AnalyticsFilter, today: string): HistoryFilter {
  const out: HistoryFilter = { attempt: f.attempt, assistance: f.assistance };
  if (f.range !== 'all') {
    const d = new Date(`${today}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - (Number(f.range) - 1));
    out.from = d.toISOString().slice(0, 10);
  }
  if (f.labels.length) out.labels = f.labels;
  if (f.ratingVersion) out.ratingVersion = f.ratingVersion;
  if (f.clueMin !== null || f.clueMax !== null) out.clues = [f.clueMin ?? 0, f.clueMax ?? 81];
  if (f.technique) out.technique = f.technique;
  if (f.status !== 'all') out.statuses = [f.status];
  return out;
}

export interface CohortRow {
  cohort: string;
  label: DifficultyLabel;
  ratingVersion: string;
  entries: HistoryEntry[];
  times: number[];
  stats: Describe;
  best: PersonalRecord;
  /** Rolling statistics of the last `window` results (n may be smaller). */
  recent: { median: number; mean: number; n: number };
  change: WindowChange | null;
}

export function cohortRows(entries: readonly HistoryEntry[], window: number): CohortRow[] {
  const rows: CohortRow[] = [];
  for (const [cohort, g] of cohorts(entries)) {
    const times = g.entries.map(solveMs);
    rows.push({
      cohort,
      label: g.label,
      ratingVersion: cohort.split('/')[0],
      entries: g.entries,
      times,
      stats: describe(times)!,
      best: personalRecord(g.entries)!,
      recent: rolling(times, window).at(-1)!,
      change: windowChange(times, window),
    });
  }
  const order: Record<DifficultyLabel, number> = { easy: 0, medium: 1, hard: 2, expert: 3 };
  return rows.sort((a, b) => a.ratingVersion.localeCompare(b.ratingVersion) || order[a.label] - order[b.label]);
}

export interface Totals {
  sessions: number;
  completed: number;
  abandoned: number;
  active: number;
  eligible: number;
  withMetrics: number;
  /** Player placements in sessions with a verified solution (the accuracy denominator). */
  placements: number;
  correct: number;
  accuracy: number | null;
  mistakes: number;
  conflictPlacements: number;
  hintRequests: number;
  hintsApplied: number;
  reveals: number;
  assistedSessions: number;
}

export function totals(entries: readonly HistoryEntry[]): Totals {
  const t: Totals = {
    sessions: entries.length,
    completed: 0,
    abandoned: 0,
    active: 0,
    eligible: 0,
    withMetrics: 0,
    placements: 0,
    correct: 0,
    accuracy: null,
    mistakes: 0,
    conflictPlacements: 0,
    hintRequests: 0,
    hintsApplied: 0,
    reveals: 0,
    assistedSessions: 0,
  };
  for (const { record: r, metrics: m } of entries) {
    t[r.status]++;
    if (comparisonEligibility(r).eligible) t.eligible++;
    t.hintRequests += r.assistance.hintRequests;
    t.hintsApplied += r.assistance.hintsApplied;
    t.reveals += r.assistance.reveals;
    if (isAssisted(r)) t.assistedSessions++;
    if (!m) continue;
    t.withMetrics++;
    t.mistakes += m.mistakes;
    t.conflictPlacements += m.conflictPlacements;
    if (m.accuracy !== null) {
      t.placements += m.counts.placements;
      t.correct += m.counts.placements - m.mistakes;
    }
  }
  t.accuracy = t.placements ? t.correct / t.placements : null;
  return t;
}

export type ExportRow = Record<string, string | number | boolean | null>;

/** One row per session, as shown under the current filters. */
export function exportRows(entries: readonly HistoryEntry[], stallMs: number): ExportRow[] {
  return entries.map(({ record: r, metrics: m }) => {
    const el = comparisonEligibility(r);
    return {
      session_id: r.id,
      puzzle_id: r.puzzle.id,
      created_at: r.createdAt,
      updated_at: r.updatedAt,
      status: r.status,
      origin: r.puzzle.origin,
      difficulty: r.puzzle.rating?.label ?? null,
      rating_version: r.puzzle.rating?.version ?? null,
      clue_count: r.puzzle.clueCount,
      hardest_technique: r.puzzle.rating?.hardestTechnique ?? null,
      attempt: r.attempt,
      assisted: isAssisted(r),
      hint_requests: r.assistance.hintRequests,
      hints_applied: r.assistance.hintsApplied,
      reveals: r.assistance.reveals,
      active_ms: r.elapsedActiveMs,
      comparison_eligible: el.eligible,
      cohort: el.eligible ? el.cohort : null,
      ineligible_reason: el.eligible ? null : el.reason,
      metrics_available: m !== null,
      placements: m?.counts.placements ?? null,
      mistakes: m?.mistakes ?? null,
      conflict_placements: m?.conflictPlacements ?? null,
      accuracy: m?.accuracy ?? null,
      placement_latency_median_ms: m?.latency.placement?.median ?? null,
      placement_latency_p90_ms: m?.latency.placement?.p90 ?? null,
      stall_count: m?.stalls.count ?? null,
      stall_excess_ms: m?.stalls.excessMs ?? null,
      interaction_ms: m?.stalls.interactionMs ?? null,
      note_adds: m?.counts.noteAdds ?? null,
      note_removals_manual: m?.counts.noteRemovals ?? null,
      note_removals_auto: m?.counts.autoCleanupRemovals ?? null,
      legal_peer_reduction: m?.candidates.peerReduction ?? null,
      legal_filled_reduction: m?.candidates.filledReduction ?? null,
      metrics_version: METRICS_VERSION,
      stall_threshold_ms: stallMs,
    };
  });
}
