/**
 * Side-by-side results of an experiment's runs: outcome, traced compute
 * time and every metric at least one run defines. "N/A" means the metric
 * does not apply to that algorithm; a dagger marks a value whose family is
 * not comparable with the others on that metric (different units of work).
 */
'use client';

import { ALGORITHM_BY_ID } from '@/domain/solvers/registry';
import type { Family } from '@/domain/solvers/types';
import { cx } from '@/components/ui/primitives';
import { LANE_COLOR } from './ConfigEditor';
import { STATUS_TEXT } from './describe';
import { comparisonRows } from './experiment';
import type { LaneResult } from './Playback';

const fmt = (n: number) => n.toLocaleString('en-US');

export function Comparison({ runs }: { runs: LaneResult[] }) {
  const results = runs.map((r) => r.res.result);
  const families: Family[] = runs.map((r) => r.family);
  const rows = comparisonRows(results, families);
  const anyIncomparable = rows.some((r) => r.cells.some((c) => c.value !== null && !c.comparable && r.cells.some((o) => o.comparable && o.value !== null)));
  return (
    <div className="space-y-2">
      <div className="max-w-full overflow-x-auto rounded-md border border-line">
        <table className="w-full border-collapse text-[12px]">
          <caption className="sr-only">Results of each run</caption>
          <thead className="bg-elevated">
            <tr>
              <th scope="col" className="px-2.5 py-1.5 text-left font-medium text-fg-3">
                Measure
              </th>
              {runs.map((r, i) => (
                <th key={r.lane.key} scope="col" className="px-2.5 py-1.5 text-right font-medium whitespace-nowrap text-fg-2">
                  <span aria-hidden className="mr-1.5 inline-block h-2 w-2 rounded-full align-middle" style={{ background: LANE_COLOR[i] }} />
                  Run {i + 1} · {ALGORITHM_BY_ID[r.lane.algorithmId]?.name ?? r.lane.algorithmId}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr className="border-t border-line">
              <th scope="row" className="px-2.5 py-1.5 text-left font-normal text-fg-2">
                Outcome
              </th>
              {results.map((r, i) => (
                <td key={i} className="px-2.5 py-1.5 text-right">
                  {STATUS_TEXT[r.status]}
                </td>
              ))}
            </tr>
            <tr className="border-t border-line">
              <th scope="row" className="px-2.5 py-1.5 text-left font-normal text-fg-2">
                Compute time, traced (ms)
              </th>
              {results.map((r, i) => (
                <td key={i} className="px-2.5 py-1.5 text-right font-mono num-tabular">
                  {r.elapsedComputeMs.toFixed(1)}
                </td>
              ))}
            </tr>
            <tr className="border-t border-line">
              <th scope="row" className="px-2.5 py-1.5 text-left font-normal text-fg-2">
                Trace events kept / total
              </th>
              {runs.map((r) => (
                <td key={r.lane.key} className="px-2.5 py-1.5 text-right font-mono num-tabular">
                  {r.res.trace ? `${fmt(r.res.trace.recorded)} / ${fmt(r.res.trace.total)}` : 'N/A'}
                </td>
              ))}
            </tr>
            {rows.map((row) => (
              <tr key={row.key} className="border-t border-line">
                <th scope="row" className="px-2.5 py-1.5 text-left font-normal text-fg-2" title={row.description}>
                  {row.label}
                </th>
                {row.cells.map((c, i) => (
                  <td key={i} className={cx('px-2.5 py-1.5 text-right font-mono num-tabular', c.value === null || !c.comparable ? 'text-fg-3' : 'text-fg')}>
                    {c.value === null ? (
                      <span aria-label="not applicable">N/A</span>
                    ) : (
                      <>
                        {fmt(c.value)}
                        {!c.comparable ? <span aria-label="not comparable with the other runs">†</span> : null}
                      </>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] leading-relaxed text-fg-3">
        Times include trace recording and are not a benchmark: use the Benchmark tab to compare speed. N/A: the algorithm does not have this measure.
        {anyIncomparable ? ' †: a different unit of work from the other runs on this row, so not directly comparable.' : ''} Hover a measure for its definition.
      </p>
    </div>
  );
}
