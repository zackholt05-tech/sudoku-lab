/**
 * The Sudoku constraint graph: 81 nodes at their board coordinates and the
 * 810 peer edges, each keeping its relation types (row, column, box). Pairs
 * that share two relations are drawn as parallel strokes; edges that would
 * pass through another node are drawn as arcs. The default view shows the
 * selected cell's 20 neighbours; the full view filters by relation.
 */
'use client';

import { useId, useMemo, useRef, useState } from 'react';
import { type CellInfo, describeCell } from '@/domain/candidates/information';
import { CELLS, PEERS, PEER_EDGES, REL_BOX, REL_COL, REL_ROW, cellLabel, colOf, rowOf } from '@/domain/sudoku/core';
import { hStep, seqFill, seqInk } from '@/components/info/scales';
import { useWidth } from '@/components/charts/frame';
import { Button, SegmentedControl, Switch } from '@/components/ui/primitives';

const REL = [
  { bit: REL_ROW, name: 'row', label: 'Row', color: 'var(--viz-cat-1)', dash: undefined },
  { bit: REL_COL, name: 'col', label: 'Column', color: 'var(--viz-cat-4)', dash: '5 3' },
  { bit: REL_BOX, name: 'box', label: 'Box', color: 'var(--viz-cat-3)', dash: '1.5 2.5' },
] as const;

type Mode = 'neighbourhood' | 'full';

function strokePath(a: number, b: number, offset: number, cs: number): string {
  const x1 = (colOf(a) + 0.5) * cs;
  const y1 = (rowOf(a) + 0.5) * cs;
  const x2 = (colOf(b) + 0.5) * cs;
  const y2 = (rowOf(b) + 0.5) * cs;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  const nx = -dy / len;
  const ny = dx / len;
  const dr = Math.abs(rowOf(a) - rowOf(b));
  const dc = Math.abs(colOf(a) - colOf(b));
  // A straight segment would cross another node's centre: same line two or more apart, or a box diagonal.
  const crosses = (dr === 0 && dc >= 2) || (dc === 0 && dr >= 2) || (dr === 2 && dc === 2);
  const ox = nx * offset;
  const oy = ny * offset;
  if (!crosses) return `M${x1 + ox},${y1 + oy}L${x2 + ox},${y2 + oy}`;
  const h = Math.min(0.42 * cs + 0.06 * len, 1.6 * cs);
  const cx = (x1 + x2) / 2 + nx * (h + offset);
  const cy = (y1 + y2) / 2 + ny * (h + offset);
  return `M${x1 + ox},${y1 + oy}Q${cx},${cy} ${x2 + ox},${y2 + oy}`;
}

