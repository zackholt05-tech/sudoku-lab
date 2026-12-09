/**
 * SAT view: the 729 variables x(cell, digit) laid out as a board of 3 × 3
 * digit grids. True variables are placed digits; variables set false are
 * removed candidates; the rest are unassigned. For a filled cell only its
 * true variable is drawn (the others are false once propagation runs). The
 * current decision level comes from the event at this step.
 */
'use client';

import { cellLabel, digitBit, maskDigits, popcount } from '@/domain/sudoku/core';
import { Button } from '@/components/ui/primitives';
import { encodeSudoku, toDimacs } from '@/domain/solvers/sat';
import { downloadText } from '@/lib/download';

export function SatView({ values, display, fixed, level, clauses }: { values: Uint8Array; display: readonly number[]; fixed: readonly number[]; level: number; clauses: number | null }) {
  let trues = 0;
  let falses = 0;
  let open = 0;
  for (let i = 0; i < 81; i++) {
    if (values[i]) trues++;
    else {
      open += popcount(display[i]);
      falses += 9 - popcount(display[i]);
    }
  }
  return (
    <div className="space-y-3">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-[12px] sm:grid-cols-4">
        {[
          ['Decision level', level],
          ['True', trues],
          ['False (open cells)', falses],
          ['Unassigned', open],
        ].map(([k, v]) => (
          <div key={k as string}>
            <dt className="text-fg-3">{k}</dt>
            <dd className="font-mono num-tabular text-fg">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="grid aspect-square w-full max-w-[420px] grid-cols-9 gap-px rounded-sm border border-line-strong bg-line" role="img" aria-label={`SAT variables: ${trues} true, ${falses} false in open cells, ${open} unassigned`}>
        {Array.from({ length: 81 }, (_, i) => (
          <div key={i} className="grid grid-cols-3 grid-rows-3 gap-[1px] bg-panel p-[6%]" title={values[i] ? `${cellLabel(i)} = ${values[i]}` : `${cellLabel(i)}: unassigned ${maskDigits(display[i]).join(' ') || 'none'}`}>
            {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => {
              const isTrue = values[i] === d;
              const unassigned = !values[i] && display[i] & digitBit(d);
              const isFalse = !values[i] && !unassigned;
              return (
                <span
                  key={d}
                  className="rounded-[1px]"
                  style={{
                    background: isTrue ? (fixed[i] ? 'var(--given)' : 'var(--ok)') : undefined,
                    border: unassigned ? '1px solid var(--line-strong)' : undefined,
                    opacity: isFalse ? 0.35 : 1,
                    backgroundImage: isFalse ? 'linear-gradient(135deg, transparent 45%, var(--fg-3) 45%, var(--fg-3) 55%, transparent 55%)' : undefined,
                  }}
                />
              );
            })}
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-[11px] text-fg-3">
          Solid: true · outlined: unassigned · struck: false. {clauses !== null ? `${clauses.toLocaleString('en-US')} clauses over 729 variables.` : ''}
        </p>
        <Button size="sm" variant="ghost" onClick={() => downloadText(toDimacs(encodeSudoku(Array.from(fixed))), 'sudoku-lab-puzzle.cnf', 'text/plain')}>
          Export CNF (DIMACS)
        </Button>
      </div>
    </div>
  );
}
