/**
 * One session on its active-time axis, one lane per kind of activity, with
 * stall excess shaded. Every mark is an observed event; selecting one opens
 * Review at that event. Arrow keys step through events, Enter opens.
 */
'use client';

import { scaleLinear } from 'd3-scale';
import { type KeyboardEvent, useMemo, useState } from 'react';
import type { SessionMetrics, TimelineItem, TimelineKind } from '@/domain/metrics/session-metrics';
import { cellLabel } from '@/domain/sudoku/core';
import { AxisBottom, ChartTooltip, TipRow, durationTicks, fmtMs, useWidth } from './frame';

interface Lane {
  key: string;
  label: string;
  kinds: TimelineKind[];
  color: string;
}

const LANES: Lane[] = [
  { key: 'place', label: 'Placements', kinds: ['place'], color: 'var(--viz-cat-1)' },
  { key: 'mistake', label: 'Mistakes', kinds: ['mistake'], color: 'var(--err)' },
  { key: 'notes', label: 'Notes', kinds: ['note-add', 'note-remove'], color: 'var(--viz-cat-3)' },
  { key: 'edits', label: 'Erase · undo', kinds: ['erase', 'undo', 'redo'], color: 'var(--fg-2)' },
  { key: 'assist', label: 'Hints', kinds: ['hint-request', 'hint', 'reveal'], color: 'var(--viz-cat-4)' },
  { key: 'session', label: 'Pause · other', kinds: ['pause', 'resume', 'setting', 'complete', 'abandon'], color: 'var(--fg-3)' },
];

export const KIND_TEXT: Record<TimelineKind, string> = {
  place: 'Placement',
  mistake: 'Incorrect placement',
  erase: 'Erase',
  'note-add': 'Note added',
  'note-remove': 'Note removed',
  hint: 'Hint applied',
  reveal: 'Cell revealed',
  undo: 'Undo',
  redo: 'Redo',
  'hint-request': 'Hint requested',
  pause: 'Paused',
  resume: 'Resumed',
  setting: 'Setting changed',
  complete: 'Completed',
  abandon: 'Abandoned',
};

const M = { top: 6, right: 14, bottom: 40, left: 96 };
const LANE_H = 22;

