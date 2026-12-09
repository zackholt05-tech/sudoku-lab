/**
 * Exact-cover view: the 324 constraint columns as four 9 × 9 panels (cells;
 * rows, columns and boxes × digits). A covered column is solid; an open one
 * shows how many candidate rows still cover it, and an open column with none
 * is a dead end. Every number is derived from the placed digits at this step,
 * which determine the remaining rows exactly. The column search chose most
 * recently is outlined.
 */
'use client';

import { CELL_UNITS, cellLabel, digitBit } from '@/domain/sudoku/core';
import { describeColumn } from '@/domain/solvers/exact-cover';

export interface CoverState {
  covered: Uint8Array;
  size: Uint8Array;
}

/** Covered flags and remaining-row counts of all 324 columns for a board state. */
export function coverState(values: Uint8Array, display: readonly number[]): CoverState {
  const covered = new Uint8Array(324);
  const size = new Uint8Array(324);
  for (let i = 0; i < 81; i++) {
    const v = values[i];
    const [r, c, b] = CELL_UNITS[i];
    if (v) {
      covered[i] = 1;
      covered[81 + r * 9 + v - 1] = 1;
      covered[162 + (c - 9) * 9 + v - 1] = 1;
      covered[243 + (b - 18) * 9 + v - 1] = 1;
    } else {
      for (let d = 1; d <= 9; d++)
        if (display[i] & digitBit(d)) {
          size[i]++;
          size[81 + r * 9 + d - 1]++;
          size[162 + (c - 9) * 9 + d - 1]++;
          size[243 + (b - 18) * 9 + d - 1]++;
        }
    }
  }
  return { covered, size };
}

const PANELS = [
  { title: 'Cells', offset: 0, rowLabel: (k: number) => `R${k + 1}`, colLabel: (k: number) => `C${k + 1}` },
  { title: 'Row × digit', offset: 81, rowLabel: (k: number) => `R${k + 1}`, colLabel: (k: number) => String(k + 1) },
  { title: 'Column × digit', offset: 162, rowLabel: (k: number) => `C${k + 1}`, colLabel: (k: number) => String(k + 1) },
  { title: 'Box × digit', offset: 243, rowLabel: (k: number) => `B${k + 1}`, colLabel: (k: number) => String(k + 1) },
];

export function ExactCoverView({ values, display, chosen }: { values: Uint8Array; display: readonly number[]; chosen: number | null }) {
  const s = coverState(values, display);
  const open = 324 - s.covered.reduce((a, b) => a + b, 0);
  const dead = Array.from(s.size).filter((n, i) => !s.covered[i] && n === 0).length;
  return (
    <div className="space-y-3">
      <p className="text-[12px] text-fg-3">
        {open} of 324 columns open{dead ? `, ${dead} with no rows left (dead end)` : ''}.{chosen !== null ? ` Last chosen: “${describeColumn(chosen)}”.` : ''}
      </p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {PANELS.map((p) => (
          <figure key={p.title} className="min-w-0">
            <figcaption className="mb-1 text-[11px] text-fg-3">{p.title}</figcaption>
            <div className="grid grid-cols-9 gap-px rounded-sm border border-line bg-line" role="img" aria-label={`${p.title} columns`}>
              {Array.from({ length: 81 }, (_, k) => {
                const col = p.offset + k;
                const cov = s.covered[col] === 1;
                const n = s.size[col];
                const isChosen = chosen === col;
                const title = `${p.offset === 0 ? cellLabel(k) : `${p.rowLabel((k / 9) | 0)}, digit ${p.colLabel(k % 9)}`}: ${cov ? 'covered' : `${n} row${n === 1 ? '' : 's'} left`}`;
                return (
                  <span
                    key={k}
                    title={title}
                    className="flex aspect-square items-center justify-center font-mono text-[8px] leading-none"
                    style={{
                      background: cov ? 'var(--viz-ord-1)' : n === 0 ? 'var(--err-surface)' : 'var(--panel)',
                      color: n === 0 && !cov ? 'var(--err)' : 'var(--fg-3)',
                      boxShadow: isChosen ? 'inset 0 0 0 1.5px var(--accent)' : undefined,
                    }}
                  >
                    {cov ? '' : n}
                  </span>
                );
              })}
            </div>
          </figure>
        ))}
      </div>
      <p className="text-[11px] text-fg-3">
        <span className="mr-1 inline-block h-2 w-2 bg-[var(--viz-ord-1)] align-middle" />
        covered · number = rows left · <span className="text-err">0</span> = dead end · outline = last chosen column
      </p>
    </div>
  );
}
