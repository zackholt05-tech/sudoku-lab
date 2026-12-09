/**
 * A board drawn from a model's output. Givens stay as they are; every
 * empty cell shows the model's distribution in one of four views:
 *
 * - cloud: the nine digits as dots sized by probability, which condense
 *   into the top digit as the model grows confident (the hero's view);
 * - digits: the top digit, fainter when the model is unsure;
 * - confidence / entropy: a fill on fixed sequential scales (entropy uses
 *   the Information module's bits scale, so both read the same);
 *
 * plus an optional attention overlay (one query cell's weights over the
 * board). Cells are selectable with the mouse or the arrow keys.
 */
'use client';

import { memo, useRef } from 'react';
import { H_MAX } from '@/domain/candidates/information';
import { type Board, CELLS, cellLabel } from '@/domain/sudoku/core';
import type { Decoded } from '@/ml/decode';
import { STEPS, hStep, seqFill, seqInk } from '@/components/info/scales';
import { cx } from '@/components/ui/primitives';

export type BoardView = 'cloud' | 'digits' | 'confidence' | 'entropy';

export const confStep = (p: number) => Math.max(0, Math.min(STEPS - 1, Math.floor(p * STEPS)));
/** 0 → dots only, 1 → digit only; the crossover sits around 70% confidence. */
const condense = (p: number) => Math.max(0, Math.min(1, (p - 0.45) / 0.4));

export interface ProbBoardProps {
  input: Board;
  decoded: Decoded | null;
  view: BoardView;
  label: string;
  selected?: number | null;
  onSelect?: (cell: number) => void;
  /** Cells to mark as wrong (only after the visitor asks to compare with the solution). */
  wrong?: ReadonlySet<number>;
  /** Cells whose predicted digit repeats in a row, column or box. */
  conflicts?: ReadonlySet<number>;
  /** Attention weights of the query cell over all 81 cells. */
  weights?: ArrayLike<number> | null;
  /** Player entries in the input (marked with a dot; out of the training distribution). */
  playerCells?: ReadonlySet<number>;
  className?: string;
}

