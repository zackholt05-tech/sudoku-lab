type ToneModule = typeof import('tone');

export interface Sfx {
  place(): void;
  select(): void;
  note(): void;
  erase(): void;
  error(): void;
  unitComplete(): void;
  hint(): void;
  achievement(): void;
  win(): void;
  lose(): void;
  /** Set output level from a 0..1 linear gain (1 = the set's designed level). */
  setVolume(gain01: number): void;
  dispose(): void;
}

// Crisp, spacey UI sound effects to sit under the synthwave music.
export function createSfx(Tone: ToneModule): Sfx {
  const BASE_DB = -7; // level at gain 1.0
  const out = new Tone.Volume(BASE_DB).toDestination();
  const reverb = new Tone.Reverb({ decay: 1.8, wet: 0.18 }).connect(out);

  const bell = new Tone.PolySynth(Tone.Synth, {
    oscillator: { type: 'triangle' },
    envelope: { attack: 0.004, decay: 0.18, sustain: 0, release: 0.2 },
    volume: -6,
  }).connect(reverb);

  const blip = new Tone.Synth({
    oscillator: { type: 'sine' },
    envelope: { attack: 0.003, decay: 0.09, sustain: 0, release: 0.05 },
    volume: -9,
  }).connect(out);

  const buzz = new Tone.Synth({
    oscillator: { type: 'sawtooth' },
    envelope: { attack: 0.002, decay: 0.2, sustain: 0, release: 0.08 },
    volume: -15,
  }).connect(out);

  const run = (notes: string[], step = 0.06, dur = '16n', v = 0.6) => {
    const t = Tone.now();
    notes.forEach((n, i) => bell.triggerAttackRelease(n, dur, t + i * step, v));
  };

  return {
    place() {
      blip.triggerAttackRelease('C5', '32n', Tone.now(), 0.9);
    },
    select() {
      blip.triggerAttackRelease('G4', '64n', Tone.now(), 0.4);
    },
    note() {
      blip.triggerAttackRelease('E5', '64n', Tone.now(), 0.35);
    },
    erase() {
      blip.triggerAttackRelease('A3', '32n', Tone.now(), 0.5);
    },
    error() {
      const t = Tone.now();
      buzz.triggerAttackRelease('C3', '8n', t, 0.8);
      buzz.triggerAttackRelease('B2', '8n', t + 0.02, 0.5);
    },
    unitComplete() {
      run(['C5', 'E5', 'G5'], 0.06);
    },
    hint() {
      run(['G5', 'C6'], 0.07, '16n', 0.5);
    },
    achievement() {
      run(['E5', 'A5', 'C6', 'E6'], 0.07);
    },
    win() {
      run(['C5', 'E5', 'G5', 'C6', 'E6', 'G6', 'C7'], 0.11, '8n', 0.6);
    },
    lose() {
      run(['G4', 'E4', 'C4', 'G3'], 0.16, '8n', 0.55);
    },
    setVolume(gain01: number) {
      out.volume.rampTo(gain01 <= 0.001 ? -60 : BASE_DB + Tone.gainToDb(gain01), 0.05);
    },
    dispose() {
      bell.dispose();
      blip.dispose();
      buzz.dispose();
      reverb.dispose();
      out.dispose();
    },
  };
}
