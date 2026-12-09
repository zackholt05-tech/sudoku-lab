/**
 * Distribution of measured benchmark times: one row per configuration, one
 * dot per measured run on a log time axis, with the median marked. Runs
 * that hit the budget are drawn as hollow triangles at the budget line, since
 * their true time is unknown (censored). Warm-up runs are not shown.
 */
'use client';

import { scaleLog } from 'd3-scale';
import { useState } from 'react';
import type { BenchmarkRecord, SummaryRow } from '@/domain/solvers/benchmark';
import { useWidth } from '@/components/charts/frame';
import { LANE_COLOR } from './ConfigEditor';

export const fmtTime = (ms: number | null): string => (ms === null ? '—' : ms < 1 ? ms.toFixed(3) : ms < 10 ? ms.toFixed(2) : ms < 1000 ? ms.toFixed(1) : Math.round(ms).toLocaleString('en-US'));

const FINISHED = new Set(['solved', 'unsatisfiable', 'stalled']);

/** Deterministic vertical jitter in [-1, 1] from a run's sequence number. */
const jitter = (n: number) => (((n * 2654435761) >>> 0) / 0xffffffff) * 2 - 1;

export function BenchmarkChart({ records, pooled, labels, budgetMs, resolutionMs }: { records: BenchmarkRecord[]; pooled: SummaryRow[]; labels: string[]; budgetMs: number; resolutionMs: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<BenchmarkRecord | null>(null);
  const measured = records.filter((r) => !r.warmup);
  const rowH = 44;
  const m = { top: 8, right: 16, bottom: 34, left: 12 };
  const height = m.top + m.bottom + labels.length * rowH;
  const times = measured.filter((r) => FINISHED.has(r.status)).map((r) => r.elapsedComputeMs);
  // Times of 0 (under one timer step) sit at the left edge.
  const positive = times.filter((t) => t > 0);
  const lo = Math.max(1e-4, Math.min(resolutionMs > 0 ? resolutionMs * 0.5 : 0.001, ...positive) * 0.7);
  const hi = Math.max(budgetMs, ...times) * 1.3;
  const x = scaleLog()
    .domain([lo, hi])
    .range([m.left, Math.max(m.left + 1, width - m.right)]);
  const ticks = x.ticks(6).filter((t) => {
    const e = Math.log10(t);
    return Math.abs(e - Math.round(e)) < 1e-9;
  });
  const rowY = (i: number) => m.top + i * rowH + rowH / 2;

  return (
    <div ref={ref} className="relative w-full">
      {width ? (
        <svg width={width} height={height} role="img" aria-label="Measured compute time per run, by configuration, on a log scale">
          {ticks.map((t) => (
            <g key={t} transform={`translate(${x(t)},0)`} aria-hidden>
              <line y1={m.top} y2={height - m.bottom} stroke="var(--viz-grid)" shapeRendering="crispEdges" />
              <text y={height - m.bottom + 14} textAnchor="middle" className="fill-fg-3 font-mono text-[10px]">
                {t >= 1000 ? `${t / 1000} s` : `${t} ms`}
              </text>
            </g>
          ))}
          <g aria-hidden>
            <line x1={x(budgetMs)} x2={x(budgetMs)} y1={m.top} y2={height - m.bottom} stroke="var(--warn)" strokeDasharray="3 3" />
            <text x={x(budgetMs) - 4} y={height - m.bottom + 28} textAnchor="end" className="fill-fg-3 text-[10px]">
              budget
            </text>
            {resolutionMs > 0 && x(resolutionMs * 2) > m.left ? (
              <>
                <rect x={m.left} y={m.top} width={Math.max(0, x(resolutionMs * 2) - m.left)} height={height - m.top - m.bottom} fill="var(--viz-mask)" opacity={0.6} />
                <text x={m.left + 2} y={height - m.bottom + 28} className="fill-fg-3 text-[10px]">
                  below timer resolution
                </text>
              </>
            ) : null}
          </g>
          {labels.map((label, ci) => {
            const row = measured.filter((r) => r.configIndex === ci);
            const med = pooled.find((p) => p.configIndex === ci)?.medianMs ?? null;
            const y = rowY(ci);
            return (
              <g key={ci}>
                <text x={m.left} y={y - rowH / 2 + 11} className="fill-fg-2 text-[11px]">
                  {label}
                </text>
                {row.map((r) => {
                  // Measurements below the axis floor (including 0) are drawn at the floor.
                  const done = FINISHED.has(r.status);
                  const cx = x(done ? Math.max(lo, r.elapsedComputeMs) : budgetMs);
                  const cy = y + 6 + jitter(r.sequence) * 7;
                  return done ? (
                    <rect
                      key={r.sequence}
                      x={cx - 2.75}
                      y={cy - 2.75}
                      width={5.5}
                      height={5.5}
                      fill={LANE_COLOR[ci]}
                      fillOpacity={0.75}
                      stroke="var(--panel)"
                      strokeWidth={1}
                      onPointerEnter={() => setHover(r)}
                      onPointerLeave={() => setHover(null)}
                    />
                  ) : (
                    <path
                      key={r.sequence}
                      d={`M${cx},${cy - 4}L${cx + 4},${cy + 3}L${cx - 4},${cy + 3}Z`}
                      fill="none"
                      stroke={LANE_COLOR[ci]}
                      strokeWidth={1.5}
                      onPointerEnter={() => setHover(r)}
                      onPointerLeave={() => setHover(null)}
                    />
                  );
                })}
                {med !== null ? <line x1={x(Math.max(lo, med))} x2={x(Math.max(lo, med))} y1={y - 4} y2={y + 16} stroke="var(--fg)" strokeWidth={2} /> : null}
              </g>
            );
          })}
        </svg>
      ) : null}
      {hover ? (
        <div role="status" className="pointer-events-none absolute top-0 right-0 border border-line bg-elevated px-2.5 py-1.5 text-[11px] text-fg-2 shadow">
          <div className="font-mono text-fg">{fmtTime(hover.elapsedComputeMs)} ms</div>
          <div>
            {labels[hover.configIndex]} · {hover.puzzleLabel}
          </div>
          <div className="text-fg-3">
            round {hover.round + 1} · {hover.status}
          </div>
        </div>
      ) : null}
      <p className="mt-1 text-[11px] text-fg-3">Dots: finished runs. Hollow triangles: stopped at the budget (true time unknown). Bar: median of finished runs.</p>
    </div>
  );
}
