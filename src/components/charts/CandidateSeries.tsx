/**
 * Candidate state over one session on a shared count axis: computed legal
 * candidates (from the rules) and the player's notes on the board. Same unit,
 * one axis; both lines are named at their ends.
 */
'use client';

import { scaleLinear } from 'd3-scale';
import { line } from 'd3-shape';
import { useState } from 'react';
import { AxisBottom, AxisLeft, ChartTooltip, TipRow, durationTicks, fmtMs, useWidth } from './frame';

type Pt = { t: number; legal: number; notes: number };
const M = { top: 12, right: 92, bottom: 40, left: 44 };
const LEGAL = 'var(--viz-cat-1)';
const NOTES = 'var(--viz-cat-4)';

export function CandidateSeries({ series, activeMs, height = 180 }: { series: Pt[]; activeMs: number; height?: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const iw = Math.max(0, width - M.left - M.right);
  const ih = height - M.top - M.bottom;
  const x = scaleLinear().domain([0, Math.max(1000, activeMs)]).range([0, iw]);
  const xTicks = durationTicks(activeMs, Math.max(2, Math.floor(iw / 90))).ticks.filter((v) => v <= Math.max(1000, activeMs));
  const max = Math.max(10, ...series.map((p) => Math.max(p.legal, p.notes)));
  const y = scaleLinear().domain([0, max]).nice(4).range([ih, 0]);
  const step = (key: 'legal' | 'notes') =>
    line<Pt>()
      .x((p) => x(p.t))
      .y((p) => y(p[key]))(series) ?? '';
  const last = series[series.length - 1];
  const h = hover !== null ? series[hover] : null;
  return (
    <div ref={ref} className="relative">
      {width > 0 && series.length ? (
        <svg width={width} height={height} role="img" aria-label="Legal candidates and notes on the board over active time; see the table view for values.">
          <g transform={`translate(${M.left},${M.top})`}>
            <AxisLeft scale={y} width={iw} ticks={4} format={(v) => String(v)} />
            <AxisBottom scale={x} height={ih} tickValues={xTicks} format={(v) => fmtMs(v)} label="active time" />
            <path d={step('legal')} fill="none" stroke={LEGAL} strokeWidth={2} strokeLinejoin="miter" />
            <path d={step('notes')} fill="none" stroke={NOTES} strokeWidth={2} strokeLinejoin="miter" />
            {last ? (
              <>
                <EndLabel x={x(last.t)} y={y(last.legal)} other={y(last.notes)} upper text={`legal ${last.legal}`} color={LEGAL} />
                <EndLabel x={x(last.t)} y={y(last.notes)} other={y(last.legal)} upper={false} text={`notes ${last.notes}`} color={NOTES} />
              </>
            ) : null}
            {h ? <line x1={x(h.t)} x2={x(h.t)} y1={0} y2={ih} stroke="var(--fg-3)" /> : null}
            <rect
              width={iw}
              height={ih}
              fill="transparent"
              onPointerMove={(e) => {
                const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
                let best = 0;
                for (let i = 1; i < series.length; i++) if (Math.abs(x(series[i].t) - px) < Math.abs(x(series[best].t) - px)) best = i;
                setHover(best);
              }}
              onPointerLeave={() => setHover(null)}
            />
          </g>
        </svg>
      ) : (
        <div style={{ height }} />
      )}
      {h ? (
        <ChartTooltip x={M.left + x(h.t)} y={M.top + y(h.legal)} containerWidth={width}>
          <TipRow value={h.legal} label="legal candidates" color={LEGAL} />
          <TipRow value={h.notes} label="notes on board" color={NOTES} />
          <div className="mt-1 font-mono text-[10px] text-fg-3">{fmtMs(h.t)}</div>
        </ChartTooltip>
      ) : null}
    </div>
  );
}

function EndLabel({ x, y, other, upper, text, color }: { x: number; y: number; other: number; upper: boolean; text: string; color: string }) {
  // When the two ends nearly coincide, the labels move apart (dots stay on the data).
  const close = Math.abs(y - other) < 14;
  const dy = close ? (y < other || (y === other && upper) ? -7 : 7) - (y - (y + other) / 2) : 0;
  return (
    <g transform={`translate(${x},${y})`}>
      <rect x={-3.5} y={-3.5} width={7} height={7} fill={color} stroke="var(--panel)" strokeWidth={2} />
      <text x={8} y={dy} dy="0.32em" className="fill-fg-2 font-mono text-[10px]">
        {text}
      </text>
    </g>
  );
}
