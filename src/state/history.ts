/**
 * Loads local solve history with per-session metrics. Metrics are memoized in
 * the `metricCache` store, keyed by session and invalidated by metrics
 * version, event count and stall threshold, so large histories are replayed
 * once. Work yields to the event loop between sessions to keep input
 * responsive.
 */

import type { HistoryEntry } from '@/domain/metrics/aggregate';
import { METRICS_VERSION, type SessionMetrics, computeSessionMetrics } from '@/domain/metrics/session-metrics';
import { ReplayError } from '@/domain/sessions/reducer';
import type { Backend } from '@/storage/db';
import type { LegacySummary } from '@/storage/legacy';
import { getLegacySummary } from '@/storage/repository';

export interface MetricCacheRecord {
  id: string;
  version: typeof METRICS_VERSION;
  lastSeq: number;
  stallMs: number;
  metrics: SessionMetrics;
}

export interface HistoryLoad {
  entries: HistoryEntry[];
  /** Records or event streams that could not be read or replayed, with the reason. */
  unreadable: { id: string; reason: string }[];
  legacy: LegacySummary | null;
}

const YIELD_EVERY = 20;
const yieldToLoop = () => new Promise<void>((r) => setTimeout(r, 0));

export async function loadHistory(
  backend: Backend,
  stallMs: number,
  opts: { onProgress?: (done: number, total: number) => void; signal?: AbortSignal } = {},
): Promise<HistoryLoad> {
  const [{ sessions, unreadable }, cached, legacy] = await Promise.all([
    backend.listSessions(),
    backend.listRecords<MetricCacheRecord>('metricCache'),
    getLegacySummary(backend),
  ]);
  const cache = new Map(cached.map((c) => [c.id, c]));
  const entries: HistoryEntry[] = [];
  const failed: HistoryLoad['unreadable'] = unreadable.map((u) => ({ id: u.id, reason: u.reason }));
  const ordered = [...sessions].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  for (let i = 0; i < ordered.length; i++) {
    if (opts.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const record = ordered[i];
    const hit = cache.get(record.id);
    if (hit && hit.version === METRICS_VERSION && hit.lastSeq === record.lastSeq && hit.stallMs === stallMs) {
      entries.push({ record, metrics: hit.metrics });
      continue;
    }
    let metrics: SessionMetrics | null = null;
    try {
      const stored = await backend.readSession(record.id);
      if (!stored) failed.push({ id: record.id, reason: 'The session disappeared while loading.' });
      else if ('unreadable' in stored) failed.push({ id: record.id, reason: stored.unreadable });
      else {
        metrics = computeSessionMetrics(stored.record, stored.events, stallMs);
        const entry: MetricCacheRecord = { id: record.id, version: METRICS_VERSION, lastSeq: record.lastSeq, stallMs, metrics };
        await backend.putRecord('metricCache', entry);
      }
    } catch (err) {
      if (!(err instanceof ReplayError)) throw err;
      failed.push({ id: record.id, reason: `History could not be replayed: ${err.message}` });
    }
    entries.push({ record, metrics });
    if (i % YIELD_EVERY === YIELD_EVERY - 1) {
      opts.onProgress?.(i + 1, ordered.length);
      await yieldToLoop();
    }
  }
  // Drop cache entries of deleted sessions.
  const live = new Set(sessions.map((s) => s.id));
  const stale = cached.filter((c) => !live.has(c.id)).map((c) => c.id);
  if (stale.length) await backend.deleteRecords('metricCache', stale);
  opts.onProgress?.(ordered.length, ordered.length);
  return { entries, unreadable: failed, legacy: legacy ?? null };
}