export function SessionTimeline({
  metrics,
  onOpen,
  cursorT,
  actionLabel = 'open the event in Review',
}: {
  metrics: SessionMetrics;
  onOpen: (seq: number) => void;
  /** Active time of the replay position, drawn as a cursor. */
  cursorT?: number;
  actionLabel?: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const iw = Math.max(0, width - M.left - M.right);
  const ih = LANES.length * LANE_H;
  const x = scaleLinear().domain([0, Math.max(1000, metrics.activeMs)]).range([0, iw]);
  const xTicks = durationTicks(metrics.activeMs, Math.max(2, Math.floor(iw / 90))).ticks.filter((v) => v <= Math.max(1000, metrics.activeMs));
  const items = metrics.timeline;
  const laneOf = useMemo(() => {
    const m = new Map<TimelineKind, number>();
    LANES.forEach((l, i) => l.kinds.forEach((k) => m.set(k, i)));
    return m;
  }, []);

  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    if (!items.length) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const d = e.key === 'ArrowRight' ? 1 : -1;
      setActive((a) => (a === null ? (d > 0 ? 0 : items.length - 1) : Math.min(items.length - 1, Math.max(0, a + d))));
    } else if (e.key === 'Enter' && active !== null) onOpen(items[active].seq);
    else if (e.key === 'Escape') setActive(null);
  };

  const a = active !== null ? items[active] : null;
  return (
    <div ref={ref} className="relative">
      {width > 0 ? (
        <svg
          width={width}
          height={ih + M.top + M.bottom}
          role="img"
          tabIndex={0}
          aria-label={`Session timeline: ${items.length} events over ${fmtMs(metrics.activeMs)} of active time. Arrow keys step through events; Enter to ${actionLabel}.`}
          onKeyDown={onKey}
          onBlur={() => setActive(null)}
          className="block outline-none focus-visible:outline-1 focus-visible:outline-accent"
        >
          <defs>
            <pattern id="stall-hatch" width={5} height={5} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <line x1={0} y1={0} x2={0} y2={5} stroke="var(--fg-3)" strokeWidth={1} strokeOpacity={0.5} />
            </pattern>
          </defs>
          <g transform={`translate(${M.left},${M.top})`}>
            {LANES.map((l, i) => (
              <g key={l.key} transform={`translate(0,${i * LANE_H})`}>
                <line x1={0} x2={iw} y1={LANE_H / 2} y2={LANE_H / 2} stroke="var(--viz-grid)" />
                <text x={-10} y={LANE_H / 2} dy="0.32em" textAnchor="end" className="fill-fg-3 text-[10px]">
                  {l.label}
                </text>
              </g>
            ))}
            {metrics.stalls.spans.map((s, i) => (
              <rect key={i} x={x(s.start)} y={0} width={Math.max(1, x(s.end) - x(s.start))} height={ih} fill="url(#stall-hatch)">
                <title>{`Stall excess ${fmtMs(s.end - s.start)} (gap from ${fmtMs(s.gapStart)})`}</title>
              </rect>
            ))}
            {items.map((it, i) => {
              const lane = laneOf.get(it.kind) ?? LANES.length - 1;
              const color = LANES[lane].color;
              const cy = lane * LANE_H + LANE_H / 2;
              return <Mark key={it.seq} item={it} cx={x(it.t)} cy={cy} color={color} active={i === active} />;
            })}
            {cursorT !== undefined ? <line x1={x(cursorT)} x2={x(cursorT)} y1={-4} y2={ih + 4} stroke="var(--accent)" strokeWidth={2} /> : null}
            <rect
              width={iw}
              height={ih}
              fill="transparent"
              onPointerMove={(e) => {
                const box = e.currentTarget.getBoundingClientRect();
                const px = e.clientX - box.left;
                const lane = Math.floor((e.clientY - box.top) / LANE_H);
                let best: number | null = null;
                let bestD = 12;
                items.forEach((it, i) => {
                  if ((laneOf.get(it.kind) ?? LANES.length - 1) !== lane) return;
                  const d = Math.abs(x(it.t) - px);
                  if (d < bestD) [best, bestD] = [i, d];
                });
                setActive(best);
              }}
              onPointerLeave={() => setActive(null)}
              onClick={() => a && onOpen(a.seq)}
              style={{ cursor: a ? 'pointer' : 'default' }}
            />
            <AxisBottom scale={x} height={ih} tickValues={xTicks} format={(v) => fmtMs(v)} label="active time" />
          </g>
        </svg>
      ) : (
        <div style={{ height: ih + M.top + M.bottom }} />
      )}
      {a ? (
        <ChartTooltip x={M.left + x(a.t)} y={M.top + (laneOf.get(a.kind) ?? 0) * LANE_H + LANE_H / 2} containerWidth={width}>
          <TipRow value={KIND_TEXT[a.kind]} label={a.cell !== undefined ? cellLabel(a.cell) : ''} />
          {a.value ? <TipRow value={a.value} label="digit" /> : null}
          <div className="mt-1 text-[11px] text-fg-3 num-tabular">
            #{a.seq} · {fmtMs(a.t)} · click to {cursorT !== undefined ? 'jump here' : 'review'}
          </div>
        </ChartTooltip>
      ) : null}
    </div>
  );
}

function Mark({ item, cx, cy, color, active }: { item: TimelineItem; cx: number; cy: number; color: string; active: boolean }) {
  const k = item.kind;
  const w = active ? 3 : 1.5;
  if (k === 'note-add') return <line x1={cx} x2={cx} y1={cy - 7} y2={cy} stroke={color} strokeWidth={w} />;
  if (k === 'note-remove') return <line x1={cx} x2={cx} y1={cy} y2={cy + 7} stroke={color} strokeWidth={w} />;
  if (k === 'mistake' || k === 'reveal') return <path d={`M${cx - 4},${cy - 4}L${cx + 4},${cy + 4}M${cx + 4},${cy - 4}L${cx - 4},${cy + 4}`} stroke={color} strokeWidth={active ? 3 : 2} />;
  if (k === 'hint-request' || k === 'pause' || k === 'setting') {
    const s = active ? 4 : 3;
    return <rect x={cx - s} y={cy - s} width={2 * s} height={2 * s} fill="var(--panel)" stroke={color} strokeWidth={1.5} />;
  }
  return <line x1={cx} x2={cx} y1={cy - 7} y2={cy + 7} stroke={color} strokeWidth={w} strokeLinecap="square" />;
}
