'use client';

import dynamic from 'next/dynamic';

// Client-only: the game uses browser-only APIs (Web Audio, canvas starfield,
// a generation Web Worker). ssr:false is valid here because this is a Client
// Component (Next 16 App Router).
const SudokuShell = dynamic(() => import('@/components/SudokuShell'), {
  ssr: false,
  loading: () => <div className="loading">Loading Sudoku Space…</div>,
});

export default function Page() {
  return <SudokuShell />;
}
