'use client';

import type { ThemeId } from '@/lib/themes';

export default function StartOverlay({
  onStart,
  theme,
}: {
  onStart: () => void;
  theme: ThemeId;
}) {
  return (
    <div className="overlay">
      <div className="overlay-card">
        {theme === 'karg' ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="brand-logo overlay-logo" src="/karg-mark.png" alt="Karg" />
            <h2 className="overlay-title">Karg&nbsp;Sudoku</h2>
            <p className="overlay-sub">A data-grid sudoku · original synth signal</p>
          </>
        ) : theme === 'matrix' ? (
          <>
            <h2 className="overlay-title">Sudoku://Matrix</h2>
            <p className="overlay-sub">Green-on-black digital rain · dystopian synth</p>
          </>
        ) : (
          <>
            <h2 className="overlay-title">Sudoku Space</h2>
            <p className="overlay-sub">A deep-space sudoku · original synth soundtrack</p>
          </>
        )}
        <button className="btn btn-primary" onClick={onStart} type="button">
          Enter
        </button>
      </div>
    </div>
  );
}
