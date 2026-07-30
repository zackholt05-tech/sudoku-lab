'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore, type Store } from '@/lib/store';
import {
  selectCell,
  inputDigit,
  eraseCell,
  toggleNotesMode,
  moveSelection,
  undo,
  redo,
  applyHint,
  addScore,
  type GameState,
} from '@/sudoku/game';
import { UNITS } from '@/sudoku/grid';
import { speedBonus } from '@/sudoku/scoring';
import { recordResult, unlockAchievements } from '@/lib/stats';
import { achievementsEarned, achievementById, type Achievement } from '@/sudoku/achievements';
import {
  sfxPlace,
  sfxError,
  sfxNote,
  sfxErase,
  sfxUnitComplete,
  sfxHint,
  sfxWin,
  sfxLose,
  sfxAchievement,
  toggleMusic,
  toggleSfx,
  isMusicMuted,
  isSfxMuted,
} from '@/audio/audioManager';
import Board from './Board';
import NumberPad from './NumberPad';
import TopBar from './TopBar';
import WinOverlay from './WinOverlay';
import GameOverOverlay from './GameOverOverlay';
import AchievementToast from './AchievementToast';
import { MdrRefineStrip, MdrFooter } from './Mdr';
import ShortcutsOverlay from './ShortcutsOverlay';
import type { ThemeId } from '@/lib/themes';

function inputSfx(before: GameState, after: GameState, cell: number) {
  const bc = before.cells[cell];
  const ac = after.cells[cell];
  if (before.notesMode && ac.value === 0 && bc.value === 0) {
    sfxNote();
    return;
  }
  if (ac.value !== 0 && ac.value !== bc.value) {
    if (ac.wrong) {
      sfxError();
      return;
    }
    const newlyCompleted = UNITS[cell].some(
      (unit) =>
        unit.every((c) => after.cells[c].value === after.solution[c]) &&
        !unit.every((c) => before.cells[c].value === before.solution[c]),
    );
    if (newlyCompleted) sfxUnitComplete();
    else sfxPlace();
  }
}

