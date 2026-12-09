import { describe, expect, it } from 'vitest';
import { comparisonEligibility } from './eligibility';

const base = {
  status: 'completed' as const,
  assistance: { hintRequests: 0, hintsApplied: 0, reveals: 0, autoCandidatesUsed: false, errorModes: ['conflicts' as const] },
  attempt: 1,
  puzzle: {
    id: 'sl1-0000000000000000',
    givens: '0'.repeat(81),
    solution: '1'.repeat(81),
    clueCount: 30,
    origin: 'generated' as const,
    rating: { version: 'rating-1', label: 'hard' as const } as never,
  },
};

describe('comparison eligibility (metrics-1)', () => {
  it('accepts unassisted first attempts on engine puzzles', () => {
    expect(comparisonEligibility(base)).toEqual({ eligible: true, label: 'hard', cohort: 'rating-1/hard' });
    expect(comparisonEligibility({ ...base, puzzle: { ...base.puzzle, origin: 'bank' } })).toEqual({ eligible: true, label: 'hard', cohort: 'rating-1/hard' });
  });
  it('rejects each disqualifier with a reason', () => {
    const r = (x: Parameters<typeof comparisonEligibility>[0]) => {
      const e = comparisonEligibility(x);
      return e.eligible ? 'eligible' : e.reason;
    };
    expect(r({ ...base, status: 'abandoned' })).toBe('not-completed');
    expect(r({ ...base, assistance: { ...base.assistance, hintsApplied: 1 } })).toBe('assisted');
    expect(r({ ...base, assistance: { ...base.assistance, reveals: 2 } })).toBe('assisted');
    expect(r({ ...base, attempt: 2 })).toBe('repeat-attempt');
    expect(r({ ...base, puzzle: { ...base.puzzle, origin: 'imported' } })).toBe('imported');
    expect(r({ ...base, puzzle: { ...base.puzzle, origin: 'legacy' } })).toBe('legacy');
    expect(r({ ...base, puzzle: { ...base.puzzle, rating: { label: null } as never } })).toBe('unrated');
    // Hint requests alone (looking without applying) do not disqualify.
    expect(r({ ...base, assistance: { ...base.assistance, hintRequests: 3 } })).toBe('eligible');
  });
});
