/**
 * Attention for the transformer: which layer and head (or the mean of the
 * heads) to draw, as the selected cell's weights over the board. Labelled
 * as what it is: where a layer's attention went, not why the model chose a
 * digit.
 */
'use client';

import { cellLabel } from '@/domain/sudoku/core';
import type { OutputTensor } from '@/ml/runtime';
import { SegmentedControl, Switch } from '@/components/ui/primitives';

export interface AttentionPick {
  on: boolean;
  layer: number;
  head: number | 'mean';
}

/** The query cell's attention weights (81) for one layer and head, or the heads' mean. Shape [1, layers, heads, 81, 81]. */
export function attentionRow(t: OutputTensor, pick: AttentionPick, query: number): Float32Array {
  const [, , heads] = t.dims;
  const out = new Float32Array(81);
  const hs = pick.head === 'mean' ? Array.from({ length: heads }, (_, h) => h) : [pick.head];
  for (const h of hs) {
    const base = ((pick.layer * heads + h) * 81 + query) * 81;
    for (let k = 0; k < 81; k++) out[k] += t.data[base + k] / hs.length;
  }
  return out;
}

export function AttentionControls({ spec, pick, onPick, cell }: { spec: number[]; pick: AttentionPick; onPick: (p: AttentionPick) => void; cell: number }) {
  const [, layers, heads] = spec;
  return (
    <div className="space-y-3 border border-line bg-panel p-4">
      <Switch checked={pick.on} onChange={(on) => onPick({ ...pick, on })} label={`Show where ${cellLabel(cell)} attends`} />
      {pick.on ? (
        <div className="flex flex-wrap gap-x-5 gap-y-3">
          <SegmentedControl
            size="sm"
            label="Layer"
            value={String(pick.layer)}
            onChange={(v) => onPick({ ...pick, layer: Number(v) })}
            options={Array.from({ length: layers }, (_, l) => ({ value: String(l), label: `Layer ${l + 1}` }))}
          />
          <SegmentedControl
            size="sm"
            label="Head"
            value={String(pick.head)}
            onChange={(v) => onPick({ ...pick, head: v === 'mean' ? 'mean' : Number(v) })}
            options={[{ value: 'mean', label: 'Mean' }, ...Array.from({ length: heads }, (_, h) => ({ value: String(h), label: `H${h + 1}` }))]}
          />
        </div>
      ) : null}
      <p className="text-[12px] leading-relaxed text-fg-3">
        Attention weights show which cells a layer drew on for the selected cell. They are not an explanation of the prediction.
      </p>
    </div>
  );
}
