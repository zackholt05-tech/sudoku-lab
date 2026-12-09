/**
 * Solve times over time for one cohort: each completion as a dot, with the
 * rolling median as a 2px line. Crosshair snaps to the nearest completion;
 * arrow keys step through points and Enter opens the session.
 */
'use client';

import { scaleLinear, scaleTime } from 'd3-scale';
import { line } from 'd3-shape';
import { type KeyboardEvent, type PointerEvent, useState } from 'react';
import { AxisBottom, AxisLeft, ChartTooltip, TipRow, durationTicks, fmtDate, fmtMs, useWidth } from './frame';

export interface TimePoint {
  id: string;
  /** Completion time (epoch ms). */
  t: number;
  iso: string;
  ms: number;
  rolling: number;
  rollingN: number;
}

const M = { top: 14, right: 14, bottom: 26, left: 44 };

export function TimeSeries({ points, height = 170, color, onOpen, label }: { points: TimePoint[]; height?: number; color: string; onOpen: (id: string) => void; label: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const iw = Math.max(0, width - M.left - M.right);
  const ih = height - M.top - M.bottom;
  const t0 = points[0]?.t ?? 0;
  const t1 = points[points.length - 1]?.t ?? 1;
  const pad = Math.max(3_600_000, (t1 - t0) * 0.04);
  const x = scaleTime()
    .domain([t0 - pad, t1 + pad])
    .range([0, iw]);
  const yTicks = durationTicks(Math.max(...points.map((p) => p.ms), 60_000) * 1.04, height < 150 ? 3 : 4);
  const y = scaleLinear().domain([0, yTicks.top]).range([ih, 0]);
  const path = line<TimePoint>()
    .x((p) => x(p.t))
    .y((p) => y(p.rolling))(points);

  const nearest = (px: number) => {
    let best = 0;
    for (let i = 1; i < points.length; i++) if (Math.abs(x(points[i].t) - px) < Math.abs(x(points[best].t) - px)) best = i;
    return best;
  };
  const onMove = (e: PointerEvent<SVGRectElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setActive(nearest(e.clientX - box.left));
  };
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    if (!points.length) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      setActive((a) => Math.min(points.length - 1, Math.max(0, (a ?? (e.key === 'ArrowRight' ? -1 : points.length)) + (e.key === 'ArrowRight' ? 1 : -1))));
    } else if (e.key === 'Enter' && active !== null) onOpen(points[active].id);
    else if (e.key === 'Escape') setActive(null);
  };
  const p = active !== null ? points[active] : null;
  const timeTicks = x.ticks(Math.max(2, Math.floor(iw / 140))).map(Number);

  return (
    <div ref={ref} className="relative">
      {width > 0 ? (
        <svg
          width={width}
          height={height}
          role="img"
          tabIndex={0}
          aria-label={`${label}: ${points.length} completions. Use left and right arrows to inspect, Enter to open in Review.`}
          onKeyDown={onKey}
          onBlur={() => setActive(null)}
          className="block outline-none focus-visible:outline-1 focus-visible:outline-accent"
        >
          <g transform={`translate(${M.left},${M.top})`}>
            <AxisLeft scale={y} width={iw} tickValues={yTicks.ticks} format={(v) => fmtMs(v)} />
            <AxisBottom scale={x as never} height={ih} tickValues={timeTicks} format={(v) => new Date(v).toISOString().slice(5, 10)} />
            {path ? <path d={path} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="miter" strokeLinecap="square" /> : null}
            {points.map((pt, i) => (
              <rect key={pt.id} x={x(pt.t) - (i === active ? 5 : 3.5)} y={y(pt.ms) - (i === active ? 5 : 3.5)} width={i === active ? 10 : 7} height={i === active ? 10 : 7} fill={color} fillOpacity={0.55} stroke="var(--panel)" strokeWidth={2} />
            ))}
            {p ? <line x1={x(p.t)} x2={x(p.t)} y1={0} y2={ih} stroke="var(--fg-3)" strokeWidth={1} /> : null}
            <rect
              width={iw}
              height={ih}
              fill="transparent"
              onPointerMove={onMove}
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
        <ChartTooltip x={M.left + x(p.t)} y={M.top + y(p.ms)} containerWidth={width}>
          <TipRow value={fmtMs(p.ms)} label="active time" />
          <TipRow value={fmtMs(p.rolling)} label={`rolling median (n=${p.rollingN})`} color={color} />
          <div className="mt-1 text-[11px] text-fg-3 num-tabular">{fmtDate(p.iso)} · click to review</div>
        </ChartTooltip>
      ) : null}
    </div>
  );
}
