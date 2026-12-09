/**
 * 9×9 heatmap on the board geometry. Values are binned into seven steps of a
 * single-hue ramp (stepped legend with bounds); cells that were never
 * eligible are hatched and carry no value. Arrow keys move between cells; the
 * tooltip shows the value with its denominator.
 */
'use client';

import { scaleQuantize } from 'd3-scale';
import { type KeyboardEvent, useState } from 'react';
import { cellLabel, colOf, rowOf } from '@/domain/sudoku/core';
import { ChartTooltip, TipRow, useWidth } from './frame';

export interface HeatCell {
  value: number | null;
  opportunities: number;
  observations: number;
}

const STEPS = 7;
const ramp = Array.from({ length: STEPS }, (_, i) => `var(--viz-seq-${i})`);

export function BoardHeatmap({
  cells,
  format,
  valueLabel,
  observationLabel,
  maxSize = 360,
}: {
  cells: HeatCell[];
  format: (v: number) => string;
  valueLabel: string;
  observationLabel: string;
  maxSize?: number;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const size = Math.min(maxSize, width);
  const cs = size / 9;
  const vals = cells.map((c) => c.value).filter((v): v is number => v !== null);
  const lo = vals.length ? Math.min(...vals) : 0;
  const hi = vals.length ? Math.max(...vals) : 1;
  const q = scaleQuantize<string>().domain(lo === hi ? [lo - 1, hi + 1] : [lo, hi]).range(ramp);
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    const cur = active ?? 0;
    const moves: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -9, ArrowDown: 9 };
    if (e.key in moves) {
      e.preventDefault();
      const n = cur + moves[e.key];
      setActive(active === null ? 0 : n >= 0 && n < 81 ? n : cur);
    } else if (e.key === 'Escape') setActive(null);
  };
  const a = active !== null ? cells[active] : null;
  return (
    <div ref={ref} className="relative">
      {size > 0 ? (
        <div className="flex flex-wrap items-start gap-5">
          <svg
            width={size}
            height={size}
            role="img"
            tabIndex={0}
            aria-label={`Board heatmap of ${valueLabel}. Arrow keys move between cells.`}
            onKeyDown={onKey}
            onBlur={() => setActive(null)}
            className="block outline-none focus-visible:outline-1 focus-visible:outline-accent"
          >
            <defs>
              <pattern id="heat-mask" width={6} height={6} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <rect width={6} height={6} fill="var(--viz-mask)" />
                <line x1={0} y1={0} x2={0} y2={6} stroke="var(--viz-axis)" strokeWidth={1} />
              </pattern>
            </defs>
            {cells.map((c, i) => (
              <rect
                key={i}
                x={colOf(i) * cs + 1}
                y={rowOf(i) * cs + 1}
                width={cs - 2}
                height={cs - 2}
                rx={2}
                fill={c.value === null ? 'url(#heat-mask)' : q(c.value)}
                stroke={i === active ? 'var(--accent)' : 'none'}
                strokeWidth={2}
                onPointerEnter={() => setActive(i)}
                onPointerLeave={() => setActive(null)}
              />
            ))}
            {[3, 6].map((k) => (
              <g key={k} stroke="var(--line-strong)" strokeWidth={2}>
                <line x1={k * cs} x2={k * cs} y1={0} y2={size} />
                <line y1={k * cs} y2={k * cs} x1={0} x2={size} />
              </g>
            ))}
          </svg>
          <Legend lo={lo} hi={hi} q={q} format={format} label={valueLabel} empty={!vals.length} />
        </div>
      ) : (
        <div style={{ height: 200 }} />
      )}
      {a && active !== null ? (
        <ChartTooltip x={(colOf(active) + 1) * cs} y={(rowOf(active) + 0.5) * cs} containerWidth={width}>
          <div className="mb-1 font-mono text-[10px] text-fg-3">{cellLabel(active)}</div>
          {a.value === null ? (
            <div className="text-fg-3">{a.opportunities ? 'No observations' : 'Never eligible (given in every session)'}</div>
          ) : (
            <TipRow value={format(a.value)} label={valueLabel} />
          )}
          <TipRow value={a.observations} label={observationLabel} />
          <TipRow value={a.opportunities} label="sessions with the cell open" />
        </ChartTooltip>
      ) : null}
    </div>
  );
}

function Legend({ lo, hi, q, format, label, empty }: { lo: number; hi: number; q: ReturnType<typeof scaleQuantize<string>>; format: (v: number) => string; label: string; empty: boolean }) {
  if (empty) return <p className="text-[12px] text-fg-3">No observations under the current filters.</p>;
  const bins = ramp.map((color) => ({ color, extent: q.invertExtent(color) }));
  return (
    <div className="min-w-32 text-[11px]">
      <div className="mb-1.5 text-fg-3">{label}</div>
      <ul className="space-y-1">
        {bins.map((b) => (
          <li key={b.color} className="flex items-center gap-2">
            <span aria-hidden className="inline-block h-3 w-5 rounded-sm" style={{ background: b.color }} />
            <span className="font-mono text-fg-2 num-tabular">
              {format(Math.max(lo, b.extent[0]))}–{format(Math.min(hi, b.extent[1]))}
            </span>
          </li>
        ))}
        <li className="flex items-center gap-2">
          <svg width={20} height={12} aria-hidden>
            <rect width={20} height={12} rx={2} fill="url(#heat-mask)" />
          </svg>
          <span className="text-fg-3">never eligible / no data</span>
        </li>
      </ul>
    </div>
  );
}
