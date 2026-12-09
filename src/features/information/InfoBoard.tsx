/**
 * Layered information board. Fills use fixed scales (uncertainty 0 – log2 9
 * bits, count 1–9, reduction 0–8) with a matching ink per step; resolved
 * cells stay unfilled, contradictions are hatched, and every cell's label
 * states its values in words. Arrow keys move the selection.
 */
'use client';

import { type KeyboardEvent, useEffect, useRef } from 'react';
import { type CellInfo, describeCell } from '@/domain/candidates/information';
import { cellLabel, digitBit, maskDigits, popcount } from '@/domain/sudoku/core';
import { HATCH_CSS, hStep, kStep, rStep, seqFill, seqInk } from '@/components/info/scales';
import { moveSelection } from '@/components/board/SudokuBoard';
import type { InfoView } from './view';

export type Layer = 'uncertainty' | 'count' | 'notes' | 'logical' | 'reductions' | 'values';

export const LAYER_TEXT: Record<Layer, string> = {
  uncertainty: 'Uncertainty',
  count: 'Candidate count',
  notes: 'Player notes',
  logical: 'Logical candidates',
  reductions: 'Reductions',
  values: 'Values only',
};

interface Props {
  view: InfoView;
  layer: Layer;
  selected: number;
  onSelect: (cell: number) => void;
  highlight: ReadonlySet<number>;
  label: string;
}

interface Face {
  fill?: string;
  ink: string;
  /** Candidate digits shown small (mask), with digits to show struck. */
  digits?: number;
  struck?: number;
  big?: string;
  words: string;
}

function face(c: CellInfo, v: InfoView, layer: Layer): Face {
  const base = describeCell(c);
  if (c.status === 'dead') return { fill: HATCH_CSS, ink: 'var(--fg)', big: '0', words: base };
  if (c.status !== 'open') return { ink: c.status === 'conflict' ? 'var(--err)' : c.status === 'given' ? 'var(--given)' : 'var(--entered)', big: String(c.value), words: base };
  const i = c.cell;
  switch (layer) {
    case 'uncertainty': {
      const s = hStep(c.h!);
      return { fill: seqFill(s), ink: seqInk(s), digits: c.mask, words: `${base}; candidates ${maskDigits(c.mask).join(' ')}` };
    }
    case 'count': {
      const s = kStep(c.k!);
      return { fill: seqFill(s), ink: seqInk(s), big: String(c.k), words: base };
    }
    case 'notes': {
      const n = v.notes?.[i] ?? 0;
      return { ink: 'var(--fg-2)', digits: n, words: `${cellLabel(i)}, ${n ? `notes ${maskDigits(n).join(' ')}` : 'no notes'}` };
    }
    case 'logical': {
      if (!v.logical) return { ink: 'var(--fg-3)', digits: c.mask, words: `${base}; logical candidates not available for this state` };
      const m = v.logical.masks[i];
      const k = popcount(m);
      const s = hStep(Math.log2(Math.max(1, k)));
      return {
        fill: seqFill(s),
        ink: seqInk(s),
        digits: m,
        struck: v.legal[i] & ~m,
        words: `${cellLabel(i)}, logical candidates ${maskDigits(m).join(' ')}${v.legal[i] & ~m ? `; removed by deductions ${maskDigits(v.legal[i] & ~m).join(' ')}` : ''}`,
      };
    }
    case 'reductions': {
      if (!v.logical) return { ink: 'var(--fg-3)', words: `${cellLabel(i)}, reductions not available for this state` };
      const removed = v.legal[i] & ~v.logical.masks[i];
      const r = popcount(removed);
      const s = rStep(r);
      return { fill: seqFill(s), ink: seqInk(s), big: r ? `−${r}` : '0', words: `${cellLabel(i)}, ${r} candidate${r === 1 ? '' : 's'} removed by deductions${r ? ` (${maskDigits(removed).join(' ')})` : ''}` };
    }
    case 'values':
      return { ink: 'var(--fg-3)', words: base };
  }
}

export function InfoBoard({ view, layer, selected, onSelect, highlight, label }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root || !root.contains(document.activeElement)) return;
    root.querySelector<HTMLElement>(`[data-cell="${selected}"]`)?.focus({ preventScroll: true });
  }, [selected]);
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const next = moveSelection(selected, e.key);
    if (next === null) return;
    e.preventDefault();
    onSelect(next);
  };
  return (
    <div
      ref={ref}
      role="grid"
      aria-label={label}
      aria-readonly
      onKeyDown={onKey}
      className="aspect-square w-full rounded-md border-2 border-line-strong bg-panel [container-type:inline-size]"
    >
      <div className="flex h-full w-full flex-col">
        {Array.from({ length: 9 }, (_, r) => (
          <div role="row" key={r} className="grid min-h-0 flex-1 grid-cols-9">
            {Array.from({ length: 9 }, (_, c) => {
              const i = r * 9 + c;
              const info = view.measured.cells[i];
              const f = face(info, view, layer);
              const thickR = c % 3 === 2 && c !== 8;
              const thickB = r % 3 === 2 && r !== 8;
              const sel = selected === i;
              const hi = highlight.has(i);
              return (
                <div
                  key={i}
                  role="gridcell"
                  data-cell={i}
                  aria-selected={sel}
                  aria-label={`${f.words}${hi ? ', changed at this step' : ''}`}
                  tabIndex={sel ? 0 : -1}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    onSelect(i);
                    (e.currentTarget as HTMLElement).focus({ preventScroll: true });
                  }}
                  className="relative flex items-center justify-center outline-none select-none focus-visible:z-10"
                  style={{
                    background: f.fill,
                    borderRight: c === 8 ? undefined : `${thickR ? 2 : 1}px solid ${thickR ? 'var(--line-strong)' : 'var(--line)'}`,
                    borderBottom: r === 8 ? undefined : `${thickB ? 2 : 1}px solid ${thickB ? 'var(--line-strong)' : 'var(--line)'}`,
                    boxShadow: sel ? 'inset 0 0 0 2.5px var(--accent)' : hi ? 'inset 0 0 0 2px var(--warn)' : undefined,
                  }}
                >
                  {f.big !== undefined ? (
                    <span
                      aria-hidden
                      className="font-display leading-none num-tabular"
                      style={{ fontSize: info.value ? 'max(18px, 6.2cqi)' : 'max(13px, 4cqi)', fontWeight: info.status === 'given' ? 420 : 300, color: f.ink }}
                    >
                      {f.big}
                    </span>
                  ) : f.digits || f.struck ? (
                    <span aria-hidden className="grid h-full w-full grid-cols-3 grid-rows-3 p-[6%]">
                      {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => {
                        const on = ((f.digits ?? 0) & digitBit(d)) !== 0;
                        const off = ((f.struck ?? 0) & digitBit(d)) !== 0;
                        return (
                          <span
                            key={d}
                            className="flex items-center justify-center font-mono leading-none"
                            style={{ fontSize: 'max(8.5px, 2.75cqi)', color: f.ink, opacity: on ? 1 : off ? 0.6 : 0, textDecoration: off ? 'line-through' : undefined }}
                          >
                            {d}
                          </span>
                        );
                      })}
                    </span>
                  ) : null}
                  {info.status === 'conflict' ? (
                    <span aria-hidden className="absolute top-0 right-0 h-0 w-0 border-t-[7px] border-l-[7px] border-t-[var(--err)] border-l-transparent" />
                  ) : null}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

