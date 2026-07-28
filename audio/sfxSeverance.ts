import type { Sfx } from './sfx';

type ToneModule = typeof import('tone');

// Severance UI sound effects: a quiet refinement terminal. Soft rounded taps for
// input, a warm ascending vibraphone chime when a unit is "refined", a gentle
// dissonant tone on error, a "quota reached" arpeggio on a win, a resigned
// descending figure on a loss. Warm and eerie — never harsh.
export function createSfxSeverance(Tone: ToneModule): Sfx {
  const BASE_DB = -8; // level at gain 1.0
  const out = new Tone.Volume(BASE_DB).toDestination();
  const verb = new Tone.Reverb({ decay: 1.4, wet: 0.14 }).connect(out);

  // Soft terminal tap — monophonic, only ever single strictly-ordered hits.
  const tap = new Tone.Synth({
    oscillator: { type: 'triangle' },
    envelope: { attack: 0.002, decay: 0.08, sustain: 0, release: 0.05 },
    volume: -14,
  }).connect(out);

  // Vibraphone-ish bell for chimes. PolySynth so overlapping runs (a win that
  // fires alongside an achievement) can never violate a mono synth's
  // strictly-increasing start-time constraint.
  const bell = new Tone.PolySynth(Tone.FMSynth, {
    harmonicity: 3.5,
    modulationIndex: 5,
    oscillator: { type: 'sine' },
    envelope: { attack: 0.004, decay: 1.1, sustain: 0, release: 0.9 },
    modulation: { type: 'sine' },
    modulationEnvelope: { attack: 0.004, decay: 0.2, sustain: 0, release: 0.4 },
    volume: -12,
  }).connect(verb);

  const run = (notes: string[], step = 0.09, dur = '8n', v = 0.5) => {
    const t = Tone.now();
    notes.forEach((n, i) => bell.triggerAttackRelease(n, dur, t + i * step, v));
  };

  return {
    place() {
      tap.triggerAttackRelease('C5', '32n', Tone.now(), 0.5); // key press
    },
    select() {
      tap.triggerAttackRelease('G4', '64n', Tone.now(), 0.3);
    },
    note() {
      tap.triggerAttackRelease('E5', '64n', Tone.now(), 0.3);
    },
    erase() {
      const t = Tone.now();
      tap.triggerAttackRelease('A4', '64n', t, 0.35);
      tap.triggerAttackRelease('D4', '32n', t + 0.03, 0.3); // backspace
    },
    error() {
      // gentle dissonant minor-2nd — unsettling, not harsh
      bell.triggerAttackRelease(['A3', 'A#3'], '8n', Tone.now(), 0.4);
    },
    unitComplete() {
      run(['E5', 'A5', 'C6'], 0.08); // warm "refined" chime
    },
    hint() {
      run(['C5', 'G5'], 0.09, '8n', 0.4); // soft ping
    },
    achievement() {
      run(['A4', 'C5', 'E5', 'A5'], 0.1);
    },
    win() {
      run(['A4', 'C5', 'E5', 'A5', 'C6', 'E6'], 0.11, '8n', 0.55); // quota reached
    },
    lose() {
      run(['A4', 'F4', 'D4', 'A3'], 0.13, '4n', 0.45); // connection lost
    },
    setVolume(gain01: number) {
      out.volume.rampTo(gain01 <= 0.001 ? -60 : BASE_DB + Tone.gainToDb(gain01), 0.05);
    },
    dispose() {
      tap.dispose();
      bell.dispose();
      verb.dispose();
      out.dispose();
    },
  };
}
