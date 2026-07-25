import { createMusic, type Music } from './music';
import { createSfx, type Sfx } from './sfx';

// Single audio entry point. Tone.js is imported dynamically inside the user
// gesture (start overlay) — keeps it off SSR/first-paint and satisfies the
// browser autoplay policy.

let music: Music | null = null;
let sfx: Sfx | null = null;
let started = false;
let starting = false;
let musicMuted = false;
let sfxMuted = false;

export async function startAudio(): Promise<void> {
  if (started || starting) return;
  starting = true;
  try {
    const Tone = await import('tone');
    await Tone.start();
    music = createMusic(Tone);
    sfx = createSfx(Tone);
    started = true;
    if (!musicMuted) music.start();
  } finally {
    starting = false;
  }
}

export function isAudioStarted(): boolean {
  return started;
}

export function toggleMusic(): boolean {
  musicMuted = !musicMuted;
  if (music) {
    if (musicMuted) music.stop();
    else music.start();
  }
  return musicMuted;
}

export function toggleSfx(): boolean {
  sfxMuted = !sfxMuted;
  return sfxMuted;
}

export function isMusicMuted(): boolean {
  return musicMuted;
}
export function isSfxMuted(): boolean {
  return sfxMuted;
}

function play(fn: (s: Sfx) => void): void {
  if (sfx && !sfxMuted) fn(sfx);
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
