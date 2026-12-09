/**
 * Where on the board activity happened: a 9×9 heatmap of one per-cell
 * measure and the same data rolled up by row, column and box. Values are
 * normalized by opportunity (sessions where the cell was open) where that is
 * meaningful, and the denominators are always shown.
 */
'use client';

import { useMemo, useState } from 'react';
import { type CellMeasure, type HistoryEntry, cellAggregates, regionAggregates } from '@/domain/metrics/aggregate';
import { cellLabel } from '@/domain/sudoku/core';
import { SegmentedControl } from '@/components/ui/primitives';
import { BoardHeatmap } from '@/components/charts/BoardHeatmap';
import { ChartCard, DataTable, fmtPct, fmtSec } from '@/components/charts/frame';
import { RegionBars } from '@/components/charts/RegionBars';

const CELL_MEASURES: Record<CellMeasure, { label: string; value: string; obs: string; format: (v: number) => string; note: string }> = {
  latency: {
    label: 'Latency',
    value: 'median placement latency',
    obs: 'placements',
    format: fmtSec,
    note: 'Median active time before each player placement in the cell (all placements, including incorrect ones).',
  },
  order: {
    label: 'Order',
    value: 'median fill order (0 first, 1 last)',
    obs: 'sessions that filled it',
    format: (v) => v.toFixed(2),
    note: 'When the cell first received a digit, as a fraction of that session’s filled cells.',
  },
  actions: {
    label: 'Actions',
    value: 'placements + erasures per opportunity',
    obs: 'actions',
    format: (v) => v.toFixed(2),
    note: 'Player placements and erasures divided by the sessions in which the cell was open.',
  },
  errors: {
    label: 'Mistakes',
    value: 'mistakes per opportunity',
    obs: 'mistakes',
    format: (v) => v.toFixed(2),
    note: 'Placements inconsistent with the verified solution, divided by the sessions in which the cell was open.',
  },
};

type RegionMeasure = 'placements' | 'latency' | 'mistakes';

export function SpatialSection({ entries }: { entries: HistoryEntry[] }) {
  const [measure, setMeasure] = useState<CellMeasure>('latency');
  const [regionMeasure, setRegionMeasure] = useState<RegionMeasure>('placements');
  const withMetrics = entries.filter((e) => e.metrics);
  const cells = useMemo(() => cellAggregates(entries, measure), [entries, measure]);
  const regions = useMemo(() => regionAggregates(entries), [entries]);
  const m = CELL_MEASURES[measure];
  if (!withMetrics.length) return null;

  const regionValue = (r: (typeof regions)[number]) =>
    regionMeasure === 'placements' ? (r.opportunities ? r.placements / r.opportunities : null) : regionMeasure === 'latency' ? r.medianLatencyMs : r.mistakeRate;
  const regionFormat = regionMeasure === 'latency' ? fmtSec : regionMeasure === 'mistakes' ? (v: number) => fmtPct(v) : (v: number) => v.toFixed(2);
  const regionMax = Math.max(0, ...regions.map((r) => regionValue(r) ?? 0));
  const family = (kind: 'row' | 'col' | 'box', prefix: string) =>
    regions
      .filter((r) => r.kind === kind)
      .map((r) => ({
        label: `${prefix}${r.index + 1}`,
        value: regionValue(r),
        detail: `${r.placements} placements, ${r.mistakes} mistakes, ${r.opportunities} open-cell opportunities`,
      }));

  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <ChartCard
        title="Board heatmap"
        meta={`${withMetrics.length} sessions with event history`}
        controls={
          <SegmentedControl
            size="sm"
            label="Cell measure"
            value={measure}
            options={(Object.keys(CELL_MEASURES) as CellMeasure[]).map((k) => ({ value: k, label: CELL_MEASURES[k].label }))}
            onChange={setMeasure}
          />
        }
        footnote={`${m.note} Hatched cells were givens in every session (never open) or have no observations.`}
        table={
          <DataTable
            caption={`Per-cell ${m.value}`}
            rowKey={(r) => String(r.i)}
            rows={cells.map((c, i) => ({ ...c, i }))}
            columns={[
              { key: 'cell', header: 'Cell', cell: (r) => cellLabel(r.i) },
              { key: 'v', header: m.value, numeric: true, cell: (r) => (r.value === null ? '—' : m.format(r.value)) },
              { key: 'o', header: m.obs, numeric: true, cell: (r) => r.observations },
              { key: 'op', header: 'Opportunities', numeric: true, cell: (r) => r.opportunities },
            ]}
          />
        }
      >
        <BoardHeatmap cells={cells} format={m.format} valueLabel={m.value} observationLabel={m.obs} />
      </ChartCard>
      <ChartCard
        title="Rows, columns and boxes"
        controls={
          <SegmentedControl
            size="sm"
            label="Region measure"
            value={regionMeasure}
            options={[
              { value: 'placements', label: 'Placements' },
              { value: 'latency', label: 'Latency' },
              { value: 'mistakes', label: 'Mistake rate' },
            ]}
            onChange={setRegionMeasure}
          />
        }
        footnote="Placements are per open-cell opportunity, so regions with more givens are not penalized. Differences describe where activity happened under these filters; they do not show a preference, since puzzles expose regions unequally."
        table={
          <DataTable
            caption="Regional aggregates"
            rowKey={(r) => `${r.kind}${r.index}`}
            rows={regions}
            columns={[
              { key: 'r', header: 'Region', cell: (r) => `${r.kind === 'row' ? 'Row' : r.kind === 'col' ? 'Column' : 'Box'} ${r.index + 1}` },
              { key: 'p', header: 'Placements', numeric: true, cell: (r) => r.placements },
              { key: 'o', header: 'Opportunities', numeric: true, cell: (r) => r.opportunities },
              { key: 'l', header: 'Median latency', numeric: true, cell: (r) => (r.medianLatencyMs === null ? '—' : fmtSec(r.medianLatencyMs)) },
              { key: 'm', header: 'Mistakes', numeric: true, cell: (r) => r.mistakes },
              { key: 'mr', header: 'Mistake rate', numeric: true, cell: (r) => fmtPct(r.mistakeRate) },
            ]}
          />
        }
      >
        <div className="grid gap-4 sm:grid-cols-3">
          <RegionBars title="Rows" bars={family('row', 'R')} format={regionFormat} max={regionMax} />
          <RegionBars title="Columns" bars={family('col', 'C')} format={regionFormat} max={regionMax} />
          <RegionBars title="Boxes" bars={family('box', 'B')} format={regionFormat} max={regionMax} />
        </div>
      </ChartCard>
    </div>
  );
}
