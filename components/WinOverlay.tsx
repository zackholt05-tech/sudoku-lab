'use client';

import { DIFFICULTY_LABEL } from '@/sudoku/types';
import { formatTime } from '@/sudoku/scoring';
import type { GameState } from '@/sudoku/game';
import type { ThemeId } from '@/lib/themes';

export default function WinOverlay({
  state,
  elapsedMs,
  bestMs,
  newBest,
  onNew,
  onMenu,
  theme,
}: {
  state: GameState;
  elapsedMs: number;
  bestMs: number | null;
  newBest: boolean;
  onNew: () => void;
  onMenu: () => void;
  theme: ThemeId;
}) {
  const severance = theme === 'severance';
  return (
    <div className="overlay">
      <div className="overlay-card">
        <h2 className="overlay-title">{severance ? 'Refinement Complete' : 'Solved'}</h2>
        {severance && <p className="overlay-record">100% Refined</p>}
        {newBest && <p className="overlay-record">New best time!</p>}

        <div className="win-stats">
          <div>
            <span className="k">Time</span>
            <span className="v">{formatTime(elapsedMs)}</span>
          </div>
          <div>
            <span className="k">Score</span>
            <span className="v">{state.score.toLocaleString()}</span>
          </div>
          <div>
            <span className="k">Best</span>
            <span className="v">{bestMs != null ? formatTime(bestMs) : '—'}</span>
          </div>
        </div>

        <p className="overlay-sub">
          {DIFFICULTY_LABEL[state.difficulty]} · {state.mistakes} mistake
          {state.mistakes === 1 ? '' : 's'} · {state.hintsUsed} hint
          {state.hintsUsed === 1 ? '' : 's'}
        </p>

        <div className="btn-row">
          <button className="btn" onClick={onMenu} type="button">
            Menu
          </button>
          <button className="btn btn-primary" onClick={onNew} type="button">
            New Puzzle
          </button>
        </div>
      </div>
    </div>
  );
}
