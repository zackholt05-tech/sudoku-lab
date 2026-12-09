/**
 * Published guided-search results (a seeded sample of the corpus): for each
 * value order, the mean difference in search nodes from ascending order
 * with its 95% bootstrap interval, on one axis centred on zero (left =
 * fewer nodes). Intervals that exclude zero are drawn solid. The columns
 * beside it carry the share of puzzles with fewer/more nodes and the
 * median time, so the cost of calling the model is never out of view.
 */
'use client';

import { useState } from 'react';
import { ChartCard, type Column, DataTable } from '@/components/charts/frame';
import { SegmentedControl } from '@/components/ui/primitives';
import { COHORT_LABEL, GUIDED, type GuidedOrder, SHORT_NAME, fmtInt, pct } from './data';
import { type DotSeries, DotPlot } from './DotPlot';

const SERIES: DotSeries = { id: 'diff', label: 'Mean node difference', color: 'var(--accent)', shape: 'diamond' };

const excludesZero = (o: GuidedOrder) => {
  const d = o.vsAscending.meanNodeDifference;
  return d.lo !== null && d.hi !== null && (d.hi < 0 || d.lo > 0);
};

export function GuidedChart() {
  const [cohort, setCohort] = useState<'test' | 'ood-search'>('test');
  const c = GUIDED.cohorts[cohort];
  const orders = c.orders.filter((o) => o.id !== 'mrv-ascending');
  const asc = c.orders.find((o) => o.id === 'mrv-ascending')!;
  const raw = Math.max(...orders.flatMap((o) => [Math.abs(o.vsAscending.meanNodeDifference.lo ?? 0), Math.abs(o.vsAscending.meanNodeDifference.hi ?? 0)]));
  const ext = Math.ceil((raw * 1.1) / 50) * 50;
  const columns: Column<GuidedOrder>[] = [
    { key: 'order', header: 'Value order', cell: (o) => o.label.replace('MRV + FC, ', '') },
    { key: 'solved', header: 'Solved, verified', cell: (o) => `${o.solvedVerified.k}/${o.solvedVerified.n}`, numeric: true },
    { key: 'median', header: 'Median nodes', cell: (o) => fmtInt(o.nodes.median), numeric: true },
    { key: 'diff', header: 'Mean diff. vs ascending', cell: (o) => fmtInt(o.vsAscending.meanNodeDifference.value ?? 0), numeric: true },
    { key: 'ci', header: '95% interval', cell: (o) => `${fmtInt(o.vsAscending.meanNodeDifference.lo ?? 0)} to ${fmtInt(o.vsAscending.meanNodeDifference.hi ?? 0)}`, numeric: true },
    { key: 'fewer', header: 'Fewer / same / more', cell: (o) => `${pct(o.vsAscending.fewerNodes, 0)} / ${pct(o.vsAscending.sameNodes, 0)} / ${pct(o.vsAscending.moreNodes, 0)}`, numeric: true },
    { key: 'calls', header: 'Model calls (mean)', cell: (o) => (o.model ? o.modelCalls.mean.toFixed(1) : '—'), numeric: true },
    { key: 'ms', header: 'Median time', cell: (o) => `${o.totalMs.median.toFixed(2)} ms`, numeric: true },
  ];
  return (
    <ChartCard
      title="Published sample: nodes against ascending order"
      meta={`${c.puzzles} ${COHORT_LABEL[cohort].toLowerCase()} puzzles · seed ${GUIDED.corpus.sampleSeed}`}
      controls={
        <SegmentedControl
          size="sm"
          label="Cohort"
          value={cohort}
          onChange={setCohort}
          options={[
            { value: 'test', label: COHORT_LABEL.test },
            { value: 'ood-search', label: COHORT_LABEL['ood-search'] },
          ]}
        />
      }
      table={<DataTable columns={columns} rows={c.orders} caption="Guided search by value order" rowKey={(o) => o.id} />}
      footnote={
        <>
          Mean difference in search nodes per puzzle from ascending order ({fmtInt(asc.nodes.median)} median nodes, {asc.totalMs.median.toFixed(2)} ms median), with a 95% bootstrap interval
          over puzzles. Solid: the interval excludes zero. Every run solved every puzzle and matched its known solution. Times are from one machine under Node
          ({GUIDED.environment.cpu}); the model runs at every branching decision, which is why its orders take far longer even when they search less. Revision{' '}
          {GUIDED.environment.revision}.
        </>
      }
    >
      <DotPlot
        rows={orders.map((o) => ({
          id: o.id,
          label: o.label.replace('MRV + FC, ', '').replace(' order', ''),
          short: o.model ? SHORT_NAME[o.model] : o.id === 'mrv-lcv' ? 'LCV' : undefined,
          values: {
            diff: {
              ...o.vsAscending.meanNodeDifference,
              note: `Fewer nodes on ${pct(o.vsAscending.fewerNodes, 0)} of puzzles, more on ${pct(o.vsAscending.moreNodes, 0)}; median ${o.totalMs.median.toFixed(2)} ms per puzzle`,
            },
          },
        }))}
        series={[SERIES]}
        domain={[-ext, ext]}
        zero={0}
        format={(v) => (v > 0 ? `+${fmtInt(v)}` : fmtInt(v))}
        solid={(row) => excludesZero(orders.find((o) => o.id === row.id)!)}
        label={`Mean node difference from ascending order for ${orders.length} value orders on the ${COHORT_LABEL[cohort]} sample; left means fewer nodes`}
        labelWidth={208}
        rowHeight={34}
      />
      <p className="mt-1 flex justify-between pl-[92px] text-[10px] text-fg-3 sm:pl-[208px]" aria-hidden>
        <span>← fewer nodes than ascending</span>
        <span>more nodes →</span>
      </p>
    </ChartCard>
  );
}
