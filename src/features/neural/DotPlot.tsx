/**
 * Dot plot with 95% interval whiskers: one row per item, one dodged mark
 * per series (color plus shape, so identity never rests on color alone),
 * on a single shared axis. Hovering or focusing a mark shows its value and
 * interval. Used for the cohort comparison and the guided-search summary.
 */
'use client';

import { scaleLinear } from 'd3-scale';
import { type ReactNode, useState } from 'react';
import { ChartTooltip, Marker, TipRow, useWidth } from '@/components/charts/frame';

export interface DotSeries {
  id: string;
  label: string;
  color: string;
  shape: 'plus' | 'square' | 'triangle' | 'diamond';
}

export interface DotValue {
  value: number | null;
  lo: number | null;
  hi: number | null;
  /** Extra tooltip line (counts, n). */
  note?: string;
}

export interface DotRow {
  id: string;
  label: ReactNode;
  /** Shown instead of the label when the chart is narrow. */
  short?: string;
  values: Record<string, DotValue | undefined>;
}

export function DotPlot({
  rows,
  series,
  domain,
  format,
  label,
  rowHeight = 40,
  labelWidth = 150,
  zero,
  solid,
}: {
  rows: DotRow[];
  series: DotSeries[];
  domain: [number, number];
  format: (v: number) => string;
  label: string;
  rowHeight?: number;
  labelWidth?: number;
  /** Draw a stronger reference line at this value. */
  zero?: number;
  /** Fill the mark (otherwise outlined), e.g. when its interval excludes the reference. */
  solid?: (row: DotRow, s: DotSeries, v: DotValue) => boolean;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<{ row: DotRow; s: DotSeries; v: DotValue; x: number; y: number } | null>(null);
  const narrow = width < 560;
  const lw = narrow ? Math.min(labelWidth, 92) : labelWidth;
  const plotW = Math.max(120, width - lw - 20);
  const x = scaleLinear().domain(domain).range([0, plotW]);
  const h = rows.length * rowHeight;
  const band = Math.min(12, (rowHeight - 14) / Math.max(1, series.length - 1));
  return (
    <div ref={ref} className="relative w-full">
      {width ? (
        <svg width={width} height={h + 30} role="img" aria-label={label} onMouseLeave={() => setHover(null)}>
          <g transform={`translate(${lw},0)`}>
            {x.ticks(5).map((t) => (
              <g key={t} transform={`translate(${x(t)},0)`}>
                <line y2={h} stroke={t === zero ? 'var(--viz-axis)' : 'var(--viz-grid)'} strokeWidth={t === zero ? 1.5 : 1} shapeRendering="crispEdges" />
                <text y={h + 16} textAnchor="middle" className="fill-fg-3 font-mono text-[10px] num-tabular">
                  {format(t)}
                </text>
              </g>
            ))}
          </g>
          {rows.map((row, i) => {
            const cy = i * rowHeight + rowHeight / 2;
            return (
              <g key={row.id}>
                {i ? <line x1={0} x2={width} y1={i * rowHeight} y2={i * rowHeight} stroke="var(--viz-grid)" strokeDasharray="2 3" /> : null}
                <text x={lw - 12} y={cy} dy="0.32em" textAnchor="end" className="fill-fg-2 text-[12px]">
                  {narrow && row.short ? row.short : row.label}
                </text>
                {series.map((s, k) => {
                  const v = row.values[s.id];
                  if (!v || v.value === null) return null;
                  const y = cy + (k - (series.length - 1) / 2) * band;
                  const filled = solid ? solid(row, s, v) : true;
                  return (
                    <g
                      key={s.id}
                      transform={`translate(${lw},0)`}
                      tabIndex={0}
                      role="button"
                      aria-label={`${typeof row.label === 'string' ? row.label : row.id}, ${s.label}: ${format(v.value)}${v.lo !== null && v.hi !== null ? `, interval ${format(v.lo)} to ${format(v.hi)}` : ''}`}
                      onMouseEnter={() => setHover({ row, s, v, x: lw + x(v.value!), y })}
                      onFocus={() => setHover({ row, s, v, x: lw + x(v.value!), y })}
                      onBlur={() => setHover(null)}
                      className="outline-none"
                    >
                      {v.lo !== null && v.hi !== null ? <line x1={x(v.lo)} x2={x(v.hi)} y1={y} y2={y} stroke={s.color} strokeWidth={2} strokeLinecap="round" opacity={0.85} /> : null}
                      <Marker shape={s.shape} x={x(v.value)} y={y} r={filled ? 5 : 6} fill={s.color} />
                      {!filled ? <Marker shape={s.shape} x={x(v.value)} y={y} r={3.4} fill="var(--panel)" /> : null}
                      <rect x={x(v.value) - 9} y={y - 9} width={18} height={18} fill="transparent" />
                    </g>
                  );
                })}
              </g>
            );
          })}
        </svg>
      ) : (
        <div style={{ height: h + 30 }} />
      )}
      {hover ? (
        <ChartTooltip x={hover.x} y={hover.y} containerWidth={width}>
          <div className="mb-1 text-fg-2">{hover.row.label}</div>
          <TipRow value={format(hover.v.value!)} label={hover.s.label} color={hover.s.color} />
          {hover.v.lo !== null && hover.v.hi !== null ? <TipRow value={`${format(hover.v.lo)} – ${format(hover.v.hi)}`} label="95% interval" /> : null}
          {hover.v.note ? <div className="mt-1 text-fg-3">{hover.v.note}</div> : null}
        </ChartTooltip>
      ) : null}
    </div>
  );
}

/** Legend for a dot plot's series: shape and color, never color alone. */
export function DotLegend({ series }: { series: DotSeries[] }) {
  return (
    <ul className="mb-3 flex flex-wrap gap-x-5 gap-y-1.5 text-[12px] text-fg-2" aria-label="Series">
      {series.map((s) => (
        <li key={s.id} className="flex items-center gap-1.5">
          <svg width={12} height={12} aria-hidden>
            <Marker shape={s.shape} x={6} y={6} r={4.5} fill={s.color} />
          </svg>
          {s.label}
        </li>
      ))}
    </ul>
  );
}
