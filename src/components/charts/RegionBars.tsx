/**
 * Nine bars for one family of regions (rows, columns or boxes), one series in
 * slot-1 color, value at the bar tip. Bars without data are shown as "—".
 */
'use client';

import { scaleLinear } from 'd3-scale';
import { useWidth } from './frame';

export interface RegionBar {
  label: string;
  value: number | null;
  detail: string;
}

export function RegionBars({ title, bars, format, max }: { title: string; bars: RegionBar[]; format: (v: number) => string; max: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const labelW = 30;
  const valueW = 52;
  const iw = Math.max(0, width - labelW - valueW);
  const x = scaleLinear().domain([0, max || 1]).range([0, iw]);
  const rowH = 20;
  return (
    <figure ref={ref} className="min-w-0">
      <figcaption className="mb-1.5 text-[11px] text-fg-3">{title}</figcaption>
      {width > 0 ? (
        <svg width={width} height={bars.length * rowH} role="list" aria-label={title}>
          {bars.map((b, i) => (
            <g key={b.label} transform={`translate(0,${i * rowH})`} role="listitem" aria-label={`${b.label}: ${b.value === null ? 'no data' : format(b.value)}, ${b.detail}`}>
              <title>{`${b.label}: ${b.value === null ? 'no data' : format(b.value)} (${b.detail})`}</title>
              <text x={0} y={rowH / 2} dy="0.32em" className="fill-fg-3 font-mono text-[10px]">
                {b.label}
              </text>
              <line x1={labelW} x2={labelW} y1={2} y2={rowH - 2} stroke="var(--viz-axis)" />
              {b.value !== null ? (
                <path
                  d={`M${labelW},${4}h${Math.max(0, x(b.value) - 4)}a4,4 0 0 1 4,4v${rowH - 16}a4,4 0 0 1 -4,4h${-Math.max(0, x(b.value) - 4)}z`}
                  fill="var(--viz-cat-1)"
                />
              ) : null}
              <text x={labelW + (b.value !== null ? x(b.value) : 0) + 6} y={rowH / 2} dy="0.32em" className="fill-fg-2 font-mono text-[10px] num-tabular">
                {b.value === null ? '—' : format(b.value)}
              </text>
            </g>
          ))}
        </svg>
      ) : null}
    </figure>
  );
}
