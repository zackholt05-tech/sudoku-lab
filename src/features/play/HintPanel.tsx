/**
 * Hint inspector: shows the justified deduction chain leading to the next
 * placement, lets the player step through the evidence on the board, and
 * applies the placement only on request. When no supported technique applies
 * it says so, and offers a separately labeled solution reveal (assisted).
 */
'use client';

import type { HintResult } from '@/domain/deductions/engine';
import { TECHNIQUE_BY_ID } from '@/domain/deductions/types';
import { cellLabel } from '@/domain/sudoku/core';
import { Button, LoadingState, cx } from '@/components/ui/primitives';
import { IconClose } from '@/components/ui/icons';

export type HintState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'done'; values: string; result: HintResult; step: number }
  | { status: 'error'; message: string };

export function HintPanel({
  hint,
  stale,
  onStep,
  onApply,
  onReveal,
  onRetry,
  onClose,
  revealCell,
}: {
  hint: HintState;
  /** The board changed since the hint was computed. */
  stale: boolean;
  onStep: (i: number) => void;
  onApply: () => void;
  onReveal: () => void;
  onRetry: () => void;
  onClose: () => void;
  /** Cell a reveal would fill (selected empty cell), if any. */
  revealCell: number | null;
}) {
  return (
    <section aria-label="Hint" className="rounded-lg border border-line bg-panel">
      <header className="flex items-center justify-between border-b border-line px-4 py-2.5">
        <h2 className="label-instrument">Hint</h2>
        <button type="button" onClick={onClose} aria-label="Close hint (Esc)" className="rounded p-1 text-fg-3 hover:text-fg">
          <IconClose size={16} />
        </button>
      </header>
      <div className="p-4 text-sm" aria-live="polite">
        {hint.status === 'loading' ? <LoadingState label="Searching for the next justified step…" /> : null}
        {hint.status === 'error' ? <p className="text-err">{hint.message}</p> : null}
        {hint.status === 'done' && stale ? (
          <div className="space-y-3">
            <p className="text-fg-2">The board changed since this hint was found.</p>
            <Button size="sm" onClick={onRetry}>
              Find a new hint
            </Button>
          </div>
        ) : null}
        {hint.status === 'done' && !stale ? <HintBody hint={hint} onStep={onStep} onApply={onApply} onReveal={onReveal} revealCell={revealCell} /> : null}
      </div>
    </section>
  );
}

function HintBody({
  hint,
  onStep,
  onApply,
  onReveal,
  revealCell,
}: {
  hint: Extract<HintState, { status: 'done' }>;
  onStep: (i: number) => void;
  onApply: () => void;
  onReveal: () => void;
  revealCell: number | null;
}) {
  const r = hint.result;
  if (r.kind === 'solved') return <p className="text-fg-2">The board is complete.</p>;
  if (r.kind === 'invalid') {
    return (
      <div className="space-y-2">
        <p className="font-medium text-err">No hint while the board is inconsistent.</p>
        <p className="text-fg-2">{r.reason}</p>
        {r.cells.length ? <p className="font-mono text-xs text-fg-3">Involved: {r.cells.map(cellLabel).join(', ')}</p> : null}
        <p className="text-fg-3">Fix or undo the conflicting digits, then ask again.</p>
      </div>
    );
  }
  if (r.kind === 'stalled') {
    return (
      <div className="space-y-3">
        <p className="text-fg">No supported technique finds the next placement from here.</p>
        <p className="text-fg-3">{r.reason} This is a limit of the current rule set, not proof that no logical step exists.</p>
        <div className="rounded-md border border-warn/40 bg-warn-surface p-3">
          <p className="text-[13px] text-fg-2">
            Revealing a digit uses the stored solution, not a deduction, and marks this game as assisted.
          </p>
          <Button size="sm" className="mt-2" onClick={onReveal} disabled={revealCell === null}>
            {revealCell === null ? 'Select an empty cell to reveal' : `Reveal ${cellLabel(revealCell)}`}
          </Button>
        </div>
      </div>
    );
  }
  const chain = r.chain;
  const last = chain[chain.length - 1];
  const target = last.placements[0];
  return (
    <div className="space-y-3">
      <ol className="space-y-1.5">
        {chain.map((d, i) => {
          const info = TECHNIQUE_BY_ID[d.technique];
          const active = i === hint.step;
          return (
            <li key={i}>
              <button
                type="button"
                onClick={() => onStep(i)}
                aria-current={active ? 'step' : undefined}
                className={cx(
                  'w-full rounded-md border px-3 py-2 text-left transition-colors',
                  active ? 'border-accent/60 bg-accent-surface' : 'border-line hover:border-line-strong',
                )}
              >
                <span className="flex items-baseline justify-between gap-2">
                  <span className="font-medium text-fg">
                    <span className="mr-2 font-mono text-xs text-fg-3">{String(i + 1).padStart(2, '0')}</span>
                    {info.name}
                  </span>
                  <span className="font-mono text-[11px] text-fg-3">tier {info.tier}</span>
                </span>
                <span className="mt-1 block text-[13px] text-fg-2">{d.explanation}</span>
              </button>
            </li>
          );
        })}
      </ol>
      <p className="text-[13px] text-fg-3">
        {chain.length > 1 ? `${chain.length - 1} supporting elimination${chain.length > 2 ? 's' : ''} lead to the placement. ` : ''}
        Highlighted cells are the evidence; struck digits are removed.
      </p>
      <Button variant="primary" onClick={onApply} className="w-full">
        Place {target.digit} at {cellLabel(target.cell)}
      </Button>
    </div>
  );
}
