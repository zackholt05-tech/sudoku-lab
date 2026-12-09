import { describe, expect, it } from 'vitest';
import { computeSessionMetrics } from '@/domain/metrics/session-metrics';
import { comparisonEligibility } from '@/domain/metrics/eligibility';
import { verifySession } from '@/storage/repository';
import { historyBundle } from '../fixtures/history';

describe('history fixture bundle', () => {
  const bundle = historyBundle();
  it('passes import verification unchanged in its derived fields', () => {
    for (const { record, events } of bundle.sessions) {
      const v = verifySession(record, events);
      expect(v.record.status).toBe(record.status);
      expect(v.record.elapsedActiveMs).toBe(record.elapsedActiveMs);
      expect(v.record.puzzle.rating?.label).toBe(record.puzzle.rating?.label);
    }
  });

  it('covers eligible, abandoned and repeat sessions with mistakes and notes', () => {
    const reasons = bundle.sessions.map(({ record }) => {
      const e = comparisonEligibility(record);
      return e.eligible ? 'eligible' : e.reason;
    });
    expect(reasons.filter((r) => r === 'eligible').length).toBe(15);
    expect(reasons).toContain('not-completed');
    expect(reasons).toContain('repeat-attempt');
    const m = bundle.sessions.map(({ record, events }) => computeSessionMetrics(record, events));
    expect(m.some((x) => x.mistakes > 0)).toBe(true);
    expect(m.some((x) => x.counts.noteRemovals > 0)).toBe(true);
  });
});