export function ConstraintGraph({ cells, selected, onSelect }: { cells: CellInfo[]; selected: number; onSelect: (cell: number) => void }) {
  const hatch = useId().replace(/:/g, '');
  const [ref, width] = useWidth<HTMLDivElement>();
  const [mode, setMode] = useState<Mode>('neighbourhood');
  const [filters, setFilters] = useState({ row: true, col: true, box: true });
  const [coords, setCoords] = useState(false);
  const [view, setView] = useState({ k: 1, x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);
  const size = Math.min(width, 560);
  const cs = size / 9;
  const mask = (filters.row ? REL_ROW : 0) | (filters.col ? REL_COL : 0) | (filters.box ? REL_BOX : 0);
  const edges = useMemo(
    () => (mode === 'neighbourhood' ? PEER_EDGES.filter((e) => e.a === selected || e.b === selected) : PEER_EDGES).filter((e) => e.relations & mask),
    [mode, selected, mask],
  );
  const neighbours = new Set(PEERS[selected]);
  const zoom = (f: number) =>
    setView((v) => {
      const k = Math.max(1, Math.min(4, v.k * f));
      const c = size / 2;
      return k === 1 ? { k, x: 0, y: 0 } : { k, x: c - ((c - v.x) * k) / v.k, y: c - ((c - v.y) * k) / v.k };
    });
  const relOf = (p: number) => PEER_EDGES.find((e) => (e.a === selected && e.b === p) || (e.b === selected && e.a === p))!.relations;
  const strokeW = mode === 'neighbourhood' ? 1.8 : 0.9;
  const twoRel = PEER_EDGES.filter((e) => e.relations === (REL_ROW | REL_BOX) || e.relations === (REL_COL | REL_BOX)).length;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <SegmentedControl
          size="sm"
          label="Graph view"
          value={mode}
          options={[
            { value: 'neighbourhood', label: 'Selected cell' },
            { value: 'full', label: 'Whole graph' },
          ]}
          onChange={setMode}
        />
        {REL.map((r) => (
          <Switch key={r.name} label={r.label} checked={filters[r.name]} onChange={(v) => setFilters((f) => ({ ...f, [r.name]: v }))} />
        ))}
        <Switch label="Coordinates" checked={coords} onChange={setCoords} />
        <span className="flex-1" />
        <Button size="sm" variant="ghost" onClick={() => zoom(1.5)} aria-label="Zoom in">
          +
        </Button>
        <Button size="sm" variant="ghost" onClick={() => zoom(1 / 1.5)} aria-label="Zoom out" disabled={view.k === 1}>
          −
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setView({ k: 1, x: 0, y: 0 })} disabled={view.k === 1 && !view.x && !view.y}>
          Reset
        </Button>
      </div>
      <div ref={ref} className="relative">
        {size > 0 ? (
          <svg
            width={size}
            height={size}
            role="img"
            aria-label={`Constraint graph, ${mode === 'neighbourhood' ? `the ${PEERS[selected].length} neighbours of ${cellLabel(selected)}` : 'all nodes'}, ${edges.length} edges shown. The lists below give the same information.`}
            className="touch-none border border-line bg-panel"
            onPointerDown={(e) => {
              if (view.k === 1) return;
              drag.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y };
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (!d) return;
              const lim = size * (view.k - 1);
              setView((v) => ({ ...v, x: Math.max(-lim, Math.min(0, d.vx + e.clientX - d.x)), y: Math.max(-lim, Math.min(0, d.vy + e.clientY - d.y)) }));
            }}
            onPointerUp={() => (drag.current = null)}
          >
            <defs>
              <pattern id={hatch} width={5} height={5} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <rect width={5} height={5} fill="var(--viz-mask)" />
                <line x1={0} y1={0} x2={0} y2={5} stroke="var(--err)" strokeWidth={1.2} />
              </pattern>
            </defs>
            <g transform={`translate(${view.x},${view.y}) scale(${view.k})`}>
              {[1, 2].map((i) => (
                <g key={i} stroke="var(--line)" strokeWidth={1 / view.k}>
                  <line x1={i * 3 * cs} x2={i * 3 * cs} y1={0} y2={size} />
                  <line y1={i * 3 * cs} y2={i * 3 * cs} x1={0} x2={size} />
                </g>
              ))}
              <g fill="none" strokeLinecap="square" opacity={mode === 'full' ? 0.55 : 1}>
                {edges.map((e) => {
                  const rels = REL.filter((r) => e.relations & r.bit & mask);
                  return rels.map((r, j) => (
                    <path
                      key={`${e.a}-${e.b}-${r.name}`}
                      d={strokePath(e.a, e.b, rels.length > 1 ? (j === 0 ? -1.8 : 1.8) / view.k : 0, cs)}
                      stroke={r.color}
                      strokeWidth={strokeW / view.k}
                      strokeDasharray={r.dash}
                    />
                  ));
                })}
              </g>
              {cells.map((c) => {
                const x = (colOf(c.cell) + 0.5) * cs;
                const y = (rowOf(c.cell) + 0.5) * cs;
                const open = c.status === 'open';
                const s = open ? hStep(c.h!) : 0;
                const isSel = c.cell === selected;
                const near = mode === 'neighbourhood' && neighbours.has(c.cell);
                const fill = open ? seqFill(s) : c.status === 'dead' ? `url(#${hatch})` : 'var(--panel)';
                const text = coords ? `${rowOf(c.cell) + 1}${colOf(c.cell) + 1}` : c.value ? String(c.value) : open ? String(c.k) : '0';
                return (
                  <g key={c.cell} onClick={() => onSelect(c.cell)} style={{ cursor: 'pointer' }}>
                    <rect
                      x={x - cs * 0.27}
                      y={y - cs * 0.27}
                      width={cs * 0.54}
                      height={cs * 0.54}
                      fill={fill}
                      stroke={isSel ? 'var(--accent)' : c.status === 'conflict' ? 'var(--err)' : near ? 'var(--fg)' : 'var(--line-strong)'}
                      strokeWidth={(isSel ? 3 : near ? 1.5 : 1) / view.k}
                      opacity={mode === 'neighbourhood' && !isSel && !near ? 0.45 : 1}
                    />
                    <text
                      x={x}
                      y={y}
                      dy="0.35em"
                      textAnchor="middle"
                      className="font-mono num-tabular"
                      style={{ fontSize: Math.max(8, cs * (coords ? 0.2 : 0.26)), fill: open && !coords ? seqInk(s) : c.status === 'conflict' ? 'var(--err)' : 'var(--fg)' }}
                      opacity={mode === 'neighbourhood' && !isSel && !near ? 0.6 : 1}
                    >
                      {text}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-fg-3" aria-hidden>
        {REL.map((r) => (
          <span key={r.name} className="flex items-center gap-1.5">
            <svg width={22} height={6}>
              <line x1={1} x2={21} y1={3} y2={3} stroke={r.color} strokeWidth={2} strokeDasharray={r.dash} strokeLinecap="square" />
            </svg>
            {r.label}
          </span>
        ))}
        <span>Nodes: filled by uncertainty (number = candidates), unfilled = resolved (number = digit), hatched = no candidate.</span>
      </div>
      <p className="text-[12px] text-fg-2" data-testid="graph-counts">
        {CELLS} nodes · {PEER_EDGES.length} unique edges ({PEER_EDGES.filter((e) => e.relations & REL_ROW).length} row,{' '}
        {PEER_EDGES.filter((e) => e.relations & REL_COL).length} column, {PEER_EDGES.filter((e) => e.relations & REL_BOX).length} box relations; {twoRel} pairs share
        two relations) · {PEERS[selected].length} neighbours per cell · showing {edges.length} edge{edges.length === 1 ? '' : 's'}.
      </p>
      {mode === 'neighbourhood' ? (
        <div className="text-[12px] text-fg-2">
          <h4 className="label-instrument mb-1">Neighbours of {cellLabel(selected)}</h4>
          <ul className="space-y-0.5">
            {REL.map((r) => {
              const list = PEERS[selected].filter((p) => relOf(p) & r.bit);
              return (
                <li key={r.name}>
                  <span className="text-fg-3">{r.label} ({list.length}):</span> {list.map(cellLabel).join(', ')}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
      <details className="text-[12px]">
        <summary className="cursor-pointer text-fg-2">All 81 nodes</summary>
        <ul className="mt-2 grid max-h-64 gap-1 overflow-auto sm:grid-cols-2">
          {cells.map((c) => (
            <li key={c.cell}>
              <button type="button" className="text-left text-fg-2 hover:text-fg aria-[current=true]:text-accent" aria-current={c.cell === selected} onClick={() => onSelect(c.cell)}>
                {describeCell(c)}
              </button>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
