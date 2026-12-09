/**
 * The Sudoku board: an accessible 9×9 grid (roving tabindex, one-based
 * R{r}C{c} labels) with layered visual states. Overlays sit beneath digits and
 * never hide focus. Every state that uses color also has a non-color cue:
 * givens are heavier, conflicts carry a corner mark, incorrect digits are
 * underlined, eliminations are struck through.
 */
'use client';

import { type KeyboardEvent, memo, useCallback, useEffect, useRef } from 'react';
import { boxOf, cellLabel, colOf, digitBit, rowOf } from '@/domain/sudoku/core';

/** Hint evidence/target (Play), or the cell an event changed and the cells it changed automatically (Review). */
export type CellMark = 'hint-src' | 'hint-dst' | 'event' | 'effect';

/** Optional data fill under a cell (Review's uncertainty overlay), with the ink to use on it and a spoken label. */
export interface CellTint {
  fill: string;
  ink: string;
  label: string;
}

export interface BoardProps {
  values: readonly number[];
  givens: readonly number[];
  /** Manual notes (9-bit masks). */
  notes: readonly number[];
  /** Computed legal candidates, shown only where a cell has no manual notes. */
  autoCandidates?: readonly number[] | null;
  selected: number | null;
  onSelect: (cell: number) => void;
  onKeyDown?: (e: KeyboardEvent<HTMLDivElement>) => void;
  peerHighlight?: boolean;
  matchHighlight?: boolean;
  conflicts?: ReadonlySet<number>;
  incorrect?: ReadonlySet<number>;
  cellMarks?: ReadonlyMap<number, CellMark>;
  /** Candidate-level evidence: digits to strike (eliminations) or emphasize (placements). */
  eliminations?: ReadonlyMap<number, number>;
  placements?: ReadonlyMap<number, number>;
  /** Cover digits (paused). */
  concealed?: boolean;
  /** Display-only board (Review replay): announced as read-only; selection does not change. */
  readOnly?: boolean;
  /** Per-cell data fill; selection and marks still take precedence. */
  tint?: readonly (CellTint | null)[] | null;
  label?: string;
}

interface CellProps {
  index: number;
  value: number;
  given: boolean;
  notes: number;
  auto: number;
  selected: boolean;
  focusable: boolean;
  peer: boolean;
  same: boolean;
  conflict: boolean;
  incorrect: boolean;
  mark: CellMark | undefined;
  elim: number;
  place: number;
  concealed: boolean;
  tint: CellTint | null;
  onSelect: (cell: number) => void;
}

function describe(p: CellProps): string {
  const parts = [cellLabel(p.index)];
  if (p.concealed) return `${parts[0]}, hidden while paused`;
  if (p.value) parts.push(p.given ? `given ${p.value}` : `${p.value}`);
  else if (p.notes) parts.push(`notes ${maskList(p.notes).join(' ')}`);
  else parts.push('empty');
  if (p.conflict) parts.push('conflict');
  if (p.incorrect) parts.push('incorrect');
  if (p.mark === 'hint-dst') parts.push('hint target');
  if (p.mark === 'hint-src') parts.push('hint evidence');
  if (p.mark === 'event') parts.push('changed by this event');
  if (p.mark === 'effect') parts.push('changed automatically');
  if (p.tint) parts.push(p.tint.label);
  return parts.join(', ');
}

