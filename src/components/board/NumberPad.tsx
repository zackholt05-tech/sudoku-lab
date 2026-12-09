/**
 * Number pad (1–9) with optional remaining counts, plus the common board
 * actions. Digits are never disabled just because nine copies are placed,
 * because some of those placements may be wrong; they are dimmed instead.
 */
'use client';

import type { ReactNode } from 'react';
import { cx } from '@/components/ui/primitives';

export function NumberPad({
  counts,
  showRemaining,
  notesMode,
  onDigit,
  disabled,
}: {
  /** Placed count per digit (index 1..9). */
  counts: readonly number[];
  showRemaining: boolean;
  notesMode: boolean;
  onDigit: (d: number) => void;
  disabled?: boolean;
}) {
  return (
    <div className="grid grid-cols-9 gap-1 sm:gap-1.5" role="group" aria-label={notesMode ? 'Toggle note' : 'Place digit'}>
      {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => {
        const remaining = Math.max(0, 9 - (counts[d] ?? 0));
        return (
          <button
            key={d}
            type="button"
            disabled={disabled}
            onClick={() => onDigit(d)}
            aria-label={`${notesMode ? 'Note' : 'Digit'} ${d}${showRemaining ? `, ${remaining} remaining` : ''}`}
            className={cx(
              'relative flex h-12 flex-col items-center justify-center rounded-md border transition-colors sm:h-14',
              notesMode ? 'border-accent/40 bg-accent-surface/50' : 'border-line bg-panel',
              'hover:border-line-strong active:bg-elevated disabled:opacity-40',
              remaining === 0 && 'opacity-45',
            )}
          >
            <span className={cx('font-display leading-none font-light num-tabular', notesMode ? 'text-[18px] text-fg-2' : 'text-[24px] text-fg')}>{d}</span>
            {showRemaining ? <span className="mt-0.5 font-mono text-[10px] leading-none text-fg-3">{remaining}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

export function ToolButton({
  label,
  shortcut,
  onClick,
  pressed,
  disabled,
  children,
}: {
  label: string;
  shortcut?: string;
  onClick: () => void;
  pressed?: boolean;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={pressed}
      aria-keyshortcuts={shortcut}
      title={shortcut ? `${label} (${shortcut})` : label}
      className={cx(
        'flex h-12 min-w-12 flex-1 flex-col items-center justify-center gap-0.5 rounded-md border text-[11px] transition-colors disabled:opacity-40',
        pressed ? 'border-accent/60 bg-accent-surface text-accent' : 'border-line bg-panel text-fg-2 hover:border-line-strong hover:text-fg',
      )}
    >
      {children}
      <span>{label}</span>
    </button>
  );
}
