'use client';

import type { GameState } from '@/sudoku/game';

// Original wireframe globe — the NUMEN corporate mark. A homage to the retro
// corporate look, hand-drawn here (not any real company's logo).
export function MdrGlobe({ className = 'mdr-globe' }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 64 44"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <ellipse cx="32" cy="22" rx="30" ry="20" />
      <ellipse cx="32" cy="22" rx="10.5" ry="20" />
      <ellipse cx="32" cy="22" rx="21" ry="20" />
      <line x1="2" y1="22" x2="62" y2="22" />
      <line x1="9" y1="11" x2="55" y2="11" strokeWidth="1" opacity="0.75" />
      <line x1="9" y1="33" x2="55" y2="33" strokeWidth="1" opacity="0.75" />
    </svg>
  );
}

function filledCount(state: GameState): number {
  let n = 0;
  for (let i = 0; i < 81; i++) if (state.cells[i].value !== 0) n += 1;
  return n;
}

// MDR header band: refiner "file" name, live refinement %, and the NUMEN mark.
export function MdrHeader({ state, label }: { state: GameState; label: string }) {
  const pct = Math.round((filledCount(state) / 81) * 100);
  return (
    <div className="mdr-header">
      <span className="mdr-name">{label}</span>
      <span className="mdr-refined">{pct}% Refined</span>
      <span className="mdr-brand">
        <MdrGlobe />
        <span className="mdr-wordmark" style={{ fontSize: '14px', letterSpacing: '4px' }}>
          NUMEN
        </span>
      </span>
    </div>
  );
}

// The five "bins" of the show become nine real per-box refinement bars.
export function MdrRefineStrip({ state }: { state: GameState }) {
  const boxes = new Array(9).fill(0);
  for (let i = 0; i < 81; i++) {
    const r = Math.floor(i / 9);
    const c = i % 9;
    const b = Math.floor(r / 3) * 3 + Math.floor(c / 3);
    if (state.cells[i].value !== 0 && state.cells[i].value === state.solution[i]) boxes[b] += 1;
  }
  return (
    <div className="mdr-strip" aria-hidden="true">
      {boxes.map((n, b) => {
        const pct = Math.round((n / 9) * 100);
        return (
          <div key={b} className={`mdr-bar${pct === 100 ? ' done' : ''}`}>
            <div className="mdr-bar-fill" style={{ width: `${pct}%` }} />
          </div>
        );
      })}
    </div>
  );
}

// Decorative hex memory-address footer that drifts as the grid fills.
export function MdrFooter({ state }: { state: GameState }) {
  const filled = filledCount(state);
  const hex = (v: number) => (v >>> 0).toString(16).toUpperCase().padStart(8, '0').slice(-8);
  const a = hex(0x000010ee + filled * 37 + state.score);
  const b = hex(0x00107200 + filled * 613);
  return (
    <div className="mdr-footer" aria-hidden="true">
      0x{a} : 0x{b}
    </div>
  );
}