const maskList = (m: number) => [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((d) => m & digitBit(d));

const Cell = memo(function Cell(p: CellProps) {
  const r = rowOf(p.index);
  const c = colOf(p.index);
  const thickR = c % 3 === 2 && c !== 8;
  const thickB = r % 3 === 2 && r !== 8;
  const bg = p.selected
    ? 'var(--selected)'
    : p.mark === 'hint-dst'
      ? 'var(--hint-dst)'
      : p.mark === 'hint-src' || p.mark === 'effect'
        ? 'var(--hint-src)'
        : p.tint
          ? p.tint.fill
          : p.same
          ? 'var(--same)'
          : p.peer
            ? 'var(--peer)'
            : undefined;
  const candMask = p.notes || p.auto;
  const manual = p.notes !== 0;
  const tinted = p.tint !== null && bg === p.tint.fill;
  return (
    <div
      role="gridcell"
      aria-selected={p.selected}
      aria-label={describe(p)}
      aria-readonly={p.given || undefined}
      tabIndex={p.focusable ? 0 : -1}
      data-cell={p.index}
      onPointerDown={(e) => {
        e.preventDefault();
        p.onSelect(p.index);
        (e.currentTarget as HTMLElement).focus({ preventScroll: true });
      }}
      className="relative flex items-center justify-center outline-none select-none focus-visible:z-10 focus-visible:shadow-[inset_0_0_0_2px_var(--accent)]"
      style={{
        background: bg,
        borderRight: c === 8 ? undefined : `${thickR ? 2 : 1}px solid ${thickR ? 'var(--line-strong)' : 'var(--line)'}`,
        borderBottom: r === 8 ? undefined : `${thickB ? 2 : 1}px solid ${thickB ? 'var(--line-strong)' : 'var(--line)'}`,
        boxShadow: p.selected ? 'inset 0 0 0 1.5px var(--accent)' : p.mark && p.mark !== 'event' ? `inset 0 0 0 1px ${p.mark === 'hint-dst' ? 'var(--ok)' : 'var(--warn)'}` : undefined,
      }}
    >
      {p.concealed ? null : p.value ? (
        <span
          className="font-display leading-none num-tabular"
          style={{
            fontSize: 'max(18px, 6.4cqi)',
            fontWeight: p.given ? 420 : 300,
            color: p.conflict || p.incorrect ? 'var(--err)' : p.given ? 'var(--given)' : 'var(--entered)',
            textDecoration: p.incorrect ? 'underline' : undefined,
            textDecorationThickness: p.incorrect ? '2px' : undefined,
            textUnderlineOffset: p.incorrect ? '0.12em' : undefined,
          }}
        >
          {p.value}
        </span>
      ) : candMask || p.elim || p.place ? (
        <span className="grid h-full w-full grid-cols-3 grid-rows-3 p-[6%]" aria-hidden>
          {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => {
            const bit = digitBit(d);
            const on = (candMask & bit) !== 0;
            const struck = (p.elim & bit) !== 0;
            const placed = p.place === d;
            return (
              <span
                key={d}
                className="flex items-center justify-center font-mono leading-none"
                style={{
                  fontSize: 'max(8.5px, 2.75cqi)',
                  color: placed ? 'var(--ok)' : struck ? 'var(--err)' : tinted ? p.tint!.ink : manual ? 'var(--fg-2)' : 'var(--fg-3)',
                  opacity: on || struck || placed ? (manual || placed || struck || tinted ? 1 : 0.72) : 0,
                  textDecoration: struck ? 'line-through' : placed ? 'underline' : undefined,
                  fontWeight: placed ? 700 : 400,
                }}
              >
                {d}
              </span>
            );
          })}
        </span>
      ) : null}
      {p.conflict && !p.concealed ? (
        <span aria-hidden className="absolute top-0 right-0 h-0 w-0 border-t-[7px] border-l-[7px] border-t-[var(--err)] border-l-transparent" />
      ) : null}
    </div>
  );
});

export function SudokuBoard(props: BoardProps) {
  const ref = useRef<HTMLDivElement>(null);
  const { values, givens, notes, autoCandidates, selected, onSelect, peerHighlight = true, matchHighlight = true } = props;
  const selValue = selected !== null ? values[selected] : 0;
  const focusTarget = selected ?? 0;

  const select = useCallback((cell: number) => onSelect(cell), [onSelect]);

  // Keep DOM focus on the selected cell while the board has focus (roving tabindex).
  useEffect(() => {
    const root = ref.current;
    if (!root || selected === null || !root.contains(document.activeElement)) return;
    root.querySelector<HTMLElement>(`[data-cell="${selected}"]`)?.focus({ preventScroll: true });
  }, [selected]);

  return (
    <div
      ref={ref}
      role="grid"
      aria-label={props.label ?? 'Sudoku board'}
      aria-rowcount={9}
      aria-colcount={9}
      aria-readonly={props.readOnly || undefined}
      onKeyDown={props.onKeyDown}
      className="relative aspect-square w-full rounded-md border-2 border-line-strong bg-panel [container-type:inline-size]"
    >
      <div className="flex h-full w-full flex-col">
        {Array.from({ length: 9 }, (_, r) => (
          <div role="row" key={r} aria-rowindex={r + 1} className="grid min-h-0 flex-1 grid-cols-9">
            {Array.from({ length: 9 }, (_, c) => {
              const i = r * 9 + c;
              const peer =
                peerHighlight && selected !== null && i !== selected && (rowOf(i) === rowOf(selected) || colOf(i) === colOf(selected) || boxOf(i) === boxOf(selected));
              return (
                <Cell
                  key={i}
                  index={i}
                  value={values[i]}
                  given={givens[i] !== 0}
                  notes={values[i] ? 0 : notes[i]}
                  auto={values[i] || notes[i] || !autoCandidates ? 0 : autoCandidates[i]}
                  selected={selected === i}
                  focusable={focusTarget === i}
                  peer={peer}
                  same={matchHighlight && selValue !== 0 && values[i] === selValue && i !== selected}
                  conflict={props.conflicts?.has(i) ?? false}
                  incorrect={props.incorrect?.has(i) ?? false}
                  mark={props.cellMarks?.get(i)}
                  elim={props.eliminations?.get(i) ?? 0}
                  place={props.placements?.get(i) ?? 0}
                  concealed={props.concealed ?? false}
                  tint={props.tint?.[i] ?? null}
                  onSelect={select}
                />
              );
            })}
          </div>
        ))}
      </div>
      {props.concealed ? <div className="pointer-events-none absolute inset-0 bg-panel/80" aria-hidden /> : null}
    </div>
  );
}

/** Move a selection with arrow keys (wraps within the row/column). */
export function moveSelection(cell: number, key: string): number | null {
  const r = rowOf(cell);
  const c = colOf(cell);
  switch (key) {
    case 'ArrowUp':
      return ((r + 8) % 9) * 9 + c;
    case 'ArrowDown':
      return ((r + 1) % 9) * 9 + c;
    case 'ArrowLeft':
      return r * 9 + ((c + 8) % 9);
    case 'ArrowRight':
      return r * 9 + ((c + 1) % 9);
    default:
      return null;
  }
}
