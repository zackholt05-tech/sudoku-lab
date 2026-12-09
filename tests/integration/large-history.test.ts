/**
 * Large-history check: 1,000 recorded sessions load, replay, aggregate and
 * reconstruct within interactive budgets, and the metric cache makes the
 * second load avoid replaying anything.
 */
import { describe, expect, it } from 'vitest';
import { cellAggregates, regionAggregates } from '@/domain/metrics/aggregate';
import { DEFAULT_STALL_MS } from '@/domain/metrics/session-metrics';
import { cohortRows, totals } from '@/features/analytics/derive';
import { buildReplay } from '@/domain/sessions/replay';
import { loadHistory } from '@/state/history';
import { createMemoryBackend } from '@/storage/db';
import { type FixtureSpec, buildSession } from '../fixtures/history';

const N = 1000;
const LABELS = ['easy', 'medium', 'hard'] as const;

function specs(): FixtureSpec[] {
  return Array.from({ length: N }, (_, i) => ({
    id: `s-${i.toString(16).padStart(16, '0')}`,
    label: LABELS[i % 3],
    puzzleSeed: i,
    seed: 7_000 + i,
    start: new Date(Date.UTC(2024, 0, 1) + i * 9 * 3_600_000).toISOString(),
    tempoMs: 4_000 + (i % 7) * 900,
    mistakes: i % 4,
    notes: i % 2 === 0,
    abandonAt: i % 17 === 0 ? 0.5 : undefined,
  }));
}

describe('large history (1,000 sessions)', () => {
  it('loads, aggregates and replays within budget; the cache skips replay on reload', async () => {
    const backend = createMemoryBackend();
    const sessions = specs().map(buildSession);
    for (const s of sessions) await backend.writeSession(s.record, s.events);

    let t = performance.now();
    const first = await loadHistory(backend, DEFAULT_STALL_MS);
    const coldMs = performance.now() - t;
    expect(first.entries).toHaveLength(N);
    expect(first.unreadable).toHaveLength(0);

    t = performance.now();
    const rows = cohortRows(first.entries, 20);
    const tot = totals(first.entries);
    for (const m of ['latency', 'order', 'actions', 'errors'] as const) expect(cellAggregates(first.entries, m)).toHaveLength(81);
    expect(regionAggregates(first.entries)).toHaveLength(27);
    const aggregateMs = performance.now() - t;
    expect(rows.map((r) => r.label).sort()).toEqual(['easy', 'hard', 'medium']);
    expect(tot.sessions).toBe(N);

    t = performance.now();
    const second = await loadHistory(backend, DEFAULT_STALL_MS);
    const warmMs = performance.now() - t;
    expect(second.entries.map((e) => e.metrics)).toEqual(first.entries.map((e) => e.metrics));

    t = performance.now();
    const longest = sessions.reduce((a, b) => (b.events.length > a.events.length ? b : a));
    const replay = buildReplay(longest.record, longest.events);
    const replayMs = performance.now() - t;
    expect(replay.frames).toHaveLength(longest.events.length);

    // Generous budgets for CI machines; typical local times are far lower.
    expect(coldMs).toBeLessThan(20_000);
    expect(aggregateMs).toBeLessThan(2_000);
    expect(warmMs).toBeLessThan(coldMs);
    expect(replayMs).toBeLessThan(500);
    console.info(`1,000 sessions: cold ${coldMs.toFixed(0)} ms, cached ${warmMs.toFixed(0)} ms, aggregates ${aggregateMs.toFixed(0)} ms, replay ${replayMs.toFixed(1)} ms`);
  }, 120_000);
});
