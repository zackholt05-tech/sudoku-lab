/**
 * One cell under the model: its probability for each digit (digits the
 * rules exclude are marked, and get no probability in the masked view),
 * and, for the round-based models, how the top digit's probability moved
 * from round to round. Values are printed beside every bar.
 */
'use client';

import { cellLabel, popcount } from '@/domain/sudoku/core';
import { type Decoded, type ScoreMode, softmax9 } from '@/ml/decode';
import { cx } from '@/components/ui/primitives';

export function CellInspector({
  cell,
  given,
  decoded,
  mode,
  rounds,
}: {
  cell: number;
  given: number;
  decoded: Decoded;
  mode: ScoreMode;
  /** Per-round logits (rounds × 81 × 9) for the GNN and RRN. */
  rounds: { data: Float32Array; count: number } | null;
}) {
  if (given) {
    return (
      <p className="text-[13px] text-fg-3">
        {cellLabel(cell)} holds {given} in the input board, so the model&rsquo;s output for it is not used.
      </p>
    );
  }
  const probs = decoded.probs.subarray(cell * 9, cell * 9 + 9);
  const legal = decoded.candidates[cell];
  const top = decoded.digit[cell];
  const trail = rounds
    ? Array.from({ length: rounds.count }, (_, r) => {
        const p = softmax9(rounds.data, r * 729 + cell * 9, mode === 'masked' ? legal : 0x1ff);
        return p ? p[top - 1] : 0;
      })
    : null;
  return (
    <div className="space-y-4">
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-display text-[15px] text-fg">{cellLabel(cell)}</span>
        <span className="text-[12px] text-fg-3 num-tabular">
          {decoded.entropy[cell].toFixed(2)} bits · {popcount(legal)} legal digit{popcount(legal) === 1 ? '' : 's'}
        </span>
      </div>
      <ol className="space-y-1" aria-label={`Probability of each digit in ${cellLabel(cell)}`}>
        {Array.from(probs, (p, d) => {
          const isLegal = (legal & (1 << d)) !== 0;
          return (
            <li key={d} className="grid grid-cols-[1.25rem_minmax(0,1fr)_4.75rem] items-center gap-2 text-[12px]">
              <span className={cx('font-mono num-tabular', d + 1 === top ? 'text-fg' : 'text-fg-3')}>{d + 1}</span>
              <span className="relative h-3.5 bg-elevated" aria-hidden>
                <span
                  className="absolute inset-y-0 left-0 transition-[width] duration-300"
                  style={{
                    width: `${Math.max(p * 100, p > 0 ? 0.8 : 0)}%`,
                    background: !isLegal ? 'var(--warn)' : d + 1 === top ? 'var(--accent)' : 'var(--fg-3)',
                  }}
                />
              </span>
              <span className="text-right font-mono whitespace-nowrap text-fg-2 num-tabular">
                {isLegal ? `${(p * 100).toFixed(p < 0.1 ? 1 : 0)}%` : mode === 'masked' ? 'ruled out' : `${(p * 100).toFixed(1)}%`}
              </span>
            </li>
          );
        })}
      </ol>
      {mode === 'raw' ? (
        <p className="text-[12px] leading-relaxed text-fg-3">
          Raw output: probability on digits the rules exclude (amber) is what masking removes before decoding.
        </p>
      ) : null}
      {trail ? (
        <div>
          <div className="label-instrument">Probability of {top}, round by round</div>
          <div className="mt-2 grid gap-[3px]" style={{ gridTemplateColumns: `repeat(${trail.length}, minmax(0, 1fr))` }}>
            {trail.map((p, r) => (
              <div key={r} className="flex flex-col items-stretch" title={`Round ${r + 1}: ${(p * 100).toFixed(0)}%`}>
                <span className="relative h-10 border-b border-line-strong" aria-hidden>
                  <span className="absolute inset-x-[20%] bottom-0 bg-accent/80" style={{ height: `${p * 100}%` }} />
                </span>
                <span className="mt-1 text-center font-mono text-[10px] text-fg-3 num-tabular">{Math.round(p * 100)}</span>
              </div>
            ))}
          </div>
          <p className="sr-only">{trail.map((p, r) => `Round ${r + 1}: ${(p * 100).toFixed(0)}%`).join(', ')}</p>
        </div>
      ) : null}
    </div>
  );
}