export default function GameScreen({
  store,
  onExit,
  onNew,
  highlight,
  showTimer,
  theme,
}: {
  store: Store<GameState>;
  onExit: () => void;
  onNew: () => void;
  highlight: boolean;
  showTimer: boolean;
  theme: ThemeId;
}) {
  const state = useStore(store);
  const dispatch = useCallback((fn: (s: GameState) => GameState) => store.setState(fn), [store]);

  const onSelect = useCallback((i: number) => dispatch((s) => selectCell(s, i)), [dispatch]);

  const onDigit = useCallback(
    (d: number) => {
      const before = store.getSnapshot();
      if (before.selected == null || before.status !== 'playing') return;
      const cell = before.selected;
      const after = inputDigit(before, cell, d);
      if (after === before) return;
      store.setState(() => after);
      inputSfx(before, after, cell);
    },
    [store],
  );

  const onErase = useCallback(() => {
    const before = store.getSnapshot();
    if (before.selected == null) return;
    const after = eraseCell(before, before.selected);
    if (after === before) return;
    store.setState(() => after);
    sfxErase();
  }, [store]);

  const onToggleNotes = useCallback(() => dispatch(toggleNotesMode), [dispatch]);
  const onUndo = useCallback(() => dispatch(undo), [dispatch]);
  const onHint = useCallback(() => {
    const before = store.getSnapshot();
    const after = applyHint(before);
    if (after === before) return;
    store.setState(() => after);
    sfxHint();
  }, [store]);

  // --- Timer ---
  const startRef = useRef(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  useEffect(() => {
    startRef.current = Date.now();
    const tick = () => {
      if (store.getSnapshot().status === 'playing') setElapsedMs(Date.now() - startRef.current);
    };
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [store]);

  // --- End-of-game finalization ---
  const [bestMs, setBestMs] = useState<number | null>(null);
  const [newBest, setNewBest] = useState(false);
  const [toast, setToast] = useState<Achievement | null>(null);
  const finalized = useRef(false);
  useEffect(() => {
    if (state.status !== 'won' && state.status !== 'lost') return;
    if (finalized.current) return;
    finalized.current = true;

    const s = store.getSnapshot();
    const elapsed = Date.now() - startRef.current;
    setElapsedMs(elapsed);
    const won = s.status === 'won';
    if (won) {
      sfxWin();
      const bonus = speedBonus(s.difficulty, elapsed);
      if (bonus > 0) dispatch((g) => addScore(g, bonus));
    } else {
      sfxLose();
    }
    const { stats, newBest: nb } = recordResult(s.difficulty, won, elapsed);
    setBestMs(stats[s.difficulty].bestMs);
    setNewBest(nb);
    if (won) {
      const ctx = {
        difficulty: s.difficulty,
        won,
        mistakes: s.mistakes,
        hintsUsed: s.hintsUsed,
        elapsedMs: elapsed,
        streak: stats[s.difficulty].currentStreak,
      };
      const newly = unlockAchievements(achievementsEarned(ctx));
      const first = newly.map(achievementById).find(Boolean);
      if (first) {
        setToast(first);
        sfxAchievement();
      }
    }
  }, [state.status, store, dispatch]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 3800);
    return () => clearTimeout(id);
  }, [toast]);

  // --- In-game mute controls ---
  const [musicMuted, setMusicMuted] = useState(() => isMusicMuted());
  const [sfxMuted, setSfxMuted] = useState(() => isSfxMuted());

  // --- Number-highlight (Shift+digit) + shortcuts legend: view-only state,
  // kept out of GameState/undo/persistence. ---
  const [highlightDigit, setHighlightDigit] = useState(0);
  const [showShortcuts, setShowShortcuts] = useState(false);
  // Clear the number-highlight when a new puzzle loads (the store swaps).
  // Adjusting state during render is React's blessed alternative to a
  // setState-in-effect.
  const [prevStore, setPrevStore] = useState(store);
  if (store !== prevStore) {
    setPrevStore(store);
    setHighlightDigit(0);
  }

  // --- Keyboard ---
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key;
      const el = document.activeElement as HTMLElement | null;
      const tag = el?.tagName;
      const isButton = tag === 'BUTTON' || el?.getAttribute('role') === 'button';

      // Never hijack keys while typing in a field.
      if (tag === 'INPUT' || tag === 'TEXTAREA' || el?.isContentEditable) return;

      // Shortcuts legend: '?' opens it; while open, only '?'/Esc act (they close it)
      // and every other key is swallowed so it can't leak to the board behind.
      if (showShortcuts) {
        if (k === '?' || k === 'Escape') setShowShortcuts(false);
        return;
      }
      if (k === '?') {
        setShowShortcuts(true);
        return;
      }
      if (k === 'Escape') {
        setHighlightDigit(0);
        return;
      }

      // Let a focused button handle its own Space/Enter activation.
      if ((k === ' ' || k === 'Enter') && isButton) return;

      // Everything below mutates or reads the puzzle — only while it's active,
      // so nothing fires behind the win/lose overlay.
      if (store.getSnapshot().status !== 'playing') return;

      // Shift+digit → highlight every cell holding that digit (e.code dodges the
      // shifted symbols !@#…). Pressing the same digit again clears it.
      if (e.shiftKey && /^(Digit|Numpad)[1-9]$/.test(e.code)) {
        e.preventDefault();
        const d = Number(e.code.slice(-1));
        setHighlightDigit((cur) => (cur === d ? 0 : d));
        return;
      }

      if ((e.ctrlKey || e.metaKey) && (k === 'z' || k === 'Z')) {
        e.preventDefault();
        dispatch(e.shiftKey ? redo : undo);
      } else if ((e.ctrlKey || e.metaKey) && (k === 'y' || k === 'Y')) {
        e.preventDefault();
        dispatch(redo);
      } else if (k >= '1' && k <= '9') {
        onDigit(Number(k));
      } else if (k === 'Backspace' || k === 'Delete' || k === '0') {
        onErase();
      } else if (k === 'ArrowUp') {
        e.preventDefault();
        dispatch((s) => moveSelection(s, -1, 0));
      } else if (k === 'ArrowDown') {
        e.preventDefault();
        dispatch((s) => moveSelection(s, 1, 0));
      } else if (k === 'ArrowLeft') {
        e.preventDefault();
        dispatch((s) => moveSelection(s, 0, -1));
      } else if (k === 'ArrowRight') {
        e.preventDefault();
        dispatch((s) => moveSelection(s, 0, 1));
      } else if (k === 'n' || k === 'N' || k === ' ') {
        if (k === ' ') e.preventDefault();
        dispatch(toggleNotesMode);
      } else if (k === 'h' || k === 'H') {
        onHint();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dispatch, onDigit, onErase, onHint, store, showShortcuts]);

  // Dev-only hook for deterministic browser verification.
  useEffect(() => {
    if (process.env.NODE_ENV === 'production') return;
    (window as unknown as { __sudoku?: unknown }).__sudoku = {
      state: () => store.getSnapshot(),
      select: (i: number) => dispatch((s) => selectCell(s, i)),
      input: (i: number, d: number) => dispatch((s) => inputDigit(s, i, d)),
      erase: (i: number) => dispatch((s) => eraseCell(s, i)),
      hint: () => dispatch(applyHint),
      solve: () =>
        dispatch((s) => {
          let n = s;
          for (let i = 0; i < 81; i++) {
            if (n.cells[i].value !== n.solution[i]) n = inputDigit(n, i, n.solution[i]);
          }
          return n;
        }),
      dispatch: (fn: (s: GameState) => GameState) => dispatch(fn),
    };
    return () => {
      delete (window as unknown as { __sudoku?: unknown }).__sudoku;
    };
  }, [store, dispatch]);

  return (
    <main className="app game">
      <TopBar
        state={state}
        elapsedMs={elapsedMs}
        onExit={onExit}
        onNew={onNew}
        musicMuted={musicMuted}
        sfxMuted={sfxMuted}
        onToggleMusic={() => setMusicMuted(toggleMusic())}
        onToggleSfx={() => setSfxMuted(toggleSfx())}
        showTimer={showTimer}
        theme={theme}
        onShowShortcuts={() => setShowShortcuts(true)}
      />
      <Board
        state={state}
        onSelect={onSelect}
        highlight={highlight}
        highlightDigit={highlightDigit}
      />
      {theme === 'severance' && <MdrRefineStrip state={state} />}
      <NumberPad
        state={state}
        onDigit={onDigit}
        onErase={onErase}
        onToggleNotes={onToggleNotes}
        onUndo={onUndo}
        onHint={onHint}
        canUndo={state.past.length > 0}
      />
      {theme === 'severance' && <MdrFooter state={state} />}
      {toast && <AchievementToast achievement={toast} />}
      {state.status === 'won' && (
        <WinOverlay
          state={state}
          elapsedMs={elapsedMs}
          bestMs={bestMs}
          newBest={newBest}
          onNew={onNew}
          onMenu={onExit}
          theme={theme}
        />
      )}
      {state.status === 'lost' && <GameOverOverlay onRetry={onNew} onMenu={onExit} />}
      {showShortcuts && <ShortcutsOverlay onClose={() => setShowShortcuts(false)} />}
    </main>
  );
}
