import type { Sfx } from './sfx';

type ToneModule = typeof import('tone');

// Matrix UI sound effects: a code terminal. Dry keystroke blips, a harsh glitch
// buzz on errors, a "compile OK" chirp on a solved unit, an "ACCESS GRANTED"
// digital arpeggio on a win, a "connection lost" fall on a loss. Lightly
// distorted for a gritty edge.
export function createSfxMatrix(Tone: ToneModule): Sfx {
  const BASE_DB = -7; // level at gain 1.0
  const out = new Tone.Volume(BASE_DB).toDestination();
  const verb = new Tone.Reverb({ decay: 0.6, wet: 0.08 }).connect(out);
  const crush = new Tone.Distortion(0.16).connect(verb);

  // Monophonic keystroke blip — used for single, strictly-ordered hits.
  const key = new Tone.Synth({
    oscillator: { type: 'square' },
    envelope: { attack: 0.001, decay: 0.05, sustain: 0, release: 0.02 },
    volume: -13,
  }).connect(out);

  const buzz = new Tone.Synth({
    oscillator: { type: 'sawtooth' },
    envelope: { attack: 0.001, decay: 0.18, sustain: 0, release: 0.05 },
    volume: -12,
  }).connect(out);

  // PolySynth so overlapping runs (win + achievement fired together) can't
  // violate a mono synth's strictly-increasing start-time constraint.
  const lead = new Tone.PolySynth(Tone.Synth, {
    oscillator: { type: 'square' },
    envelope: { attack: 0.001, decay: 0.12, sustain: 0, release: 0.08 },
    volume: -12,
  }).connect(crush);

  const run = (notes: string[], step = 0.05, dur = '32n', v = 0.6) => {
    const t = Tone.now();
    notes.forEach((n, i) => lead.triggerAttackRelease(n, dur, t + i * step, v));
  };

  return {
    place() {
      key.triggerAttackRelease('C4', '32n', Tone.now(), 0.7); // keypress
    },
    select() {
      key.triggerAttackRelease('G4', '64n', Tone.now(), 0.3);
    },
    note() {
      key.triggerAttackRelease('A4', '64n', Tone.now(), 0.3);
    },
    erase() {
      const t = Tone.now();
      key.triggerAttackRelease('E4', '64n', t, 0.4);
      key.triggerAttackRelease('A3', '32n', t + 0.03, 0.4); // backspace
    },
    error() {
      const t = Tone.now();
      buzz.triggerAttackRelease('A2', '16n', t, 0.7);
      buzz.triggerAttackRelease('Bb2', '16n', t + 0.02, 0.5); // dissonant glitch
    },
    unitComplete() {
      run(['A4', 'C5', 'E5'], 0.045); // compile OK
    },
    hint() {
      run(['E5', 'B5'], 0.06, '16n', 0.5); // scan ping
    },
    achievement() {
      run(['A4', 'C5', 'E5', 'A5'], 0.05);
    },
    win() {
      run(['A4', 'C5', 'E5', 'A5', 'C6'], 0.08, '16n', 0.6); // access granted
    },
    lose() {
      run(['A4', 'F4', 'C4', 'A3'], 0.12, '16n', 0.5); // connection lost
    },
    setVolume(gain01: number) {
      out.volume.rampTo(gain01 <= 0.001 ? -60 : BASE_DB + Tone.gainToDb(gain01), 0.05);
    },
    dispose() {
      key.dispose();
      buzz.dispose();
      lead.dispose();
      crush.dispose();
      verb.dispose();
      out.dispose();
    },
  };
}
