/**
 * Shared chart chrome: responsive width, hairline axes with gridlines, a
 * value-led tooltip, the chart card with its table-view twin, and number
 * formats. Charts are plain SVG; every value they show is also available in
 * the card's table view.
 */
'use client';

import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { formatDuration } from '@/domain/sessions/clock';
import { cx } from '@/components/ui/primitives';

export interface Margin {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** Observe an element's content width (0 until measured). */
export function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const ro = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

interface LinearLike {
  (v: number): number;
  ticks(n?: number): number[];
  range(): number[];
}

export function AxisLeft({
  scale,
  width,
  ticks = 4,
  format = String,
  label,
  tickValues,
}: {
  scale: LinearLike;
  width: number;
  ticks?: number;
  format?: (v: number) => string;
  label?: string;
  tickValues?: number[];
}) {
  return (
    <g aria-hidden>
      {(tickValues ?? scale.ticks(ticks)).map((t) => (
        <g key={t} transform={`translate(0,${scale(t)})`}>
          <line x1={0} x2={width} stroke="var(--viz-grid)" strokeWidth={1} shapeRendering="crispEdges" />
          <text x={-8} dy="0.32em" textAnchor="end" className="fill-fg-3 font-mono text-[10px] num-tabular">
            {format(t)}
          </text>
        </g>
      ))}
      {label ? (
        <text x={-8} y={-10} textAnchor="end" className="fill-fg-3 text-[10px]">
          {label}
        </text>
      ) : null}
    </g>
  );
}

export function AxisBottom({
  scale,
  height,
  ticks = 5,
  format = String,
  label,
  tickValues,
}: {
  scale: LinearLike;
  height: number;
  ticks?: number;
  format?: (v: number) => string;
  label?: string;
  tickValues?: number[];
}) {
  const [x0, x1] = scale.range();
  return (
    <g transform={`translate(0,${height})`} aria-hidden>
      <line x1={x0} x2={x1} stroke="var(--viz-axis)" strokeWidth={1} shapeRendering="crispEdges" />
      {(tickValues ?? scale.ticks(ticks)).map((t) => (
        <g key={t} transform={`translate(${scale(t)},0)`}>
          <line y2={4} stroke="var(--viz-axis)" />
          <text y={16} textAnchor="middle" className="fill-fg-3 font-mono text-[10px] num-tabular">
            {format(t)}
          </text>
        </g>
      ))}
      {label ? (
        <text x={x1} y={32} textAnchor="end" className="fill-fg-3 text-[10px]">
          {label}
        </text>
      ) : null}
    </g>
  );
}

/** Tooltip positioned inside a relative container; flips to stay in bounds. */
export function ChartTooltip({ x, y, containerWidth, children }: { x: number; y: number; containerWidth: number; children: ReactNode }) {
  const left = x > containerWidth - 180 ? x - 12 : x + 12;
  return (
    <div
      role="status"
      className="pointer-events-none absolute z-10 min-w-36 border border-line bg-elevated px-2.5 py-2 text-[12px] shadow-lg"
      style={{ left, top: y, transform: `translate(${x > containerWidth - 180 ? '-100%' : '0'}, -50%)` }}
    >
      {children}
    </div>
  );
}

/** One tooltip row: value first, label second, keyed with a short line of the series color. */
export function TipRow({ value, label, color }: { value: ReactNode; label: ReactNode; color?: string }) {
  return (
    <div className="flex items-center gap-2 leading-5">
      {color ? <span aria-hidden className="inline-block h-0.5 w-3" style={{ background: color }} /> : null}
      <span className="font-medium text-fg num-tabular">{value}</span>
      <span className="text-fg-3">{label}</span>
    </div>
  );
}

export interface Column<R> {
  key: string;
  header: string;
  cell: (r: R) => ReactNode;
  numeric?: boolean;
}

export function DataTable<R>({ columns, rows, caption, rowKey, onRow }: { columns: Column<R>[]; rows: R[]; caption: string; rowKey: (r: R) => string; onRow?: (r: R) => void }) {
  return (
    <div className="relative max-h-80 overflow-auto border border-line">
      <table className="w-full border-collapse text-[12px]">
        <caption className="sr-only">{caption}</caption>
        <thead className="sticky top-0 bg-elevated">
          <tr>
            {columns.map((c) => (
              <th key={c.key} scope="col" className={cx('px-2.5 py-1.5 font-medium whitespace-nowrap text-fg-3', c.numeric ? 'text-right' : 'text-left')}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={rowKey(r)}
              className={cx('border-t border-line', onRow && 'cursor-pointer hover:bg-elevated')}
              onClick={onRow ? () => onRow(r) : undefined}
            >
              {columns.map((c) => (
                <td key={c.key} className={cx('px-2.5 py-1.5 whitespace-nowrap', c.numeric ? 'text-right font-mono num-tabular' : '')}>
                  {c.cell(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Card for one chart: title, sample note, chart/table toggle, footnote. */
export function ChartCard({
  title,
  meta,
  controls,
  table,
  footnote,
  children,
  className,
}: {
  title: string;
  meta?: ReactNode;
  controls?: ReactNode;
  table?: ReactNode;
  footnote?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const [showTable, setShowTable] = useState(false);
  return (
    <section aria-label={title} className={cx('min-w-0 border border-line bg-panel', className)}>
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-4 py-2.5">
        <h3 className="label-instrument">{title}</h3>
        {meta ? <span className="text-[12px] text-fg-3 num-tabular">{meta}</span> : null}
        <span className="flex-1" />
        {controls}
        {table ? (
          <button type="button" onClick={() => setShowTable((v) => !v)} aria-pressed={showTable} className="px-1.5 py-0.5 text-[11px] text-fg-3 hover:text-fg">
            {showTable ? 'Chart' : 'Table'}
          </button>
        ) : null}
      </header>
      <div className="p-4">{showTable && table ? table : children}</div>
      {footnote ? <p className="border-t border-line px-4 py-2 text-[11px] leading-relaxed text-fg-3">{footnote}</p> : null}
    </section>
  );
}

export const fmtMs = (ms: number): string => formatDuration(ms);

const DURATION_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200].map((s) => s * 1000);

/**
 * Clock-friendly ticks for a duration axis from 0: steps of 5 s, 1 min,
 * 5 min, … so labels read 0:00, 5:00, 10:00 rather than 3:20, 6:40.
 * `top` is the rounded-up axis maximum.
 */
export function durationTicks(maxMs: number, count = 4): { top: number; ticks: number[] } {
  const raw = Math.max(1000, maxMs) / count;
  const step = DURATION_STEPS.find((s) => s >= raw) ?? Math.ceil(raw / 3_600_000) * 3_600_000;
  const top = Math.ceil(Math.max(1000, maxMs) / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= top + 1e-6; v += step) ticks.push(v);
  return { top, ticks };
}
export const fmtSec = (ms: number): string => `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;
export const fmtPct = (v: number | null | undefined): string => (v == null ? '—' : `${Math.round(v * 100)}%`);
export const fmtDate = (iso: string): string => iso.slice(0, 10);

/** Ordinal color per difficulty (Easy → Expert); never used for identity of unordered things. */
export const LABEL_COLOR: Record<string, string> = {
  easy: 'var(--viz-ord-1)',
  medium: 'var(--viz-ord-2)',
  hard: 'var(--viz-ord-3)',
  expert: 'var(--viz-ord-4)',
};
/** Secondary encoding for difficulty in scatter plots. */
export const LABEL_SHAPE: Record<string, 'plus' | 'square' | 'triangle' | 'diamond'> = {
  easy: 'plus',
  medium: 'square',
  hard: 'triangle',
  expert: 'diamond',
};

export function Marker({ shape, x, y, r = 4.5, fill }: { shape: keyof typeof SHAPES; x: number; y: number; r?: number; fill: string }) {
  return <path d={SHAPES[shape](r)} transform={`translate(${x},${y})`} fill={fill} stroke="var(--panel)" strokeWidth={2} paintOrder="stroke" />;
}
const SHAPES = {
  plus: (r: number) => {
    const a = r * 1.05;
    const b = r * 0.38;
    return `M${-b},${-a}h${2 * b}v${a - b}h${a - b}v${2 * b}h${b - a}v${a - b}h${-2 * b}v${b - a}h${b - a}v${-2 * b}h${a - b}z`;
  },
  square: (r: number) => `M${-r * 0.9},${-r * 0.9}h${r * 1.8}v${r * 1.8}h${-r * 1.8}z`,
  triangle: (r: number) => `M0,${-r * 1.1}L${r * 1.05},${r * 0.75}H${-r * 1.05}z`,
  diamond: (r: number) => `M0,${-r * 1.2}L${r * 1.05},0L0,${r * 1.2}L${-r * 1.05},0z`,
};
