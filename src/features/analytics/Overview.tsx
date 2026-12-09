/**
 * Overview: totals for the filtered sessions and one row per comparable
 * cohort (difficulty within a rating version). Comparisons use eligible
 * completions only; small samples are labeled exploratory.
 */
'use client';

import Link from 'next/link';
import { SMALL_N } from '@/domain/metrics/aggregate';
import { DIFFICULTY_NAME } from '@/domain/sudoku/puzzle';
import { Metric, SegmentedControl } from '@/components/ui/primitives';
import { LABEL_COLOR, fmtMs, fmtPct } from '@/components/charts/frame';
import type { CohortRow, Totals } from './derive';

export const WINDOWS = [5, 10, 20] as const;
export type WindowN = (typeof WINDOWS)[number];

export function Overview({ totals: t, rows, window, onWindow }: { totals: Totals; rows: CohortRow[]; window: WindowN; onWindow: (n: WindowN) => void }) {
  return (
    <section aria-labelledby="overview-h" className="rounded-lg border border-line bg-panel">
      <header className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-2.5">
        <h2 id="overview-h" className="label-instrument">
          Overview
        </h2>
        <span className="flex-1" />
        <span className="text-[12px] text-fg-3">Recent window</span>
        <SegmentedControl
          size="sm"
          label="Recent window size"
          value={String(window) as `${WindowN}`}
          options={WINDOWS.map((n) => ({ value: String(n) as `${WindowN}`, label: `Last ${n}` }))}
          onChange={(v) => onWindow(Number(v) as WindowN)}
        />
      </header>
      <div className="grid grid-cols-2 gap-x-6 gap-y-5 px-4 py-4 sm:grid-cols-4">
        <Metric label="Sessions in view" value={t.sessions} hint={`${t.completed} completed · ${t.abandoned} abandoned · ${t.active} in progress`} />
        <Metric label="Eligible completions" value={t.eligible} hint="Completed, first attempt, unassisted, generated or bank puzzle" />
        <Metric
          label="Placement accuracy"
          value={t.accuracy === null ? '—' : fmtPct(t.accuracy)}
          hint={t.placements ? `${t.correct} correct of ${t.placements} player placements` : 'No player placements with a verified solution'}
        />
        <Metric
          label="Assistance"
          value={t.hintsApplied + t.reveals}
          unit="applied"
          hint={`${t.hintRequests} hint requests · ${t.assistedSessions} assisted sessions`}
        />
      </div>
      {rows.length ? (
        <div className="relative overflow-x-auto border-t border-line">
          <table className="w-full min-w-[640px] border-collapse text-[13px]">
            <caption className="sr-only">Personal results by difficulty cohort</caption>
            <thead>
              <tr className="text-left text-[11px] text-fg-3">
                <th scope="col" className="px-4 py-2 font-medium">
                  Cohort
                </th>
                <Th>n</Th>
                <Th>Personal best</Th>
                <Th>Recent median</Th>
                <Th>vs previous {window}</Th>
                <Th>Median · IQR</Th>
                <Th>CV</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.cohort} className="border-t border-line">
                  <th scope="row" className="px-4 py-2 text-left font-normal">
                    <span className="flex items-center gap-2">
                      <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: LABEL_COLOR[r.label] }} />
                      <span className="text-fg">{DIFFICULTY_NAME[r.label]}</span>
                      <span className="font-mono text-[11px] text-fg-3">{r.ratingVersion}</span>
                      {r.stats.n < SMALL_N ? <span className="rounded-sm border border-line px-1 text-[10px] text-fg-3">exploratory</span> : null}
                    </span>
                  </th>
                  <Td>{r.stats.n}</Td>
                  <Td>
                    <Link href={`/review/?session=${r.best.sessionIds[0]}`} className="underline-offset-2 hover:underline">
                      {fmtMs(r.best.bestMs)}
                    </Link>
                    {r.best.sessionIds.length > 1 ? <span className="ml-1 text-[11px] text-fg-3">({r.best.sessionIds.length} tied)</span> : null}
                  </Td>
                  <Td>
                    {fmtMs(r.recent.median)}
                    {r.recent.n < window ? <span className="ml-1 text-[11px] text-fg-3">n={r.recent.n}</span> : null}
                  </Td>
                  <Td>
                    {r.change ? (
                      <span title={`Median of the last ${window} vs the ${window} before`}>
                        {r.change.medianChange <= 0 ? '−' : '+'}
                        {Math.abs(Math.round(r.change.medianChange * 100))}%{' '}
                        <span className="text-[11px] text-fg-3">{r.change.medianChange < 0 ? 'faster' : r.change.medianChange > 0 ? 'slower' : 'same'}</span>
                      </span>
                    ) : (
                      <span className="text-[11px] text-fg-3">needs {2 * window}</span>
                    )}
                  </Td>
                  <Td>
                    {fmtMs(r.stats.median)} <span className="text-fg-3">·</span> {fmtMs(r.stats.iqr)}
                  </Td>
                  <Td>{r.stats.cv === null ? '—' : r.stats.cv.toFixed(2)}</Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="border-t border-line px-4 py-3 text-[13px] text-fg-3">
          No eligible completions under these filters, so personal bests and trends are not shown. Comparisons use completed, first-attempt, unassisted sessions on
          generated or bank puzzles.
        </p>
      )}
    </section>
  );
}

const Th = ({ children }: { children: React.ReactNode }) => (
  <th scope="col" className="px-3 py-2 text-right font-medium">
    {children}
  </th>
);
const Td = ({ children }: { children: React.ReactNode }) => <td className="px-3 py-2 text-right font-mono whitespace-nowrap num-tabular">{children}</td>;
