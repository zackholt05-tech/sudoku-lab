/**
 * Read-only board for a solver trace at one step: fixed digits, digits the
 * solver has placed, the remaining candidates of open cells, and a ring on
 * the cell the current event concerns. Player entries taken from a session
 * snapshot are marked, since the solver treats them as fixed. At a logical
 * deduction the evidence cells are shaded, candidates it removes are struck
 * through and digits it places are outlined.
 */
'use client';

import type { Deduction } from '@/domain/deductions/types';
import { cellLabel, digitBit, maskDigits } from '@/domain/sudoku/core';
import type { EventTone } from './describe';

const RING: Record<EventTone, string> = {
  decision: 'var(--accent)',
  place: 'var(--ok)',
  undo: 'var(--warn)',
  prune: 'var(--fg-3)',
  fail: 'var(--err)',
  note: 'var(--fg-3)',
  done: 'var(--ok)',
};

export function LabBoard({
  values,
  display,
  fixed,
  playerEntries,
  focus,
  evidence = null,
  label,
}: {
  values: Uint8Array;
  display: readonly number[];
  /** Values the run started from (givens, or a session snapshot). */
  fixed: readonly number[];
  playerEntries: ReadonlySet<number>;
  focus: { cells: readonly number[]; tone: EventTone } | null;
  /** The deduction the current event announces (logic and hybrid runs). */
  evidence?: Pick<Deduction, 'cells' | 'eliminations' | 'placements'> | null;
  label: string;
}) {
  const focusSet = new Set(focus?.cells ?? []);
  const evidenceSet = new Set(evidence?.cells ?? []);
  const removes = new Map<number, number>();
  const places = new Map<number, number>();
  for (const e of evidence?.eliminations ?? []) removes.set(e.cell, (removes.get(e.cell) ?? 0) | digitBit(e.digit));
  for (const p of evidence?.placements ?? []) places.set(p.cell, digitBit(p.digit));
  return (
    <div role="grid" aria-label={label} aria-readonly className="aspect-square w-full rounded-md border-2 border-line-strong bg-panel [container-type:inline-size]">
      <div className="flex h-full w-full flex-col">
        {Array.from({ length: 9 }, (_, r) => (
          <div role="row" key={r} className="grid min-h-0 flex-1 grid-cols-9">
            {Array.from({ length: 9 }, (_, c) => {
              const i = r * 9 + c;
              const v = values[i];
              const isFixed = fixed[i] !== 0;
              const player = playerEntries.has(i);
              const mask = display[i];
              const thickR = c % 3 === 2 && c !== 8;
              const thickB = r % 3 === 2 && r !== 8;
              const ring = focusSet.has(i) && focus ? RING[focus.tone] : null;
              const rm = removes.get(i) ?? 0;
              const pl = places.get(i) ?? 0;
              const extra = [evidenceSet.has(i) ? 'evidence' : '', rm ? `removes ${maskDigits(rm).join(' ')}` : '', pl ? `places ${maskDigits(pl).join('')}` : ''].filter(Boolean);
              const words = v
                ? `${cellLabel(i)}, ${v}${isFixed ? (player ? ', player entry treated as fixed' : ', given') : ', placed by the solver'}`
                : mask
                  ? `${cellLabel(i)}, open, candidates ${maskDigits(mask).join(' ')}`
                  : `${cellLabel(i)}, open, no candidates left`;
              return (
                <div
                  key={i}
                  role="gridcell"
                  aria-label={`${words}${extra.length ? `, ${extra.join(', ')}` : ''}${ring ? ', current step' : ''}`}
                  className="relative flex items-center justify-center select-none"
                  style={{
                    background: !v && !mask ? 'var(--err-surface)' : evidenceSet.has(i) ? 'var(--accent-surface)' : undefined,
                    borderRight: c === 8 ? undefined : `${thickR ? 2 : 1}px solid ${thickR ? 'var(--line-strong)' : 'var(--line)'}`,
                    borderBottom: r === 8 ? undefined : `${thickB ? 2 : 1}px solid ${thickB ? 'var(--line-strong)' : 'var(--line)'}`,
                    boxShadow: ring ? `inset 0 0 0 2.5px ${ring}` : undefined,
                  }}
                >
                  {v ? (
                    <span
                      aria-hidden
                      className="font-display leading-none num-tabular"
                      style={{ fontSize: 'max(15px, 6cqi)', fontWeight: isFixed ? 440 : 300, color: isFixed ? (player ? 'var(--entered)' : 'var(--given)') : 'var(--ok)' }}
                    >
                      {v}
                    </span>
                  ) : (
                    <span aria-hidden className="grid h-full w-full grid-cols-3 grid-rows-3 p-[7%]">
                      {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => {
                        const bit = digitBit(d);
                        const struck = (rm & bit) !== 0;
                        const placed = (pl & bit) !== 0;
                        return (
                          <span
                            key={d}
                            className={`flex items-center justify-center font-mono leading-none ${struck ? 'text-err line-through' : placed ? 'rounded-sm font-semibold text-ok outline outline-1 outline-[var(--ok)]' : 'text-fg-3'}`}
                            style={{ fontSize: 'max(7px, 2.6cqi)', opacity: mask & bit ? 1 : 0 }}
                          >
                            {d}
                          </span>
                        );
                      })}
                    </span>
                  )}
                  {player ? <span aria-hidden className="absolute bottom-[8%] left-1/2 h-[3px] w-[3px] -translate-x-1/2 rounded-full bg-[var(--entered)]" /> : null}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
