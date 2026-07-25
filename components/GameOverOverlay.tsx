'use client';

export default function GameOverOverlay({
  onRetry,
  onMenu,
}: {
  onRetry: () => void;
  onMenu: () => void;
}) {
  return (
    <div className="overlay">
      <div className="overlay-card">
        <h2 className="overlay-title">Out of Lives</h2>
        <p className="overlay-sub">Too many mistakes — this sector is lost.</p>
        <div className="btn-row">
          <button className="btn" onClick={onMenu} type="button">
            Menu
          </button>
          <button className="btn btn-primary" onClick={onRetry} type="button">
            New Puzzle
          </button>
        </div>
      </div>
    </div>
  );
}
