'use client';

import { useEffect, useMemo, useRef } from 'react';
import Cell from './Cell';
import { findConflicts, cellValues, type GameState } from '@/sudoku/game';
import { PEERS, candidatesMask } from '@/sudoku/grid';

export default function Board({
  state,
  onSelect,
  highlight,
  highlightDigit,
}: {
  state: GameState;
  onSelect: (i: number) => void;
  highlight: boolean;
  highlightDigit: number; // 0 = none; otherwise light up every cell with this value
}) {
  const conflicts = useMemo(() => findConflicts(state.cells), [state.cells]);
  const sel = state.selected;
  const peerSet = useMemo(() => (sel == null ? new Set<number>() : new Set(PEERS[sel])), [sel]);
  const selValue = sel != null ? state.cells[sel].value : 0;
  const autoVals = useMemo(
    () => (state.autoNotes ? cellValues(state.cells) : null),
    [state.autoNotes, state.cells],
  );

  const boardRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = boardRef.current;
    if (!el) return;
    const handler = (e: PointerEvent) => {
      const target = (e.target as HTMLElement).closest('.cell') as HTMLElement | null;
      if (!target) return;
      const idx = Number(target.dataset.index);
      if (!Number.isNaN(idx)) onSelect(idx);
    };
    el.addEventListener('pointerdown', handler);
    return () => el.removeEventListener('pointerdown', handler);
  }, [onSelect]);

  return (
    <div className="board-wrap">
      <div className="board" ref={boardRef} role="grid" aria-label="Sudoku board">
        {state.cells.map((cell, i) => {
          const notes =
            autoVals && cell.value === 0 && !cell.given
              ? candidatesMask(autoVals, i)
              : cell.notes;
          return (
            <Cell
              key={i}
              cell={cell}
              index={i}
              notes={notes}
              selected={i === sel}
              peer={highlight && peerSet.has(i)}
              same={highlight && selValue !== 0 && cell.value === selValue && i !== sel}
              hl={highlightDigit !== 0 && cell.value === highlightDigit}
              conflict={conflicts.has(i)}
            />
          );
        })}
      </div>
    </div>
  );
}
