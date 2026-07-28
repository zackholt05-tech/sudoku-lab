'use client';

import { useCallback, useEffect, useState } from 'react';
import Starfield from './Starfield';
import DataField from './DataField';
import MatrixRain from './MatrixRain';
import SeveranceField from './SeveranceField';
import StartOverlay from './StartOverlay';
import MainMenu from './MainMenu';
import GameScreen from './GameScreen';
import SettingsOverlay from './SettingsOverlay';
import StatsPanel from './StatsPanel';
import {
  startAudio,
  setTheme,
  toggleMusic,
  toggleSfx,
  isMusicMuted,
  isSfxMuted,
} from '@/audio/audioManager';
import { getPuzzle, warmPuzzles, getDaily } from '@/lib/puzzleSource';
import { createStore, type Store } from '@/lib/store';
import { createGame, UNLIMITED, type GameState } from '@/sudoku/game';
import { DIFFICULTIES, type Difficulty } from '@/sudoku/types';
import { loadSettings, saveSettings, type Settings } from '@/lib/settings';
import { todayKey, yesterdayKey, dailyConfig } from '@/sudoku/daily';
import {
  loadDaily,
  isDailyDone,
  recordDailyWin,
  loadSave,
  saveGame,
  type SavedGame,
} from '@/lib/persistence';

export default function SudokuShell() {
  const [started, setStarted] = useState(false);
  const [gameStore, setGameStore] = useState<Store<GameState> | null>(null);
  const [difficulty, setDifficulty] = useState<Difficulty | null>(null);
  const [isDaily, setIsDaily] = useState(false);
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [showSettings, setShowSettings] = useState(false);
  const [showStats, setShowStats] = useState(false);
  const [saved, setSaved] = useState<SavedGame | null>(() => loadSave());
  const [musicMuted, setMusicMuted] = useState(() => isMusicMuted());
  const [sfxMuted, setSfxMuted] = useState(() => isSfxMuted());
  const [menuNonce, setMenuNonce] = useState(0);

  const gameOpts = useCallback(
    () => ({
      maxMistakes: settings.strikes ? 3 : UNLIMITED,
      autoNotes: settings.autoNotes,
      autoErase: settings.autoErase,
    }),
    [settings],
  );

  const handleStart = useCallback(() => {
    setStarted(true);
    void startAudio(settings.theme);
    warmPuzzles(DIFFICULTIES);
  }, [settings.theme]);

  const start = useCallback(
    (d: Difficulty) => {
      setDifficulty(d);
      setIsDaily(false);
      setGameStore(createStore(createGame(getPuzzle(d), gameOpts())));
    },
    [gameOpts],
  );

  const startDaily = useCallback(async () => {
    const cfg = dailyConfig(todayKey());
    setDifficulty(cfg.difficulty);
    setIsDaily(true);
    const puzzle = await getDaily(cfg.difficulty, cfg.seed);
    setGameStore(createStore(createGame(puzzle, gameOpts())));
  }, [gameOpts]);

  const doContinue = useCallback(() => {
    const s = loadSave();
    if (!s) return;
    setDifficulty(s.difficulty);
    setIsDaily(s.isDaily);
    // Older saved games predate `autoErase`; default it so behavior is consistent.
    setGameStore(createStore({ ...s.state, autoErase: s.state.autoErase ?? true }));
  }, []);

  const onNew = useCallback(() => {
    if (isDaily) {
      void startDaily();
      return;
    }
    if (difficulty) setGameStore(createStore(createGame(getPuzzle(difficulty), gameOpts())));
  }, [isDaily, difficulty, gameOpts, startDaily]);

  const exit = useCallback(() => {
    setGameStore(null);
    setSaved(loadSave());
    setMenuNonce((n) => n + 1);
  }, []);

  // Persist the in-progress game; record a daily win when it happens.
  useEffect(() => {
    if (!gameStore) return;
    const handle = () => {
      const st = gameStore.getSnapshot();
      saveGame(st, isDaily);
      if (st.status === 'won' && isDaily) {
        const key = todayKey();
        if (!isDailyDone(key)) recordDailyWin(key, yesterdayKey());
      }
    };
    const unsub = gameStore.subscribe(handle);
    handle();
    return unsub;
  }, [gameStore, isDaily]);

  // Apply the selected theme to the document root: scopes the CSS variables and
  // covers the fixed background + overlays. Default 'space'.
  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
    setTheme(settings.theme);
  }, [settings.theme]);

  const applySettings = useCallback((s: Settings) => {
    setSettings(s);
    saveSettings(s);
  }, []);

  const dailyRec = loadDaily();
  const dailyCfg = dailyConfig(todayKey());

  return (
    <>
      {settings.theme === 'karg' ? (
        <DataField />
      ) : settings.theme === 'matrix' ? (
        <MatrixRain />
      ) : settings.theme === 'severance' ? (
        <SeveranceField />
      ) : (
        <Starfield />
      )}

      {gameStore ? (
        <GameScreen
          store={gameStore}
          onExit={exit}
          onNew={onNew}
          highlight={settings.highlight}
          showTimer={settings.showTimer}
          theme={settings.theme}
        />
      ) : (
        <MainMenu
          key={menuNonce}
          theme={settings.theme}
          dailyDifficulty={dailyCfg.difficulty}
          dailyStreak={dailyRec.streak}
          dailyDone={isDailyDone(todayKey())}
          saved={saved}
          onDaily={startDaily}
          onContinue={doContinue}
          onSelect={start}
          onSettings={() => setShowSettings(true)}
          onStats={() => setShowStats(true)}
          musicMuted={musicMuted}
          sfxMuted={sfxMuted}
          onToggleMusic={() => setMusicMuted(toggleMusic())}
          onToggleSfx={() => setSfxMuted(toggleSfx())}
        />
      )}

      {showSettings && (
        <SettingsOverlay
          settings={settings}
          onChange={applySettings}
          onClose={() => setShowSettings(false)}
        />
      )}
      {showStats && <StatsPanel onClose={() => setShowStats(false)} />}
      {!started && <StartOverlay onStart={handleStart} theme={settings.theme} />}
    </>
  );
}
