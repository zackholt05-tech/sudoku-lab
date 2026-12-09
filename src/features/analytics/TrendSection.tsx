/**
 * Time series (one small multiple per cohort, shared conventions) and the
 * solve-time distribution, each with a table-view twin.
 */
'use client';

import { rolling, solveMs } from '@/domain/metrics/aggregate';
import { SMALL_N } from '@/domain/metrics/aggregate';
import { DIFFICULTY_NAME } from '@/domain/sudoku/puzzle';
import { ChartCard, DataTable, LABEL_COLOR, fmtDate, fmtMs } from '@/components/charts/frame';
import { Distribution } from '@/components/charts/Distribution';
import { type TimePoint, TimeSeries } from '@/components/charts/TimeSeries';
import type { CohortRow } from './derive';

export function TrendSection({ rows, window, onOpen }: { rows: CohortRow[]; window: number; onOpen: (id: string) => void }) {
  if (!rows.length) return null;
  const series = rows.map((r) => {
    const roll = rolling(r.times, window);
    const points: TimePoint[] = r.entries.map((e, i) => ({
      id: e.record.id,
      iso: e.record.updatedAt,
      t: Date.parse(e.record.updatedAt),
      ms: solveMs(e),
      rolling: roll[i].median,
      rollingN: roll[i].n,
    }));
    return { row: r, points };
  });
  const tableRows = series.flatMap(({ row, points }) => points.map((p) => ({ ...p, cohort: row })));
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <ChartCard
        title="Solve time over time"
        meta={`rolling median of ${window}`}
        footnote="Each dot is one eligible completion (active time). The line is the median of the last results up to that point; it uses fewer points at the start. Select a point to open it in Review."
        table={
          <DataTable
            caption="Eligible completions in time order"
            rowKey={(r) => r.id}
            onRow={(r) => onOpen(r.id)}
            rows={tableRows}
            columns={[
              { key: 'date', header: 'Completed', cell: (r) => fmtDate(r.iso) },
              { key: 'cohort', header: 'Cohort', cell: (r) => `${DIFFICULTY_NAME[r.cohort.label]} · ${r.cohort.ratingVersion}` },
              { key: 'ms', header: 'Active time', numeric: true, cell: (r) => fmtMs(r.ms) },
              { key: 'roll', header: `Rolling median`, numeric: true, cell: (r) => `${fmtMs(r.rolling)} (n=${r.rollingN})` },
            ]}
          />
        }
      >
        <div className="space-y-4">
          {series.map(({ row, points }) => (
            <figure key={row.cohort}>
              <figcaption className="mb-1 flex items-center gap-2 text-[12px] text-fg-2">
                <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: LABEL_COLOR[row.label] }} />
                {DIFFICULTY_NAME[row.label]}
                <span className="font-mono text-[11px] text-fg-3">
                  {row.ratingVersion} · n={points.length}
                </span>
              </figcaption>
              <TimeSeries points={points} color={LABEL_COLOR[row.label]} onOpen={onOpen} label={`${DIFFICULTY_NAME[row.label]} solve times`} height={series.length > 2 ? 130 : 170} />
            </figure>
          ))}
        </div>
      </ChartCard>
      <ChartCard
        title="Distribution"
        meta="active time per completion"
        footnote={`Box: quartiles with the median as a line; whiskers reach the most extreme results within 1.5 × IQR; dots are individual results. Cohorts with fewer than ${SMALL_N} results are exploratory.`}
        table={
          <DataTable
            caption="Solve-time statistics by cohort"
            rowKey={(r) => r.cohort}
            rows={rows}
            columns={[
              { key: 'c', header: 'Cohort', cell: (r) => `${DIFFICULTY_NAME[r.label]} · ${r.ratingVersion}` },
              { key: 'n', header: 'n', numeric: true, cell: (r) => r.stats.n },
              { key: 'min', header: 'Min', numeric: true, cell: (r) => fmtMs(r.stats.min) },
              { key: 'q1', header: 'Q1', numeric: true, cell: (r) => fmtMs(r.stats.q1) },
              { key: 'med', header: 'Median', numeric: true, cell: (r) => fmtMs(r.stats.median) },
              { key: 'q3', header: 'Q3', numeric: true, cell: (r) => fmtMs(r.stats.q3) },
              { key: 'max', header: 'Max', numeric: true, cell: (r) => fmtMs(r.stats.max) },
              { key: 'mean', header: 'Mean', numeric: true, cell: (r) => fmtMs(r.stats.mean) },
              { key: 'sd', header: 'SD', numeric: true, cell: (r) => (r.stats.sd === null ? '—' : fmtMs(r.stats.sd)) },
            ]}
          />
        }
      >
        <Distribution
          rows={rows.map((r) => ({
            key: r.cohort,
            label: rows.some((o) => o !== r && o.label === r.label) ? `${DIFFICULTY_NAME[r.label]} ${r.ratingVersion}` : DIFFICULTY_NAME[r.label],
            color: LABEL_COLOR[r.label],
            values: r.times,
            stats: r.stats,
          }))}
        />
      </ChartCard>
    </div>
  );
}
