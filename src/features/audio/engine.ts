/**
 * Audio engine. Silent until the player enables sound: Tone.js is imported
 * only then (inside a user gesture, as browsers require), music and input
 * sounds follow preferences live, and nothing plays by default, including in
 * Zen.
 */

import type { Prefs } from '@/storage/prefs';
import { MUSIC_FACTORIES, type Music } from './music';
import { trackById } from './tracks';

type ToneModule = typeof import('tone');
/**
 * Input sounds. `error` plays only when live checking is on (so sound never
 * reveals more than the board shows); `unit` marks a row, column or box filled.
 */
export type EffectKind = 'select' | 'place' | 'note' | 'erase' | 'error' | 'unit' | 'hint' | 'complete';

let Tone: ToneModule | null = null;
let loading: Promise<ToneModule> | null = null;
let music: Music | null = null;
let musicTrack: string | null = null;
let effects: { play(k: EffectKind): void; setVolume(g: number): void; dispose(): void } | null = null;
let audioPrefs: Prefs['audio'] | null = null;

async function loadTone(): Promise<ToneModule> {
  loading ??= import('tone').then(async (t) => {
    await t.start();
    Tone = t;
    return t;
  });
  return loading;
}

function makeEffects(T: ToneModule) {
  const out = new T.Volume(-12).toDestination();
  const tick = new T.Synth({ oscillator: { type: 'sine' }, envelope: { attack: 0.002, decay: 0.07, sustain: 0, release: 0.04 }, volume: -8 }).connect(out);
  const soft = new T.Synth({ oscillator: { type: 'triangle' }, envelope: { attack: 0.002, decay: 0.05, sustain: 0, release: 0.03 }, volume: -14 }).connect(out);
  const bell = new T.PolySynth(T.Synth, { oscillator: { type: 'sine' }, envelope: { attack: 0.004, decay: 0.6, sustain: 0, release: 0.8 }, volume: -12 }).connect(out);
  const buzz = new T.Synth({ oscillator: { type: 'square' }, envelope: { attack: 0.004, decay: 0.12, sustain: 0, release: 0.05 }, volume: -24 }).connect(out);
  return {
    play(k: EffectKind) {
      const now = T.now();
      switch (k) {
        case 'select':
          soft.triggerAttackRelease('A5', '128n', now, 0.12);
          break;
        case 'place':
          tick.triggerAttackRelease('A5', '64n', now, 0.6);
          break;
        case 'note':
          soft.triggerAttackRelease('E6', '64n', now, 0.35);
          break;
        case 'erase':
          soft.triggerAttackRelease('A4', '64n', now, 0.4);
          break;
        case 'error':
          buzz.triggerAttackRelease('E3', '32n', now, 0.5);
          break;
        case 'unit':
          bell.triggerAttackRelease(['A5', 'E6'], '16n', now, 0.3);
          break;
        case 'hint':
          ['E5', 'B5'].forEach((n, i) => bell.triggerAttackRelease(n, '16n', now + i * 0.07, 0.25));
          break;
        case 'complete':
          ['D5', 'A5', 'E6'].forEach((n, i) => bell.triggerAttackRelease(n, '8n', now + i * 0.09, 0.4));
          break;
      }
    },
    setVolume(g: number) {
      out.volume.rampTo(g <= 0.001 ? -60 : -12 + T.gainToDb(g), 0.05);
    },
    dispose() {
      tick.dispose();
      soft.dispose();
      buzz.dispose();
      bell.dispose();
      out.dispose();
    },
  };
}

/** Bring audio in line with preferences. Call from a user gesture to allow starting. */
export async function syncAudio(p: Prefs['audio'], fromGesture: boolean): Promise<void> {
  audioPrefs = p;
  const wanted = p.musicEnabled || p.effectsEnabled;
  if (!wanted && !Tone) return;
  if (!Tone) {
    if (!fromGesture) return; // wait for a gesture
    await loadTone();
  }
  const T = Tone!;
  if (p.musicEnabled) {
    if (!music || musicTrack !== p.track) {
      music?.stop();
      music?.dispose();
      music = MUSIC_FACTORIES[trackById(p.track).id](T);
      musicTrack = p.track;
    }
    music.setVolume(p.musicVolume);
    music.start();
  } else if (music) {
    music.stop();
  }
  if (p.effectsEnabled) {
    effects ??= makeEffects(T);
    effects.setVolume(p.effectsVolume);
  }
}

/** Play an input sound if enabled and loaded; never loads audio by itself. */
export function playEffect(kind: EffectKind): void {
  if (effects && audioPrefs?.effectsEnabled) effects.play(kind);
}
