'use client';

import { DIFFICULTY_LABEL } from '@/sudoku/types';
import { UNLIMITED, type GameState } from '@/sudoku/game';
import { formatTime } from '@/sudoku/scoring';
import type { ThemeId } from '@/lib/themes';
import { MdrHeader } from './Mdr';

export default function TopBar({
  state,
  elapsedMs,
  onExit,
  onNew,
  musicMuted,
  sfxMuted,
  onToggleMusic,
  onToggleSfx,
  showTimer,
  theme,
  onShowShortcuts,
}: {
  state: GameState;
  elapsedMs: number;
  onExit: () => void;
  onNew: () => void;
  musicMuted: boolean;
  sfxMuted: boolean;
  onToggleMusic: () => void;
  onToggleSfx: () => void;
  showTimer: boolean;
  theme: ThemeId;
  onShowShortcuts: () => void;
}) {
  const showLives = state.maxMistakes !== UNLIMITED;
  const remaining = Math.max(0, state.maxMistakes - state.mistakes);

  return (
    <div className="hud">
      {theme === 'severance' && (
        <MdrHeader state={state} label={DIFFICULTY_LABEL[state.difficulty]} />
      )}
      <div className="hud-row">
        <button className="chip-btn" onClick={onExit} type="button">
          Menu
        </button>
        <span className="chip diff-chip">{DIFFICULTY_LABEL[state.difficulty]}</span>
        <div className="controls">
          <button
            className={`icon-btn${musicMuted ? ' is-off' : ''}`}
            onClick={onToggleMusic}
            type="button"
            aria-label="Toggle music"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M9 18V5l10-2v13" />
              <circle cx="6" cy="18" r="3" />
              <circle cx="16" cy="16" r="3" />
            </svg>
          </button>
          <button
            className={`icon-btn${sfxMuted ? ' is-off' : ''}`}
            onClick={onToggleSfx}
            type="button"
            aria-label="Toggle sound effects"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M4 9v6h4l5 4V5L8 9H4z" />
              <path d="M17 8a5 5 0 0 1 0 8" />
            </svg>
          </button>
          <button
            className="icon-btn"
            onClick={onShowShortcuts}
            type="button"
            aria-label="Keyboard shortcuts"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="12" cy="12" r="10" />
              <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
          </button>
        </div>
        <button className="chip-btn" onClick={onNew} type="button">
          New
        </button>
      </div>
      <div className="hud-row">
        <span className="chip" style={showTimer ? undefined : { visibility: 'hidden' }}>
          <b>Time</b>
          {formatTime(elapsedMs)}
        </span>
        {showLives ? (
          <span className="lives" aria-label={`${remaining} lives remaining`}>
            {Array.from({ length: state.maxMistakes }, (_, i) => (
              <i key={i} className={`pip${i < remaining ? '' : ' off'}`} />
            ))}
          </span>
        ) : (
          <span className="chip">
            <b>Mistakes</b>
            {state.mistakes}
          </span>
        )}
        <span className="chip">
          <b>Score</b>
          {state.score.toLocaleString()}
        </span>
      </div>
    </div>
  );
}
