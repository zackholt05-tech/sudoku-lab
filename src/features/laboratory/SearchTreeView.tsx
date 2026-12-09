/**
 * The bounded search tree: one dot per search decision, laid out left to
 * right in the order search made them and top to bottom by depth, with a
 * line to the decision it extends. Solution paths, abandoned branches and
 * the branch still open at the current step are distinguished by colour and
 * shape; decisions after the current step are faint. Clicking a decision
 * moves playback to it. The tree is computed in the worker and capped; the
 * caption says how much is shown.
 */
'use client';

import { useMemo } from 'react';
import { cellLabel } from '@/domain/sudoku/core';
import type { SearchTree } from '@/domain/solvers/tree';
import { useWidth } from '@/components/charts/frame';

const COLOR = { solution: 'var(--ok)', failed: 'var(--fg-3)', open: 'var(--accent)' } as const;

function lastAtOrBefore(events: Int32Array, position: number): number {
  let lo = 0;
  let hi = events.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (events[mid] < position) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

export function SearchTreeView({ tree, position, onSeek, label }: { tree: SearchTree; position: number; onSeek: (p: number) => void; label: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const height = Math.min(320, 40 + tree.maxDepth * 10);
  const m = { top: 12, right: 10, bottom: 14, left: 10 };
  const iw = Math.max(1, width - m.left - m.right);
  const ih = height - m.top - m.bottom;
  const x = (i: number) => m.left + (tree.kept <= 1 ? iw / 2 : (i / (tree.kept - 1)) * iw);
  const y = (d: number) => m.top + (tree.maxDepth <= 1 ? 0 : ((d - 1) / (tree.maxDepth - 1)) * ih);
  const current = lastAtOrBefore(tree.event, position);

  const edges = useMemo(() => {
    if (!width) return { past: '', future: '' };
    let past = '';
    let future = '';
    for (let i = 0; i < tree.kept; i++) {
      const p = tree.parent[i];
      if (p < 0) continue;
      const seg = `M${x(p).toFixed(1)},${y(tree.depth[p]).toFixed(1)}L${x(i).toFixed(1)},${y(tree.depth[i]).toFixed(1)}`;
      if (tree.event[i] < position) past += seg;
      else future += seg;
    }
    return { past, future };
    // x and y depend only on width, height and the tree.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tree, width, height, position]);

  if (!tree.kept) return <p className="text-[13px] text-fg-3">No search decisions were made{tree.traceTruncated ? ' in the recorded part of the trace' : ''}.</p>;

  return (
    <div className="space-y-2">
      <div ref={ref} className="w-full">
        {width ? (
          <svg width={width} height={height} role="img" aria-label={label}>
            <path d={edges.future} stroke="var(--line)" strokeWidth={1} fill="none" />
            <path d={edges.past} stroke="var(--line-strong)" strokeWidth={1} fill="none" />
            {Array.from({ length: tree.kept }, (_, i) => {
              const past = tree.event[i] < position;
              const st = tree.state[i];
              const isCur = i === current;
              return (
                <g key={i} onClick={() => onSeek(tree.event[i] + 1)} className="cursor-pointer">
                  <title>{`${cellLabel(tree.cell[i])} = ${tree.digit[i]} at depth ${tree.depth[i]} (${st === 'failed' ? 'abandoned' : st === 'solution' ? 'on a solution path' : 'open'})`}</title>
                  {st === 'failed' ? (
                    <rect x={x(i) - 2} y={y(tree.depth[i]) - 2} width={4} height={4} fill={COLOR[st]} opacity={past ? 0.9 : 0.25} />
                  ) : (
                    <rect x={x(i) - (st === 'solution' ? 2.75 : 2.25)} y={y(tree.depth[i]) - (st === 'solution' ? 2.75 : 2.25)} width={st === 'solution' ? 5.5 : 4.5} height={st === 'solution' ? 5.5 : 4.5} fill={COLOR[st]} opacity={past ? 1 : 0.25} />
                  )}
                  {isCur ? <rect x={x(i) - 5.5} y={y(tree.depth[i]) - 5.5} width={11} height={11} fill="none" stroke="var(--accent)" strokeWidth={2} /> : null}
                </g>
              );
            })}
          </svg>
        ) : null}
      </div>
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-fg-3">
        <span>
          <span className="mr-1 inline-block h-2 w-2 bg-[var(--ok)] align-middle" />
          solution path
        </span>
        <span>
          <span className="mr-1 inline-block h-2 w-2 bg-[var(--fg-3)] align-middle" />
          abandoned
        </span>
        <span>
          <span className="mr-1 inline-block h-2 w-2 bg-[var(--accent)] align-middle" />
          open at the end of the trace
        </span>
        <span>
          {tree.truncated
            ? `Showing the first ${tree.kept.toLocaleString('en-US')} of ${tree.total.toLocaleString('en-US')} decisions in the trace.`
            : `${tree.total.toLocaleString('en-US')} decision${tree.total === 1 ? '' : 's'}, max depth ${tree.maxDepth}.`}
          {tree.traceTruncated ? ' The trace itself was cut short, so later decisions are not shown.' : ''}
        </span>
      </p>
    </div>
  );
}
