import { createMusic, type Music } from './music';
import { createSfx, type Sfx } from './sfx';
import { createMusicKarg } from './musicKarg';
import { createSfxKarg } from './sfxKarg';
import { createMusicMatrix } from './musicMatrix';
import { createSfxMatrix } from './sfxMatrix';
import { createMusicSeverance } from './musicSeverance';
import { createSfxSeverance } from './sfxSeverance';
import { loadJSON, saveJSON } from '@/lib/storage';
import type { ThemeId } from '@/lib/themes';

// Single audio entry point. Tone.js is imported dynamically inside the user
// gesture (start overlay) — keeps it off SSR/first-paint and satisfies the
// browser autoplay policy. Each theme supplies its own music + sfx set, swapped
// live by setTheme(). Volume + mute persist to localStorage.

type ToneModule = typeof import('tone');

const MUSIC_FACTORIES: Record<ThemeId, (t: ToneModule) => Music> = {
  space: createMusic,
  karg: createMusicKarg,
  matrix: createMusicMatrix,
  severance: createMusicSeverance,
};
const SFX_FACTORIES: Record<ThemeId, (t: ToneModule) => Sfx> = {
  space: createSfx,
  karg: createSfxKarg,
  matrix: createSfxMatrix,
  severance: createSfxSeverance,
};

interface AudioPrefs {
  musicVolume: number; // 0..1
  sfxVolume: number; // 0..1
  musicMuted: boolean;
  sfxMuted: boolean;
}
const PREFS_KEY = 'audio';
const DEFAULT_PREFS: AudioPrefs = {
  musicVolume: 0.7,
  sfxVolume: 0.8,
  musicMuted: false,
  sfxMuted: false,
};
const prefs: AudioPrefs = { ...DEFAULT_PREFS, ...loadJSON<Partial<AudioPrefs>>(PREFS_KEY, {}) };
const savePrefs = () => saveJSON(PREFS_KEY, prefs);
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

let Tone: ToneModule | null = null;
let music: Music | null = null;
let sfx: Sfx | null = null;
let currentTheme: ThemeId = 'space';
let started = false;
let starting = false;

function buildForTheme(theme: ThemeId): void {
  if (!Tone) return;
  music = MUSIC_FACTORIES[theme](Tone);
  sfx = SFX_FACTORIES[theme](Tone);
  music.setVolume(prefs.musicMuted ? 0 : prefs.musicVolume);
  sfx.setVolume(prefs.sfxVolume);
  currentTheme = theme;
}

export async function startAudio(theme: ThemeId = currentTheme): Promise<void> {
  if (started || starting) return;
  starting = true;
  try {
    Tone = await import('tone');
    await Tone.start();
    buildForTheme(theme);
    started = true;
    if (!prefs.musicMuted) music!.start();
  } finally {
    starting = false;
  }
}

/** Swap the active theme's music + sfx set (live, if audio has started). */
export function setTheme(theme: ThemeId): void {
  if (theme === currentTheme) return;
  if (!started || !Tone) {
    currentTheme = theme;
    return;
  }
  const resume = !prefs.musicMuted;
  if (music) {
    music.stop();
    music.dispose();
    music = null;
  }
  if (sfx) {
    sfx.dispose();
    sfx = null;
  }
  buildForTheme(theme);
  if (resume) music!.start();
}

export function isAudioStarted(): boolean {
  return started;
}

export function toggleMusic(): boolean {
  prefs.musicMuted = !prefs.musicMuted;
  savePrefs();
  if (music) {
    if (prefs.musicMuted) {
      music.stop();
    } else {
      music.setVolume(prefs.musicVolume);
      music.start();
    }
  }
  return prefs.musicMuted;
}

export function toggleSfx(): boolean {
  prefs.sfxMuted = !prefs.sfxMuted;
  savePrefs();
  return prefs.sfxMuted;
}

export function isMusicMuted(): boolean {
  return prefs.musicMuted;
}
export function isSfxMuted(): boolean {
  return prefs.sfxMuted;
}

export function getMusicVolume(): number {
  return prefs.musicVolume;
}
export function setMusicVolume(v: number): void {
  prefs.musicVolume = clamp01(v);
  savePrefs();
  if (music && !prefs.musicMuted) music.setVolume(prefs.musicVolume);
}

export function getSfxVolume(): number {
  return prefs.sfxVolume;
}
export function setSfxVolume(v: number): void {
  prefs.sfxVolume = clamp01(v);
  savePrefs();
  if (sfx) sfx.setVolume(prefs.sfxVolume);
}

function play(fn: (s: Sfx) => void): void {
  if (sfx && !prefs.sfxMuted) fn(sfx);
}

export const sfxPlace = () => play((s) => s.place());
export const sfxSelect = () => play((s) => s.select());
export const sfxNote = () => play((s) => s.note());
export const sfxErase = () => play((s) => s.erase());
export const sfxError = () => play((s) => s.error());
export const sfxUnitComplete = () => play((s) => s.unitComplete());
export const sfxHint = () => play((s) => s.hint());
export const sfxAchievement = () => play((s) => s.achievement());
export const sfxWin = () => play((s) => s.win());
export const sfxLose = () => play((s) => s.lose());
