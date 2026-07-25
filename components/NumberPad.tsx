'use client';

import { digitCounts, type GameState } from '@/sudoku/game';

interface Props {
  state: GameState;
  onDigit: (d: number) => void;
  onErase: () => void;
  onToggleNotes: () => void;
  onUndo: () => void;
  onHint: () => void;
  canUndo?: boolean;
}

export default function NumberPad({
  state,
  onDigit,
  onErase,
  onToggleNotes,
  onUndo,
  onHint,
  canUndo = false,
}: Props) {
  const counts = digitCounts(state.cells);

  return (
    <div className="pad-wrap">
      <div className="pad">
        {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => {
          const remaining = 9 - counts[n];
          return (
            <button
              key={n}
              className="pad-btn"
              onClick={() => onDigit(n)}
              disabled={remaining <= 0}
              type="button"
              aria-label={`Enter ${n}`}
            >
              {n}
              <span className="cnt">{remaining > 0 ? remaining : ''}</span>
            </button>
          );
        })}
      </div>
      <div className="tools">
        <button className="tool" onClick={onUndo} disabled={!canUndo} type="button">
          Undo
        </button>
        <button className="tool" onClick={onErase} type="button">
          Erase
        </button>
        <button
          className={`tool${state.notesMode ? ' on' : ''}`}
          onClick={onToggleNotes}
          type="button"
          aria-pressed={state.notesMode}
        >
          Notes
        </button>
        <button className="tool" onClick={onHint} type="button">
          Hint
        </button>
      </div>
    </div>
  );
}
