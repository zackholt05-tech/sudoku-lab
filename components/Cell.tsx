'use client';

import { memo } from 'react';
import type { CellState } from '@/sudoku/game';

interface Props {
  cell: CellState;
  index: number;
  notes: number; // effective notes to display (may be auto-candidates)
  selected: boolean;
  peer: boolean;
  same: boolean;
  hl: boolean; // value matches the active number-highlight (Shift+digit)
  conflict: boolean;
}

function CellView({ cell, index, notes, selected, peer, same, hl, conflict }: Props) {
  const c = index % 9;
  const r = Math.floor(index / 9);
  const cls = ['cell'];
  if (c === 2 || c === 5) cls.push('bR');
  if (r === 2 || r === 5) cls.push('bB');
  if (peer) cls.push('peer');
  if (same) cls.push('same');
  if (hl) cls.push('hl');
  if (selected) cls.push('sel');
  if (cell.value) {
    cls.push(cell.given ? 'given' : 'user');
    if (cell.wrong || conflict) cls.push('conflict');
  }

  return (
    <div className={cls.join(' ')} data-index={index} role="gridcell">
      {cell.value ? (
        <span className="cell-val">{cell.value}</span>
      ) : notes ? (
        <div className="pencil" aria-hidden>
          {Array.from({ length: 9 }, (_, n) => (
            <span key={n}>{notes & (1 << (n + 1)) ? n + 1 : ''}</span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export default memo(CellView);
