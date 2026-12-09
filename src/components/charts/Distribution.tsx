/**
 * Solve-time distributions for several cohorts on one shared time axis:
 * a box (quartiles, median) with whiskers to the most extreme values within
 * 1.5 × IQR, and every individual result as a dot beneath it.
 */
'use client';

import { scaleLinear } from 'd3-scale';
import { useState } from 'react';
import type { Describe } from '@/domain/metrics/stats';
import { AxisBottom, ChartTooltip, TipRow, durationTicks, fmtMs, useWidth } from './frame';

export interface DistributionRow {
  key: string;
  label: string;
  color: string;
  values: number[];
  stats: Describe;
}

const M = { top: 8, right: 16, bottom: 40, left: 78 };
const ROW = 46;

export function Distribution({ rows }: { rows: DistributionRow[] }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<{ row: DistributionRow; x: number; y: number } | null>(null);
  const iw = Math.max(0, width - M.left - M.right);
  const ih = rows.length * ROW;
  const xTicks = durationTicks(Math.max(60_000, ...rows.map((r) => r.stats.max)) * 1.02, iw < 400 ? 4 : 6);
  const x = scaleLinear().domain([0, xTicks.top]).range([0, iw]);
  return (
    <div ref={ref} className="relative">
      {width > 0 ? (
        <svg width={width} height={ih + M.top + M.bottom} role="img" aria-label="Distribution of active solve times by difficulty; see the table view for values.">
          <g transform={`translate(${M.left},${M.top})`}>
            {xTicks.ticks.map((t) => (
              <line key={t} x1={x(t)} x2={x(t)} y1={0} y2={ih} stroke="var(--viz-grid)" shapeRendering="crispEdges" />
            ))}
            {rows.map((r, i) => {
              const s = r.stats;
              const lo = Math.max(s.min, s.q1 - 1.5 * s.iqr);
              const hi = Math.min(s.max, s.q3 + 1.5 * s.iqr);
              const wl = Math.min(...r.values.filter((v) => v >= lo));
              const wh = Math.max(...r.values.filter((v) => v <= hi));
              const cy = i * ROW + 16;
              return (
                <g
                  key={r.key}
                  tabIndex={0}
                  role="group"
                  aria-label={`${r.label}: n ${s.n}, median ${fmtMs(s.median)}, quartiles ${fmtMs(s.q1)} to ${fmtMs(s.q3)}`}
                  onPointerEnter={() => setHover({ row: r, x: M.left + x(s.q3), y: M.top + cy })}
                  onPointerLeave={() => setHover(null)}
                  onFocus={() => setHover({ row: r, x: M.left + x(s.q3), y: M.top + cy })}
                  onBlur={() => setHover(null)}
                  className="outline-none"
                >
                  <rect x={-M.left} y={i * ROW} width={width} height={ROW} fill="transparent" />
                  <text x={-10} y={cy} dy="0.32em" textAnchor="end" className="fill-fg-2 text-[11px]">
                    {r.label}
                  </text>
                  <text x={-10} y={cy + 14} dy="0.32em" textAnchor="end" className="fill-fg-3 font-mono text-[10px]">
                    n={s.n}
                  </text>
                  <line x1={x(wl)} x2={x(wh)} y1={cy} y2={cy} stroke="var(--fg-3)" />
                  <line x1={x(wl)} x2={x(wl)} y1={cy - 5} y2={cy + 5} stroke="var(--fg-3)" />
                  <line x1={x(wh)} x2={x(wh)} y1={cy - 5} y2={cy + 5} stroke="var(--fg-3)" />
                  <rect x={x(s.q1)} y={cy - 9} width={Math.max(2, x(s.q3) - x(s.q1))} height={18} fill={r.color} fillOpacity={0.22} stroke={r.color} strokeWidth={1} />
                  <line x1={x(s.median)} x2={x(s.median)} y1={cy - 9} y2={cy + 9} stroke="var(--fg)" strokeWidth={2} />
                  {r.values.map((v, j) => (
                    <rect key={j} x={x(v) - 2.25} y={cy + 16 + ((j * 7) % 9) - 4 - 2.25} width={4.5} height={4.5} fill={r.color} fillOpacity={0.8} />
                  ))}
                </g>
              );
            })}
            <AxisBottom scale={x} height={ih} tickValues={xTicks.ticks} format={(v) => fmtMs(v)} label="active time" />
          </g>
        </svg>
      ) : (
        <div style={{ height: ih + M.top + M.bottom }} />
      )}
      {hover ? (
        <ChartTooltip x={hover.x} y={hover.y} containerWidth={width}>
          <TipRow value={fmtMs(hover.row.stats.median)} label="median" color={hover.row.color} />
          <TipRow value={`${fmtMs(hover.row.stats.q1)}–${fmtMs(hover.row.stats.q3)}`} label="IQR" />
          <TipRow value={hover.row.stats.n} label="completions" />
        </ChartTooltip>
      ) : null}
    </div>
  );
}
