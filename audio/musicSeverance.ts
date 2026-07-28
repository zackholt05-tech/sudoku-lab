import type { Music } from './music';

type ToneModule = typeof import('tone');

// The Severance soundtrack: eerie, retro-corporate, melancholic — in the spirit
// of the Macrodata Refinement floor. A slow (~64 bpm) minor vamp with a jazzy,
// unsettling lift: a mellow Rhodes electric-piano bed (FM), a sparse plaintive
// vibraphone motif, a soft sub root, tape-warble via chorus, and a big room.
// Calm but ominous — "the work is mysterious and important."
export function createMusicSeverance(Tone: ToneModule): Music {
  const BASE_DB = -11; // level at gain 1.0
  const master = new Tone.Volume(BASE_DB).toDestination();
  const reverb = new Tone.Reverb({ decay: 7, wet: 0.4 }).connect(master);
  // Tape-warble/width (native LFO + delay — not an AudioWorklet).
  const chorus = new Tone.Chorus({
    frequency: 0.5,
    delayTime: 4.5,
    depth: 0.55,
    feedback: 0.05,
    wet: 0.32,
  })
    .connect(reverb)
    .start();

  // Rhodes-ish electric piano (FM) — the harmonic bed.
  const rhodes = new Tone.PolySynth(Tone.FMSynth, {
    harmonicity: 3,
    modulationIndex: 8,
    oscillator: { type: 'sine' },
    envelope: { attack: 0.02, decay: 1.2, sustain: 0.25, release: 2.4 },
    modulation: { type: 'sine' },
    modulationEnvelope: { attack: 0.01, decay: 0.4, sustain: 0.1, release: 1.2 },
    volume: -16,
  }).connect(chorus);

  // Vibraphone-ish bell — the plaintive melody (monophonic, strictly ordered).
  const bell = new Tone.FMSynth({
    harmonicity: 3.5,
    modulationIndex: 6,
    oscillator: { type: 'sine' },
    envelope: { attack: 0.005, decay: 1.6, sustain: 0, release: 1.4 },
    modulation: { type: 'sine' },
    modulationEnvelope: { attack: 0.005, decay: 0.3, sustain: 0, release: 0.6 },
    volume: -19,
  }).connect(reverb);

  // Soft sub root.
  const sub = new Tone.Synth({
    oscillator: { type: 'sine' },
    envelope: { attack: 0.4, decay: 0.6, sustain: 0.7, release: 2.2 },
    volume: -20,
  }).connect(master);

  // A wistful, slightly-jazzy minor loop (Am9 · Fmaj7 · Cmaj7 · E7) — the E7
  // dominant tension pulls uneasily back to Am.
  const chords: string[][] = [
    ['A2', 'C3', 'E3', 'B3'], // Am9
    ['F2', 'A2', 'C3', 'E3'], // Fmaj7
    ['C3', 'E3', 'G3', 'B3'], // Cmaj7
    ['E2', 'B2', 'D3', 'G#3'], // E7 (dominant)
  ];
  const bassNotes = ['A1', 'F1', 'C2', 'E1'];
  // 8th-note grid, 8 steps/bar × 4 bars — mostly rests (sparse + haunting).
  const melody: (string | null)[] = [
    'E4', null, null, 'C4', null, 'A3', null, null, // Am9
    null, 'F4', null, null, 'E4', null, null, 'C4', // Fmaj7
    'G4', null, null, 'E4', null, null, 'B3', null, // Cmaj7
    null, 'G#4', null, null, 'E4', null, 'D4', null, // E7
  ];

  const transport = Tone.getTransport();
  transport.bpm.value = 64;

  let bar = 0;
  const chordLoop = new Tone.Loop((time) => {
    const i = bar % 4;
    rhodes.triggerAttackRelease(chords[i], '1m', time, 0.5);
    sub.triggerAttackRelease(bassNotes[i], '1m', time, 0.6);
    bar += 1;
  }, '1m');

  let s = 0;
  const melLoop = new Tone.Loop((time) => {
    const n = melody[s % melody.length];
    if (n) bell.triggerAttackRelease(n, '4n', time, 0.42);
    s += 1;
  }, '8n');

  let running = false;
  return {
    start() {
      if (running) return;
      running = true;
      bar = 0;
      s = 0;
      chordLoop.start(0);
      melLoop.start('2m'); // let the pad settle, then the melody enters
      transport.start();
    },
    stop() {
      if (!running) return;
      running = false;
      chordLoop.stop();
      melLoop.stop();
      transport.stop();
    },
    setVolume(gain01: number) {
      master.volume.rampTo(gain01 <= 0.001 ? -60 : BASE_DB + Tone.gainToDb(gain01), 0.05);
    },
    dispose() {
      chordLoop.dispose();
      melLoop.dispose();
      rhodes.dispose();
      bell.dispose();
      sub.dispose();
      chorus.dispose();
      reverb.dispose();
      master.dispose();
    },
  };
}
