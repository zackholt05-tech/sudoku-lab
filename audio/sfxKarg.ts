import type { Sfx } from './sfx';

type ToneModule = typeof import('tone');

// Karg UI sound effects: crisp, digital, terminal-flavored square-wave blips and
// data chirps — a "commit" click on placement, a scan-complete chirp on a solved
// unit, a query ping for hints, a process-complete run on a win. Drier and more
// clinical than the deep-space bells, to match the data-tool aesthetic.
export function createSfxKarg(Tone: ToneModule): Sfx {
  const BASE_DB = -7; // level at gain 1.0
  const out = new Tone.Volume(BASE_DB).toDestination();
  const verb = new Tone.Reverb({ decay: 0.7, wet: 0.1 }).connect(out);

  const blip = new Tone.Synth({
    oscillator: { type: 'square' },
    envelope: { attack: 0.001, decay: 0.06, sustain: 0, release: 0.03 },
    volume: -12,
  }).connect(out);

  // PolySynth so overlapping runs (e.g. win + achievement fired together) don't
  // violate a mono synth's strictly-increasing start-time constraint.
  const lead = new Tone.PolySynth(Tone.Synth, {
    oscillator: { type: 'square' },
    envelope: { attack: 0.001, decay: 0.12, sustain: 0, release: 0.08 },
    volume: -10,
  }).connect(verb);

  const buzz = new Tone.Synth({
    oscillator: { type: 'sawtooth' },
    envelope: { attack: 0.001, decay: 0.16, sustain: 0, release: 0.06 },
    volume: -13,
  }).connect(out);

  const run = (notes: string[], step = 0.05, dur = '32n', v = 0.6) => {
    const t = Tone.now();
    notes.forEach((n, i) => lead.triggerAttackRelease(n, dur, t + i * step, v));
  };

  return {
    place() {
      blip.triggerAttackRelease('C6', '32n', Tone.now(), 0.7); // crisp commit
    },
    select() {
      blip.triggerAttackRelease('G5', '64n', Tone.now(), 0.3);
    },
    note() {
      blip.triggerAttackRelease('D6', '64n', Tone.now(), 0.3);
    },
    erase() {
      const t = Tone.now();
      blip.triggerAttackRelease('E5', '64n', t, 0.4);
      blip.triggerAttackRelease('B4', '32n', t + 0.03, 0.4); // step down
    },
    error() {
      const t = Tone.now();
      buzz.triggerAttackRelease('F3', '16n', t, 0.7);
      buzz.triggerAttackRelease('E3', '16n', t + 0.03, 0.5);
    },
    unitComplete() {
      run(['C6', 'E6', 'G6'], 0.045); // scan complete
    },
    hint() {
      run(['G5', 'D6'], 0.06, '16n', 0.5); // query ping
    },
    achievement() {
      run(['C6', 'E6', 'G6', 'B6'], 0.05);
    },
    win() {
      run(['C6', 'E6', 'G6', 'C7', 'E7'], 0.08, '16n', 0.6); // process complete
    },
    lose() {
      run(['G5', 'E5', 'C5', 'G4'], 0.11, '16n', 0.5); // power down
    },
    setVolume(gain01: number) {
      out.volume.rampTo(gain01 <= 0.001 ? -60 : BASE_DB + Tone.gainToDb(gain01), 0.05);
    },
    dispose() {
      blip.dispose();
      lead.dispose();
      buzz.dispose();
      verb.dispose();
      out.dispose();
    },
  };
}
