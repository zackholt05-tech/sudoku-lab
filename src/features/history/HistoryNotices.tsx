/**
 * Notices shared by Analytics and Review: sessions that could not be read,
 * and the summary-only history migrated from Sudoku Space.
 */
'use client';

import type { HistoryLoad } from '@/state/history';
import { fmtMs } from '@/components/charts/frame';

export function HistoryNotices({ unreadable, legacy }: Pick<HistoryLoad, 'unreadable' | 'legacy'>) {
  if (!unreadable.length && !legacy) return null;
  return (
    <div className="space-y-2">
      {unreadable.length ? (
        <details className="rounded-lg border border-warn/40 bg-warn-surface px-4 py-2.5 text-[13px]">
          <summary className="cursor-pointer text-fg">
            <span aria-hidden className="mr-1.5 text-warn">▲</span>
            {unreadable.length} stored {unreadable.length === 1 ? 'session' : 'sessions'} could not be read and {unreadable.length === 1 ? 'is' : 'are'} left out
          </summary>
          <ul className="mt-2 space-y-1 font-mono text-[11px] text-fg-2">
            {unreadable.map((u) => (
              <li key={u.id}>
                {u.id}: {u.reason}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {legacy ? (
        <details className="rounded-lg border border-line bg-panel px-4 py-2.5 text-[13px]">
          <summary className="cursor-pointer text-fg-2">Summary imported from Sudoku Space (not used in comparisons)</summary>
          <p className="mt-2 text-[12px] text-fg-3">{legacy.note}</p>
          <table className="mt-2 text-[12px]">
            <thead>
              <tr className="text-fg-3">
                <th className="pr-6 text-left font-medium">Old difficulty</th>
                <th className="pr-6 text-right font-medium">Played</th>
                <th className="pr-6 text-right font-medium">Won</th>
                <th className="text-right font-medium">Best</th>
              </tr>
            </thead>
            <tbody className="font-mono">
              {Object.entries(legacy.byDifficulty).map(([k, v]) => (
                <tr key={k}>
                  <td className="pr-6 capitalize">{k}</td>
                  <td className="pr-6 text-right">{v.played}</td>
                  <td className="pr-6 text-right">{v.won}</td>
                  <td className="text-right">{v.bestMs === null ? '—' : fmtMs(v.bestMs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      ) : null}
    </div>
  );
}
