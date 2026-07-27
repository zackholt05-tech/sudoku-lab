'use client';

import type { ThemeId } from '@/lib/themes';

export default function StartOverlay({
  onStart,
  theme,
}: {
  onStart: () => void;
  theme: ThemeId;
}) {
  const karg = theme === 'karg';
  return (
    <div className="overlay">
      <div className="overlay-card">
        {karg ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="brand-logo overlay-logo" src="/karg-mark.png" alt="Karg" />
            <h2 className="overlay-title">Karg&nbsp;Sudoku</h2>
            <p className="overlay-sub">A data-grid sudoku · original synth signal</p>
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
