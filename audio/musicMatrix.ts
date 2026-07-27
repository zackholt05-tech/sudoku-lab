import type { Music } from './music';

type ToneModule = typeof import('tone');

// The Matrix soundtrack: dark and dystopian. A slow (~74 bpm) A-minor / Phrygian
// vamp — a low-passed saw pad, a sub-bass drone, a sparse, gritty "code" arp
// through a feedback delay, and occasional glitch bursts. Cold, tense, digital.
export function createMusicMatrix(Tone: ToneModule): Music {
  const BASE_DB = -9; // level at gain 1.0
  const reverb = new Tone.Reverb({ decay: 6, wet: 0.28 }).toDestination();
  const master = new Tone.Volume(BASE_DB).connect(reverb);

  const padFilter = new Tone.Filter({ type: 'lowpass', frequency: 900, Q: 0.8 }).connect(master);
  const pad = new Tone.PolySynth(Tone.Synth, {
    oscillator: { type: 'sawtooth' },
    envelope: { attack: 0.6, decay: 0.5, sustain: 0.6, release: 2.2 },
    volume: -26,
  }).connect(padFilter);

  const bass = new Tone.Synth({
    oscillator: { type: 'sine' },
    envelope: { attack: 0.05, decay: 0.4, sustain: 0.8, release: 0.7 },
    volume: -12,
  }).connect(master);

  // WaveShaper distortion (native, not an AudioWorklet) for a gritty digital edge.
  const crush = new Tone.Distortion(0.28).connect(master);
  const delay = new Tone.FeedbackDelay({ delayTime: '8n.', feedback: 0.34, wet: 0.3 }).connect(crush);
  const arp = new Tone.Synth({
    oscillator: { type: 'square' },
    envelope: { attack: 0.002, decay: 0.14, sustain: 0, release: 0.1 },
    volume: -25,
  }).connect(delay);

  const glitch = new Tone.NoiseSynth({
    noise: { type: 'white' },
    envelope: { attack: 0.001, decay: 0.06, sustain: 0 },
    volume: -28,
  }).connect(crush);

  // A-minor with a Phrygian b2 (Bb) color — dark and tense.
  const chords: string[][] = [
    ['A2', 'C3', 'E3'], // Am
    ['A2', 'C3', 'E3'], // Am
    ['Bb2', 'D3', 'F3'], // Bb
    ['A2', 'C3', 'E3'], // Am
  ];
  const bassNotes = ['A1', 'A1', 'Bb1', 'A1'];
  const arpPattern: (number | null)[] = [0, null, 2, null, 1, 2, null, 3, 0, null, null, 2, 1, null, 3, null];

  const transport = Tone.getTransport();
  transport.bpm.value = 74;

  let bar = 0;
  const chordLoop = new Tone.Loop((time) => {
    const i = bar % 4;
    pad.triggerAttackRelease(chords[i], '1m', time, 0.4);
    bass.triggerAttackRelease(bassNotes[i], '1m', time, 0.85);
    bar += 1;
  }, '1m');

  let s = 0;
  const arpLoop = new Tone.Loop((time) => {
    const idx = arpPattern[s % arpPattern.length];
    if (idx !== null) {
      const chord = chords[Math.floor(s / 16) % 4];
      const pool = [chord[0], chord[1], chord[2], Tone.Frequency(chord[0]).transpose(12).toNote()];
      const note = Tone.Frequency(pool[idx % pool.length]).transpose(12).toNote();
      arp.triggerAttackRelease(note, '16n', time, 0.42);
    }
    s += 1;
  }, '16n');

  const glitchLoop = new Tone.Loop((time) => {
    if (Math.random() < 0.16) glitch.triggerAttackRelease('16n', time, 0.5);
  }, '2n');

  let running = false;
  return {
    start() {
      if (running) return;
      running = true;
      bar = 0;
      s = 0;
      chordLoop.start(0);
      arpLoop.start(0); // start at 0 so the arp's chord index stays locked to the pad's
      glitchLoop.start('4m');
      transport.start();
    },
    stop() {
      if (!running) return;
      running = false;
      chordLoop.stop();
      arpLoop.stop();
      glitchLoop.stop();
      transport.stop();
    },
    setVolume(gain01: number) {
      master.volume.rampTo(gain01 <= 0.001 ? -60 : BASE_DB + Tone.gainToDb(gain01), 0.05);
    },
    dispose() {
      chordLoop.dispose();
      arpLoop.dispose();
      glitchLoop.dispose();
      pad.dispose();
      bass.dispose();
      arp.dispose();
      glitch.dispose();
      padFilter.dispose();
      delay.dispose();
      crush.dispose();
      master.dispose();
      reverb.dispose();
    },
  };
}
