import { describe, expect, it } from 'vitest';
import type { SessionRecord } from '../sessions/session';
import { applyFilter, cohorts, personalPercentile, personalRecord, rolling, windowChange } from './aggregate';

function rec(over: Partial<SessionRecord> & { id: string; ms: number; day: string; label?: 'easy' | 'hard'; origin?: string }): SessionRecord {
  return {
    schemaVersion: 1,
    id: over.id,
    createdAt: `${over.day}T10:00:00.000Z`,
    updatedAt: `${over.day}T10:30:00.000Z`,
    status: over.status ?? 'completed',
    elapsedActiveMs: over.ms,
    lastSeq: 10,
    attempt: over.attempt ?? 1,
    assistance: over.assistance ?? { hintRequests: 0, hintsApplied: 0, reveals: 0, autoCandidatesUsed: false, errorModes: ['conflicts'] },
    settingsAtStart: { errorMode: 'conflicts', autoCandidates: false, noteCleanup: true, autoPause: true },
    filled: 81,
    versions: { engine: 'deduce-1', rating: 'rating-1', events: 1 },
    puzzle: {
      id: 'p',
      givens: '0'.repeat(81),
      solution: '1'.repeat(81),
      clueCount: 30,
      origin: (over.origin ?? 'generated') as 'generated',
      rating: { version: 'rating-1', label: over.label ?? 'easy' } as never,
    },
  } as SessionRecord;
}

describe('aggregate (metrics-1)', () => {
  const entries = [
    rec({ id: 'a', ms: 300_000, day: '2026-12-01' }),
    rec({ id: 'b', ms: 240_000, day: '2026-12-02' }),
    rec({ id: 'c', ms: 240_000, day: '2026-12-03' }),
    rec({ id: 'd', ms: 100_000, day: '2026-12-04', origin: 'imported' }),
    rec({ id: 'e', ms: 90_000, day: '2026-12-05', attempt: 2 }),
    rec({ id: 'f', ms: 500_000, day: '2026-12-06', label: 'hard' }),
    rec({ id: 'g', ms: 50_000, day: '2026-12-07', status: 'abandoned' }),
  ].map((record) => ({ record, metrics: null }));

  it('groups only eligible completions by cohort and reports ties', () => {
    const c = cohorts(entries);
    expect([...c.keys()].sort()).toEqual(['rating-1/easy', 'rating-1/hard']);
    expect(c.get('rating-1/easy')!.entries.map((e) => e.record.id)).toEqual(['a', 'b', 'c']);
    expect(personalRecord(c.get('rating-1/easy')!.entries)).toEqual({ bestMs: 240_000, sessionIds: ['b', 'c'], n: 3 });
  });

  it('filters by date, attempt, status and origin', () => {
    expect(applyFilter(entries, { from: '2026-12-03', to: '2026-12-05' }).map((e) => e.record.id)).toEqual(['c', 'd', 'e']);
    expect(applyFilter(entries, { attempt: 'repeat' }).map((e) => e.record.id)).toEqual(['e']);
    expect(applyFilter(entries, { statuses: ['abandoned'] }).map((e) => e.record.id)).toEqual(['g']);
    expect(applyFilter(entries, { origins: ['imported'] }).map((e) => e.record.id)).toEqual(['d']);
    expect(applyFilter(entries, { labels: ['hard'] }).map((e) => e.record.id)).toEqual(['f']);
  });

  it('computes percentile with half-weighted ties, excluding the current result', () => {
    expect(personalPercentile(240, [300, 240, 200, 100])).toEqual({ percentile: 37.5, n: 4 });
    expect(personalPercentile(1, [])).toBeNull();
  });

  it('computes rolling statistics and window change only with enough data', () => {
    expect(rolling([10, 20, 30, 40], 2).map((r) => r.median)).toEqual([10, 15, 25, 35]);
    expect(windowChange([1, 2, 3], 2)).toBeNull();
    expect(windowChange([100, 100, 50, 50], 2)!.medianChange).toBe(-0.5);
  });
});
