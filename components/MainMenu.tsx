'use client';

import DifficultyMenu from './DifficultyMenu';
import { DIFFICULTY_LABEL, type Difficulty } from '@/sudoku/types';
import type { SavedGame } from '@/lib/persistence';
import type { ThemeId } from '@/lib/themes';
import { MdrGlobe } from './Mdr';

interface Props {
  theme: ThemeId;
  dailyDifficulty: Difficulty;
  dailyStreak: number;
  dailyDone: boolean;
  saved: SavedGame | null;
  onDaily: () => void;
  onContinue: () => void;
  onSelect: (d: Difficulty) => void;
  onSettings: () => void;
  onStats: () => void;
  musicMuted: boolean;
  sfxMuted: boolean;
  onToggleMusic: () => void;
  onToggleSfx: () => void;
}

export default function MainMenu(props: Props) {
  return (
    <main className="app menu-screen">
      {props.theme === 'karg' ? (
        <div className="brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="brand-logo" src="/karg-logo.png" alt="Karg" />
          <span className="brand-sub">Sudoku</span>
        </div>
      ) : props.theme === 'matrix' ? (
        <div className="brand">
          <h1 className="term-title">Sudoku</h1>
          <span className="term-sub">{'// digital rain'}</span>
        </div>
      ) : props.theme === 'severance' ? (
        <div className="mdr-lockup">
          <MdrGlobe />
          <h1 className="mdr-wordmark">NUMEN</h1>
          <span className="mdr-sub">Macrodata Refinement</span>
        </div>
      ) : (
        <h1 className="title">Sudoku&nbsp;Space</h1>
      )}

      <div className="menu">
        <button className="btn btn-primary daily-btn" onClick={props.onDaily} type="button">
          <span>Daily Challenge</span>
          <span className="daily-meta">
            {DIFFICULTY_LABEL[props.dailyDifficulty]} · Streak {props.dailyStreak}
            {props.dailyDone ? ' · Done' : ''}
          </span>
        </button>

        {props.saved && (
          <button className="btn resume-btn" onClick={props.onContinue} type="button">
            <span>Continue</span>
            <span className="daily-meta">
              {DIFFICULTY_LABEL[props.saved.difficulty]}
              {props.saved.isDaily ? ' · Daily' : ''} · {props.saved.filled}/81
            </span>
          </button>
        )}
      </div>

      <DifficultyMenu onSelect={props.onSelect} />

      <div className="menu-footer">
        <button className="chip-btn" onClick={props.onSettings} type="button">
          Settings
        </button>
        <button className="chip-btn" onClick={props.onStats} type="button">
          Stats
        </button>
        <div className="controls">
          <button
            className={`icon-btn${props.musicMuted ? ' is-off' : ''}`}
            onClick={props.onToggleMusic}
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
            className={`icon-btn${props.sfxMuted ? ' is-off' : ''}`}
            onClick={props.onToggleSfx}
            type="button"
            aria-label="Toggle sound effects"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M4 9v6h4l5 4V5L8 9H4z" />
              <path d="M17 8a5 5 0 0 1 0 8" />
            </svg>
          </button>
        </div>
      </div>
    </main>
  );
}
