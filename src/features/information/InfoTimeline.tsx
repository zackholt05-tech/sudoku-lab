/**
 * U and Σk across recorded events or logical solver steps, as two stacked
 * step charts on a shared step axis (one measure per axis). States without a
 * valid interpretation are hatched and leave a gap in the line. A slider and
 * step buttons move the selection; the chart can be clicked.
 */
'use client';

import { scaleLinear } from 'd3-scale';
import { curveStepAfter, line } from 'd3-shape';
import { useId, useState } from 'react';
import { AxisBottom, AxisLeft, ChartTooltip, DataTable, TipRow, useWidth } from '@/components/charts/frame';
import { IconStepBack, IconStepForward } from '@/components/ui/icons';
import { IconButton } from '@/components/ui/primitives';
import type { SeriesPoint } from '@/workers/analysis-handlers';
import type { Timeline } from './sources';

const M = { top: 24, right: 16, bottom: 8, left: 52 };
const ok = (p: SeriesPoint) => p.validity === 'valid' || p.validity === 'solved';
const VALIDITY_TEXT: Record<SeriesPoint['validity'], string> = {
  valid: 'valid',
  solved: 'solved',
  contradiction: 'contradiction',
  'no-completion': 'no completion',
  unverified: 'completability not verified',
};

function Chart({
  series,
  value,
  label,
  index,
  height,
  axis,
  onPick,
  onHover,
  hatchId,
}: {
  series: SeriesPoint[];
  value: (p: SeriesPoint) => number;
  label: string;
  index: number;
  height: number;
  axis: boolean;
  onPick: (i: number) => void;
  onHover: (i: number | null, x: number, y: number) => void;
  hatchId: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const iw = Math.max(0, width - M.left - M.right);
  const ih = height - M.top - M.bottom - (axis ? 24 : 0);
  const n = series.length;
  const x = scaleLinear().domain([0, Math.max(1, n - 1)]).range([0, iw]);
  const max = Math.max(1, ...series.filter(ok).map(value));
  const y = scaleLinear().domain([0, max]).nice(3).range([ih, 0]);
  const path =
    line<SeriesPoint>()
      .defined(ok)
      .x((_, i) => x(i))
      .y((p) => y(value(p)))
      .curve(curveStepAfter)(series) ?? '';
  const bands: [number, number][] = [];
  series.forEach((p, i) => {
    if (ok(p)) return;
    const last = bands[bands.length - 1];
    if (last && last[1] === i) last[1] = i + 1;
    else bands.push([i, i + 1]);
  });
  const pick = (clientX: number, el: Element) => Math.max(0, Math.min(n - 1, Math.round(x.invert(clientX - el.getBoundingClientRect().left))));
  return (
    <div ref={ref}>
      {width > 0 ? (
        <svg width={width} height={height} aria-hidden>
          <g transform={`translate(${M.left},${M.top})`}>
            <AxisLeft scale={y} width={iw} ticks={3} format={(v) => String(Math.round(v * 10) / 10)} label={label} />
            {bands.map(([a, b]) => (
              <rect key={a} x={x(a)} width={Math.max(2, x(Math.min(b, n - 1)) - x(a) || 2)} y={0} height={ih} fill={`url(#${hatchId})`} />
            ))}
            <path d={path} fill="none" stroke="var(--viz-line)" strokeWidth={2} strokeLinejoin="miter" />
            <line x1={x(index)} x2={x(index)} y1={0} y2={ih} stroke="var(--accent)" strokeWidth={1.5} />
            {ok(series[index]) ? <rect x={x(index) - 3.5} y={y(value(series[index])) - 3.5} width={7} height={7} fill="var(--accent)" stroke="var(--panel)" strokeWidth={2} /> : null}
            {axis ? <AxisBottom scale={x} height={ih} ticks={Math.min(6, n - 1 || 1)} format={(v) => (Number.isInteger(v) ? String(v) : '')} label="step" /> : null}
            <rect
              width={iw}
              height={ih}
              fill="transparent"
              style={{ cursor: 'pointer' }}
              onPointerMove={(e) => {
                const i = pick(e.clientX, e.currentTarget);
                const box = e.currentTarget.getBoundingClientRect();
                onHover(i, M.left + x(i), e.clientY - box.top + M.top);
              }}
              onPointerLeave={() => onHover(null, 0, 0)}
              onClick={(e) => onPick(pick(e.clientX, e.currentTarget))}
            />
          </g>
        </svg>
      ) : null}
    </div>
  );
}

export function InfoTimeline({ timeline, index, onIndex }: { timeline: Timeline; index: number; onIndex: (i: number) => void }) {
  const hatchId = useId().replace(/:/g, '');
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<{ i: number; x: number; y: number; chart: number } | null>(null);
  const s = timeline.series;
  const last = s.length - 1;
  const p = s[index];
  const prev = index > 0 ? s[index - 1] : null;
  const delta = (a: number, b: number | undefined, digits = 2) => (b === undefined ? '' : ` (Δ ${a - b >= 0 ? '+' : '−'}${Math.abs(a - b).toFixed(digits)})`);
  const both = prev && ok(prev) && ok(p);
  const invalid = s.filter((q) => !ok(q)).length;
  const h = hover ? s[hover.i] : null;
  return (
    <div ref={ref} className="relative space-y-2">
      <svg width={0} height={0} aria-hidden className="absolute">
        <defs>
          <pattern id={hatchId} width={6} height={6} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width={6} height={6} fill="var(--viz-mask)" />
            <line x1={0} y1={0} x2={0} y2={6} stroke="var(--viz-axis)" strokeWidth={1.5} />
          </pattern>
        </defs>
      </svg>
      <figure role="img" aria-label={`Marginal uncertainty U in bits and total candidates Σk over ${s.length} ${timeline.mode === 'events' ? 'recorded states' : 'solver states'}; ${invalid} invalid state${invalid === 1 ? '' : 's'} hatched. The table lists every value.`}>
        <Chart series={s} value={(q) => q.U} label="U (bits)" index={index} height={132} axis={false} onPick={onIndex} onHover={(i, x, y) => setHover(i === null ? null : { i, x, y, chart: 0 })} hatchId={hatchId} />
        <Chart series={s} value={(q) => q.sumK} label="Σk" index={index} height={138} axis onPick={onIndex} onHover={(i, x, y) => setHover(i === null ? null : { i, x, y: y + 132, chart: 1 })} hatchId={hatchId} />
      </figure>
      {h && hover ? (
        <ChartTooltip x={hover.x} y={hover.y} containerWidth={width}>
          <div className="mb-1 max-w-56 truncate text-fg">{timeline.steps[hover.i].label}</div>
          {ok(h) ? (
            <>
              <TipRow value={`${h.U.toFixed(2)} bits`} label="U" />
              <TipRow value={String(h.sumK)} label="Σk" />
              <TipRow value={String(h.unresolved)} label="unresolved" />
            </>
          ) : (
            <TipRow value={VALIDITY_TEXT[h.validity]} label="not interpreted" />
          )}
        </ChartTooltip>
      ) : null}
      <div className="flex items-center gap-1">
        <IconButton label="Previous step" onClick={() => onIndex(Math.max(0, index - 1))} disabled={index === 0}>
          <IconStepBack />
        </IconButton>
        <input
          type="range"
          min={0}
          max={last}
          value={index}
          onChange={(e) => onIndex(Number(e.target.value))}
          aria-label="Timeline step"
          aria-valuetext={`Step ${index} of ${last}: ${timeline.steps[index].label}`}
          className="min-w-0 flex-1 accent-[var(--accent)]"
        />
        <IconButton label="Next step" onClick={() => onIndex(Math.min(last, index + 1))} disabled={index === last}>
          <IconStepForward />
        </IconButton>
      </div>
      <p className="text-[12px] text-fg-2" role="status" data-testid="timeline-status">
        <span className="font-mono text-fg-3 num-tabular">
          {index}/{last}
        </span>{' '}
        {timeline.steps[index].label}
        {' · '}
        {ok(p) ? (
          <span className="font-mono num-tabular">
            U {p.U.toFixed(2)} bits{both ? delta(p.U, prev!.U) : ''} · Σk {p.sumK}
            {both ? delta(p.sumK, prev!.sumK, 0) : ''}
          </span>
        ) : (
          <span>not interpreted: {p.reason ?? VALIDITY_TEXT[p.validity]}</span>
        )}
        {timeline.steps[index].cells.length ? ` · affected: ${timeline.steps[index].cells.length} cell${timeline.steps[index].cells.length === 1 ? '' : 's'} (outlined)` : ''}
      </p>
      <p className="text-[11px] text-fg-3">
        {timeline.basis}. Erasing, undoing and mistakes can raise U; the line is not forced to fall. Hatched intervals have no valid interpretation.
      </p>
      <details className="text-[12px]">
        <summary className="cursor-pointer text-fg-2">Table of all {s.length} states</summary>
        <div className="mt-2">
          <DataTable
            caption="U and Σk at each state"
            rowKey={(r) => String(r.i)}
            rows={s.map((q, i) => ({ i, q }))}
            onRow={(r) => onIndex(r.i)}
            columns={[
              { key: 'i', header: 'Step', numeric: true, cell: (r) => r.i },
              { key: 'l', header: 'State', cell: (r) => timeline.steps[r.i].label },
              { key: 'u', header: 'U (bits)', numeric: true, cell: (r) => (ok(r.q) ? r.q.U.toFixed(2) : '—') },
              { key: 'k', header: 'Σk', numeric: true, cell: (r) => (ok(r.q) ? r.q.sumK : '—') },
              { key: 'v', header: 'Validity', cell: (r) => VALIDITY_TEXT[r.q.validity] },
            ]}

          />
        </div>
      </details>
    </div>
  );
}
