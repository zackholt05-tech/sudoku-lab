import type { Music } from './music';

type ToneModule = typeof import('tone');

// The Karg soundtrack: cooler and more analytical than the deep-space loop — a
// pulsing sub, a quantized 16th "streaming data" arpeggio through a delay, a
// filtered gated pad, and an off-beat data-tick — over a driving A-minor vamp
// (Am – F – C – G). Built entirely in code. Evokes a clean data-processing feel.
export function createMusicKarg(Tone: ToneModule): Music {
  const BASE_DB = -9; // level at gain 1.0
  const reverb = new Tone.Reverb({ decay: 2.4, wet: 0.15 }).toDestination();
  const master = new Tone.Volume(BASE_DB).connect(reverb);

  const padFilter = new Tone.Filter({ type: 'lowpass', frequency: 1500, Q: 0.5 }).connect(master);
  const pad = new Tone.PolySynth(Tone.Synth, {
    oscillator: { type: 'sawtooth' },
    envelope: { attack: 0.03, decay: 0.4, sustain: 0.5, release: 0.8 },
    volume: -25,
  }).connect(padFilter);

  const bass = new Tone.Synth({
    oscillator: { type: 'triangle' },
    envelope: { attack: 0.006, decay: 0.16, sustain: 0.15, release: 0.18 },
    volume: -13,
  }).connect(master);

  const delay = new Tone.FeedbackDelay({ delayTime: '8n', feedback: 0.26, wet: 0.2 }).connect(master);
  const arp = new Tone.Synth({
    oscillator: { type: 'square' },
    envelope: { attack: 0.002, decay: 0.1, sustain: 0, release: 0.06 },
    volume: -24,
  }).connect(delay);

  const tick = new Tone.NoiseSynth({
    noise: { type: 'white' },
    envelope: { attack: 0.001, decay: 0.03, sustain: 0 },
    volume: -32,
  }).connect(master);

  const chords: string[][] = [
    ['A2', 'C3', 'E3', 'A3'], // Am
    ['F2', 'A2', 'C3', 'F3'], // F
    ['C3', 'E3', 'G3', 'C4'], // C
    ['G2', 'B2', 'D3', 'G3'], // G
  ];
  const bassNotes = ['A1', 'F1', 'C2', 'G1'];
  const arpPattern = [0, 2, 4, 2, 1, 3, 4, 3]; // indices into a 5-note pool
  const bassVel = [1, 0, 0.6, 0, 0.85, 0, 0.6, 0]; // per-eighth pulse

  const transport = Tone.getTransport();
  transport.bpm.value = 104;

  let bar = 0;
  const chordLoop = new Tone.Loop((time) => {
    pad.triggerAttackRelease(chords[bar % 4], '1m', time, 0.4);
    bar += 1;
  }, '1m');

  let e = 0;
  const bassLoop = new Tone.Loop((time) => {
    const v = bassVel[e % 8];
    if (v > 0) bass.triggerAttackRelease(bassNotes[Math.floor(e / 8) % 4], '8n', time, v * 0.9);
    e += 1;
  }, '8n');

  let s = 0;
  const arpLoop = new Tone.Loop((time) => {
    const chord = chords[Math.floor(s / 16) % 4];
    const pool = [
      chord[0],
      chord[1],
      chord[2],
      chord[3],
      Tone.Frequency(chord[0]).transpose(12).toNote(),
    ];
    const note = Tone.Frequency(pool[arpPattern[s % arpPattern.length]]).transpose(12).toNote();
    arp.triggerAttackRelease(note, '16n', time, 0.5);
    s += 1;
  }, '16n');

  let h = 0;
  const tickLoop = new Tone.Loop((time) => {
    if (h % 2 === 1) tick.triggerAttackRelease('32n', time, 0.4); // off-beat data tick
    h += 1;
  }, '8n');

  let running = false;
  return {
    start() {
      if (running) return;
      running = true;
      bar = 0;
      e = 0;
      s = 0;
      h = 0;
      chordLoop.start(0);
      bassLoop.start(0);
      arpLoop.start(0);
      tickLoop.start('2m'); // ticks build in after two bars
      transport.start();
    },
    stop() {
      if (!running) return;
      running = false;
      chordLoop.stop();
      bassLoop.stop();
      arpLoop.stop();
      tickLoop.stop();
      transport.stop();
    },
    setVolume(gain01: number) {
      master.volume.rampTo(gain01 <= 0.001 ? -60 : BASE_DB + Tone.gainToDb(gain01), 0.05);
    },
    dispose() {
      chordLoop.dispose();
      bassLoop.dispose();
      arpLoop.dispose();
      tickLoop.dispose();
      pad.dispose();
      bass.dispose();
      arp.dispose();
      tick.dispose();
      padFilter.dispose();
      delay.dispose();
      master.dispose();
      reverb.dispose();
    },
  };
}
