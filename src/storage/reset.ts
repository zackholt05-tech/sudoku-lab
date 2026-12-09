/**
 * Reset history: delete every session (and its events), saved benchmark
 * runs, the cached metrics and the summary imported from Sudoku Space, across
 * all open tabs.
 *
 * Open games would otherwise write their session back on the next save, so
 * every tab is first told to discard its game and release the session lock;
 * storage is cleared only once all locks are free. Preferences, downloaded
 * models and the legacy-migration marker are kept (the marker stops the old
 * Sudoku Space data from being imported again).
 */

import type { Backend } from './db';
import { LEGACY_SUMMARY_KEY } from './legacy';
import { announce, claimAllWhenFree } from './tabs';

export type ResetResult = { ok: true; deleted: number } | { ok: false; reason: string };

export async function resetHistory(backend: Backend, opts: { timeoutMs?: number } = {}): Promise<ResetResult> {
  const { sessions } = await backend.listSessions();
  const open = sessions.filter((s) => s.status === 'active').map((s) => s.id);
  announce({ type: 'history-reset', phase: 'stop' });
  const claims = await claimAllWhenFree(open, opts.timeoutMs);
  if (!claims) {
    announce({ type: 'history-reset', phase: 'done' });
    return { ok: false, reason: 'A game is still open in another tab. Close the other Sudoku Lab tabs and try again.' };
  }
  try {
    await backend.clearSessions();
    await backend.deleteRecords('metricCache');
    await backend.deleteRecords('benchmarks');
    await backend.deleteMeta(LEGACY_SUMMARY_KEY);
  } finally {
    for (const c of claims) c.release();
    announce({ type: 'history-reset', phase: 'done' });
  }
  return { ok: true, deleted: sessions.length };
}
