'use client';

import { DIFFICULTIES, DIFFICULTY_LABEL, type Difficulty } from '@/sudoku/types';

const BARS: Record<Difficulty, number> = { easy: 1, medium: 2, hard: 3, extreme: 4 };

export default function DifficultyMenu({ onSelect }: { onSelect: (d: Difficulty) => void }) {
  return (
    <div className="menu">
      <p className="subtitle">Select difficulty</p>
      {DIFFICULTIES.map((d) => (
        <button key={d} className="diff-btn" onClick={() => onSelect(d)} type="button">
          <span>{DIFFICULTY_LABEL[d]}</span>
          <span className="bars" aria-hidden>
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className={`bar${i < BARS[d] ? ' on' : ''}`} />
            ))}
          </span>
        </button>
      ))}
    </div>
  );
}
