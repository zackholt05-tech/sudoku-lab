/**
 * Solve time against one puzzle characteristic. Difficulty is shown by an
 * ordinal color and, redundantly, by marker shape. The nearest point to the
 * pointer is highlighted (no pixel hunting); click opens the session in Review.
 */
'use client';

import { scaleLinear } from 'd3-scale';
import { useState } from 'react';
import { AxisBottom, AxisLeft, ChartTooltip, LABEL_COLOR, LABEL_SHAPE, Marker, TipRow, durationTicks, fmtMs, useWidth } from './frame';

export interface ScatterPoint {
  id: string;
  x: number;
  y: number;
  label: string;
  labelName: string;
  date: string;
}

const M = { top: 12, right: 16, bottom: 40, left: 48 };

export function Scatter({ points, xLabel, height = 240, onOpen }: { points: ScatterPoint[]; xLabel: string; height?: number; onOpen: (id: string) => void }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const iw = Math.max(0, width - M.left - M.right);
  const ih = height - M.top - M.bottom;
  const xs = points.map((p) => p.x);
  const lo = Math.min(...xs);
  const hi = Math.max(...xs);
  const pad = lo === hi ? 1 : (hi - lo) * 0.06;
  const x = scaleLinear().domain([lo - pad, hi + pad]).nice().range([0, iw]);
  const yTicks = durationTicks(Math.max(60_000, ...points.map((p) => p.y)) * 1.04);
  const y = scaleLinear().domain([0, yTicks.top]).range([ih, 0]);
  const p = active !== null ? points[active] : null;
  return (
    <div ref={ref} className="relative">
      {width > 0 ? (
        <svg
          width={width}
          height={height}
          role="img"
          tabIndex={0}
          aria-label={`Scatter of active time against ${xLabel}, ${points.length} sessions. Arrow keys step through points; Enter opens Review.`}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
              e.preventDefault();
              const d = e.key === 'ArrowRight' ? 1 : -1;
              setActive((a) => (a === null ? 0 : (a + d + points.length) % points.length));
            } else if (e.key === 'Enter' && p) onOpen(p.id);
          }}
          onBlur={() => setActive(null)}
          className="block outline-none focus-visible:outline-1 focus-visible:outline-accent"
        >
          <g transform={`translate(${M.left},${M.top})`}>
            <AxisLeft scale={y} width={iw} tickValues={yTicks.ticks} format={(v) => fmtMs(v)} />
            <AxisBottom scale={x} height={ih} ticks={6} format={(v) => (Number.isInteger(v) ? String(v) : v.toFixed(1))} label={xLabel} />
            {points.map((pt, i) => (
              <Marker key={pt.id} shape={LABEL_SHAPE[pt.label] ?? 'square'} x={x(pt.x)} y={y(pt.y)} r={i === active ? 6 : 4.5} fill={LABEL_COLOR[pt.label] ?? 'var(--fg-3)'} />
            ))}
            <rect
              width={iw}
              height={ih}
              fill="transparent"
              onPointerMove={(e) => {
                const box = e.currentTarget.getBoundingClientRect();
                const px = e.clientX - box.left;
                const py = e.clientY - box.top;
                let best: number | null = null;
                let bestD = 28 * 28;
                points.forEach((pt, i) => {
                  const d = (x(pt.x) - px) ** 2 + (y(pt.y) - py) ** 2;
                  if (d < bestD) [best, bestD] = [i, d];
                });
                setActive(best);
              }}
              onPointerLeave={() => setActive(null)}
              onClick={() => p && onOpen(p.id)}
              style={{ cursor: p ? 'pointer' : 'default' }}
            />
          </g>
        </svg>
      ) : (
        <div style={{ height }} />
      )}
      {p ? (
        <ChartTooltip x={M.left + x(p.x)} y={M.top + y(p.y)} containerWidth={width}>
          <TipRow value={fmtMs(p.y)} label="active time" />
          <TipRow value={p.x} label={xLabel} />
          <div className="mt-1 text-[11px] text-fg-3 num-tabular">
            {p.labelName} · {p.date}
          </div>
        </ChartTooltip>
      ) : null}
    </div>
  );
}

/** Spearman rank correlation (average ranks for ties); null below 3 points or with no variation. */
export function spearman(a: readonly number[], b: readonly number[]): number | null {
  if (a.length !== b.length || a.length < 3) return null;
  const rank = (v: readonly number[]) => {
    const idx = v.map((x, i) => [x, i] as const).sort((p, q) => p[0] - q[0]);
    const r = new Array<number>(v.length);
    for (let i = 0; i < idx.length; ) {
      let j = i;
      while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
      for (let k = i; k <= j; k++) r[idx[k][1]] = (i + j) / 2 + 1;
      i = j + 1;
    }
    return r;
  };
  const ra = rank(a);
  const rb = rank(b);
  const mean = (ra.length + 1) / 2;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < ra.length; i++) {
    num += (ra[i] - mean) * (rb[i] - mean);
    da += (ra[i] - mean) ** 2;
    db += (rb[i] - mean) ** 2;
  }
  return da && db ? num / Math.sqrt(da * db) : null;
}
