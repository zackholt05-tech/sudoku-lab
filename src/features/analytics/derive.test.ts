import { describe, expect, it } from 'vitest';
import type { HistoryEntry } from '@/domain/metrics/aggregate';
import type { SessionRecord } from '@/domain/sessions/session';
import { toCsv } from '@/lib/download';
import { DEFAULT_FILTER, cohortRows, exportRows, toHistoryFilter, totals } from './derive';

function rec(id: string, ms: number, over: Partial<SessionRecord> = {}, label: 'easy' | 'hard' = 'easy'): HistoryEntry {
  const record = {
    schemaVersion: 1,
    id,
    puzzle: { id: `p-${id}`, givens: '', solution: '', clueCount: 30, origin: 'generated', rating: { version: 'rating-1', label, hardestTechnique: 'naked-single' } },
    createdAt: `2026-12-0${id}T10:00:00.000Z`,
    updatedAt: `2026-12-0${id}T10:10:00.000Z`,
    status: 'completed',
    elapsedActiveMs: ms,
    lastSeq: 10,
    settingsAtStart: {},
    assistance: { hintRequests: 0, hintsApplied: 0, reveals: 0, autoCandidatesUsed: false, errorModes: [] },
    attempt: 1,
    filled: 81,
    versions: { engine: 'deduce-1', rating: 'rating-1', events: 1 },
    ...over,
  } as unknown as SessionRecord;
  return { record, metrics: null };
}

describe('analytics derivations', () => {
  it('maps date presets to an inclusive start date', () => {
    expect(toHistoryFilter({ ...DEFAULT_FILTER, range: '7' }, '2026-12-08').from).toBe('2026-12-02');
    expect(toHistoryFilter(DEFAULT_FILTER, '2026-12-08').from).toBeUndefined();
    expect(toHistoryFilter({ ...DEFAULT_FILTER, clueMin: 25 }, '2026-12-08').clues).toEqual([25, 81]);
  });

  it('builds cohort rows only from comparison-eligible completions, with ties and windows', () => {
    const entries = [
      rec('1', 300_000),
      rec('2', 200_000),
      rec('3', 200_000),
      rec('4', 100_000, { assistance: { hintRequests: 1, hintsApplied: 1, reveals: 0, autoCandidatesUsed: false, errorModes: [] } }),
      rec('5', 50_000, { attempt: 2 }),
      rec('6', 400_000, {}, 'hard'),
    ];
    const rows = cohortRows(entries, 2);
    expect(rows.map((r) => [r.cohort, r.times.length])).toEqual([
      ['rating-1/easy', 3],
      ['rating-1/hard', 1],
    ]);
    expect(rows[0].best).toEqual({ bestMs: 200_000, sessionIds: ['2', '3'], n: 3 });
    expect(rows[0].recent).toEqual({ median: 200_000, mean: 200_000, n: 2 });
    expect(rows[0].change).toBeNull(); // 3 < 2 × 2
    expect(rows[1].recent.n).toBe(1);
  });

  it('counts totals and leaves accuracy unavailable without placements', () => {
    const t = totals([rec('1', 1000), rec('2', 1000, { status: 'abandoned' })]);
    expect(t).toMatchObject({ sessions: 2, completed: 1, abandoned: 1, eligible: 1, accuracy: null, withMetrics: 0 });
  });

  it('exports the metric version and escapes CSV safely', () => {
    const rows = exportRows([rec('1', 1000)], 15_000);
    expect(rows[0]).toMatchObject({ metrics_version: 'metrics-1', stall_threshold_ms: 15_000, comparison_eligible: true, cohort: 'rating-1/easy' });
    const csv = toCsv([{ a: 'x,y', b: '=SUM(1)', c: null, d: 'say "hi"' }]);
    expect(csv).toBe('a,b,c,d\r\n"x,y",\'=SUM(1),,"say ""hi"""\r\n');
  });
});

describe('duration ticks', () => {
  it('uses clock-friendly steps from zero', async () => {
    const { durationTicks } = await import('@/components/charts/frame');
    expect(durationTicks(14 * 60_000)).toEqual({ top: 15 * 60_000, ticks: [0, 5, 10, 15].map((m) => m * 60_000) });
    expect(durationTicks(50_000).ticks.at(-1)).toBe(60_000);
  });
});
