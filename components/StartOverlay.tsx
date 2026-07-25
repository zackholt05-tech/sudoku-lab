'use client';

export default function StartOverlay({ onStart }: { onStart: () => void }) {
  return (
    <div className="overlay">
      <div className="overlay-card">
        <h2 className="overlay-title">Sudoku Space</h2>
        <p className="overlay-sub">A deep-space sudoku · original synth soundtrack</p>
        <button className="btn btn-primary" onClick={onStart} type="button">
          Enter
        </button>
      </div>
    </div>
  );
}