export function ProbBoard({ input, decoded, view, label, selected = null, onSelect, wrong, conflicts, weights, playerCells, className }: ProbBoardProps) {
  const ref = useRef<HTMLDivElement>(null);
  const wMax = weights ? Math.max(1e-9, ...Array.from(weights)) : 1;
  const onKey = (e: React.KeyboardEvent) => {
    if (selected === null || !onSelect) return;
    const d = { ArrowUp: -9, ArrowDown: 9, ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (d === undefined) return;
    e.preventDefault();
    const next = selected + d;
    if (next < 0 || next >= CELLS || (Math.abs(d) === 1 && Math.floor(next / 9) !== Math.floor(selected / 9))) return;
    onSelect(next);
    (ref.current?.querySelector(`[data-cell="${next}"]`) as HTMLElement | null)?.focus();
  };
  return (
    <div
      ref={ref}
      role={onSelect ? 'grid' : 'img'}
      aria-label={label}
      onKeyDown={onKey}
      className={cx('relative grid aspect-square w-full grid-cols-9 grid-rows-9 border-2 border-line-strong bg-panel [container-type:inline-size]', className)}
    >
      {Array.from({ length: CELLS }, (_, i) => (
        <Cell
          key={i}
          i={i}
          given={input[i]}
          view={view}
          digit={decoded?.digit[i] ?? 0}
          conf={decoded?.confidence[i] ?? 0}
          entropy={decoded?.entropy[i] ?? 0}
          probs={decoded ? decoded.probs.subarray(i * 9, i * 9 + 9) : null}
          weight={weights ? weights[i] / wMax : null}
          selected={selected === i}
          wrong={!!wrong?.has(i)}
          conflict={!!conflicts?.has(i)}
          player={!!playerCells?.has(i)}
          onSelect={onSelect}
          tabbable={onSelect ? (selected ?? 0) === i : false}
        />
      ))}
    </div>
  );
}

interface CellProps {
  i: number;
  given: number;
  view: BoardView;
  digit: number;
  conf: number;
  entropy: number;
  probs: Float64Array | null;
  weight: number | null;
  selected: boolean;
  wrong: boolean;
  conflict: boolean;
  player: boolean;
  tabbable: boolean;
  onSelect?: (cell: number) => void;
}

const Cell = memo(function Cell({ i, given, view, digit, conf, entropy, probs, weight, selected, wrong, conflict, player, tabbable, onSelect }: CellProps) {
  const r = Math.floor(i / 9);
  const c = i % 9;
  const open = !given && probs !== null;
  let fill: string | undefined;
  let ink = 'var(--entered)';
  if (weight !== null) {
    const s = Math.max(0, Math.min(STEPS - 1, Math.round(weight * (STEPS - 1))));
    if (weight > 0.02) {
      fill = seqFill(s);
      ink = seqInk(s);
    }
  } else if (open && view === 'confidence') {
    fill = seqFill(confStep(conf));
    ink = seqInk(confStep(conf));
  } else if (open && view === 'entropy') {
    fill = seqFill(hStep(entropy));
    ink = seqInk(hStep(entropy));
  }
  const t = view === 'cloud' ? condense(conf) : 1;
  const name = `${cellLabel(i)}: ${
    given ? `${player ? 'player entry' : 'given'} ${given}` : open ? `predicted ${digit}, ${Math.round(conf * 100)}% confident, ${entropy.toFixed(2)} bits` : 'empty'
  }${wrong ? ', differs from the solution' : ''}${conflict ? ', repeats in its row, column or box' : ''}${weight !== null ? `, attention ${(weight * 100).toFixed(0)}% of the strongest` : ''}`;
  const Tag = onSelect ? 'button' : 'div';
  return (
    <Tag
      {...(onSelect ? { type: 'button' as const, role: 'gridcell', 'aria-selected': selected, tabIndex: tabbable ? 0 : -1, onClick: () => onSelect(i), 'data-cell': i } : {})}
      aria-label={onSelect ? name : undefined}
      className={cx('relative flex items-center justify-center overflow-hidden outline-none', onSelect && 'cursor-pointer focus-visible:z-10')}
      style={{
        borderRight: c === 8 ? undefined : `${c % 3 === 2 ? 2 : 1}px solid ${c % 3 === 2 ? 'var(--line-strong)' : 'var(--line)'}`,
        borderBottom: r === 8 ? undefined : `${r % 3 === 2 ? 2 : 1}px solid ${r % 3 === 2 ? 'var(--line-strong)' : 'var(--line)'}`,
        background: fill,
        transition: 'background-color 420ms ease',
        boxShadow: selected ? 'inset 0 0 0 2px var(--accent)' : wrong ? 'inset 0 0 0 2px var(--err)' : undefined,
      }}
    >
      {given ? (
        <span className="font-display leading-none num-tabular" style={{ fontSize: '6.2cqi', fontWeight: 420, color: weight !== null && fill ? ink : 'var(--given)' }}>
          {given}
          {player ? <span aria-hidden className="absolute top-[8%] right-[10%] h-[0.9cqi] w-[0.9cqi] rounded-full bg-warn" /> : null}
        </span>
      ) : open ? (
        <>
          {view === 'cloud' ? (
            <span aria-hidden className="absolute inset-0 grid grid-cols-3 grid-rows-3 p-[9%]" style={{ opacity: 1 - t, transition: 'opacity 420ms ease' }}>
              {Array.from(probs!, (p, d) => (
                <span key={d} className="flex items-center justify-center">
                  <span
                    className="block rounded-full bg-fg-2"
                    style={{ width: `${0.35 + Math.sqrt(p) * 2.6}cqi`, height: `${0.35 + Math.sqrt(p) * 2.6}cqi`, opacity: p < 0.01 ? 0.12 : 0.3 + 0.7 * Math.sqrt(p), transition: 'all 420ms ease' }}
                  />
                </span>
              ))}
            </span>
          ) : null}
          <span
            aria-hidden
            className="relative font-display leading-none num-tabular"
            style={{
              fontSize: '6.2cqi',
              fontWeight: 300,
              color: ink,
              opacity: view === 'digits' ? 0.3 + 0.7 * conf : t,
              transform: view === 'cloud' ? `scale(${0.82 + 0.18 * t})` : undefined,
              transition: 'opacity 420ms ease, transform 420ms ease',
              textDecoration: conflict ? 'underline wavy var(--warn)' : undefined,
              textUnderlineOffset: '0.18em',
            }}
          >
            {digit}
          </span>
        </>
      ) : null}
    </Tag>
  );
});

/** Legend for the fill views, on the same fixed scales the board uses. */
export function ScaleLegend({ view }: { view: 'confidence' | 'entropy' | 'attention' }) {
  const labels =
    view === 'confidence'
      ? Array.from({ length: STEPS }, (_, s) => `${Math.round((s * 100) / STEPS)}`)
      : view === 'entropy'
        ? Array.from({ length: STEPS }, (_, s) => ((s * H_MAX) / STEPS).toFixed(1))
        : Array.from({ length: STEPS }, (_, s) => `${Math.round((s * 100) / (STEPS - 1))}`);
  const caption = view === 'confidence' ? 'Top-digit probability, % (lower bound)' : view === 'entropy' ? 'Uncertainty, bits (lower bound)' : 'Attention, % of the strongest weight';
  return (
    <figure className="text-[11px] text-fg-3" aria-label={`${caption}: light to strong fill`}>
      <figcaption className="mb-1">{caption}</figcaption>
      <div className="flex" aria-hidden>
        {labels.map((l, s) => (
          <span key={l} className="flex w-8 flex-col items-center border-l-2 border-panel first:border-l-0">
            <span className="h-2.5 w-full" style={{ background: seqFill(s) }} />
            <span className="mt-0.5 font-mono num-tabular">{l}</span>
          </span>
        ))}
      </div>
    </figure>
  );
}
