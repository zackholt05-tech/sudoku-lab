/**
 * Original Sudoku Lab music, synthesized in code with Tone.js (no audio
 * files). Each track is a small generative arrangement over a fixed
 * progression; melodic choices come from a seeded PRNG so a track sounds the
 * same each time it starts.
 */

import { mulberry32 } from '@/domain/sudoku/rng';
import type { TrackInfo } from './tracks';

type ToneModule = typeof import('tone');

export interface Music {
  start(): void;
  stop(): void;
  /** Output level from a 0..1 linear gain (1 = the track's designed level). */
  setVolume(gain01: number): void;
  dispose(): void;
}

interface Disposable {
  dispose(): unknown;
}

function makeMusic(
  Tone: ToneModule,
  baseDb: number,
  bpm: number,
  build: (out: InstanceType<ToneModule['Volume']>, track: (d: Disposable) => void) => { loops: InstanceType<ToneModule['Loop']>[] },
): Music {
  const owned: Disposable[] = [];
  const keep = (d: Disposable) => owned.push(d);
  const master = new Tone.Volume(-60).toDestination();
  keep(master);
  const { loops } = build(master, keep);
  const transport = Tone.getTransport();
  let running = false;
  let gain = 1;
  const level = () => (gain <= 0.001 ? -60 : baseDb + Tone.gainToDb(gain));
  return {
    start() {
      if (running) return;
      running = true;
      transport.bpm.value = bpm;
      for (const l of loops) l.start(0);
      transport.start('+0.05');
      master.volume.rampTo(level(), 1.2);
    },
    stop() {
      if (!running) return;
      running = false;
      for (const l of loops) l.stop();
      transport.stop();
      master.volume.rampTo(-60, 0.2);
    },
    setVolume(g: number) {
      gain = Math.max(0, Math.min(1, g));
      if (running) master.volume.rampTo(level(), 0.08);
    },
    dispose() {
      for (const l of loops) l.dispose();
      for (const d of owned.reverse()) d.dispose();
    },
  };
}

/** Graphite: Rhodes-like FM chords (Dm9 – B♭maj7 – Fmaj7 – C6/9), sine bass, sparse motif. */
function graphite(Tone: ToneModule): Music {
  return makeMusic(Tone, -10, 68, (out, keep) => {
    const rng = mulberry32(0x6a7a);
    const verb = new Tone.Reverb({ decay: 5.5, wet: 0.3 }).connect(out);
    const keys = new Tone.PolySynth(Tone.FMSynth, {
      harmonicity: 3.01,
      modulationIndex: 6,
      envelope: { attack: 0.02, decay: 1.6, sustain: 0.25, release: 2.2 },
      modulationEnvelope: { attack: 0.01, decay: 0.6, sustain: 0.1, release: 1 },
      volume: -20,
    }).connect(verb);
    const bass = new Tone.MonoSynth({
      oscillator: { type: 'sine' },
      filter: { Q: 0.5, type: 'lowpass' },
      envelope: { attack: 0.05, decay: 0.4, sustain: 0.8, release: 0.8 },
      volume: -14,
    }).connect(out);
    const motif = new Tone.Synth({ oscillator: { type: 'triangle' }, envelope: { attack: 0.01, decay: 0.5, sustain: 0, release: 0.8 }, volume: -24 }).connect(verb);
    keep(verb);
    keep(keys);
    keep(bass);
    keep(motif);
    const chords = [
      ['D3', 'F3', 'A3', 'C4', 'E4'],
      ['Bb2', 'D3', 'F3', 'A3'],
      ['F2', 'A2', 'C3', 'E3', 'G3'],
      ['C3', 'E3', 'A3', 'D4'],
    ];
    const roots = ['D2', 'Bb1', 'F1', 'C2'];
    const scale = ['D4', 'E4', 'F4', 'A4', 'C5', 'D5'];
    let bar = 0;
    const chordLoop = new Tone.Loop((t) => {
      const i = bar % 4;
      // Gently strummed voicing with humanized velocity.
      chords[i].forEach((n, k) => keys.triggerAttackRelease(n, '1m', t + k * 0.025, 0.42 + rng() * 0.12));
      bass.triggerAttackRelease(roots[i], '2n.', t, 0.7);
      bar++;
    }, '1m');
    const motifLoop = new Tone.Loop((t) => {
      if (rng() < 0.38) motif.triggerAttackRelease(scale[Math.floor(rng() * scale.length)], '8n', t, 0.35 + rng() * 0.2);
    }, '4n');
    return { loops: [chordLoop, motifLoop] };
  });
}

/** Copper: muted plucks in sixteenths over a low pulse (Am(add9) – Fmaj7♯11 – Cmaj7 – G6). */
function copper(Tone: ToneModule): Music {
  return makeMusic(Tone, -11, 88, (out, keep) => {
    const rng = mulberry32(0xc0ffe);
    const delay = new Tone.FeedbackDelay({ delayTime: '8n.', feedback: 0.22, wet: 0.18 }).connect(out);
    const pluck = new Tone.PluckSynth({ attackNoise: 0.6, dampening: 2600, resonance: 0.86, volume: -14 }).connect(delay);
    const pad = new Tone.PolySynth(Tone.AMSynth, { envelope: { attack: 1.2, decay: 0.3, sustain: 0.7, release: 2.5 }, volume: -27 }).connect(out);
    const kick = new Tone.MembraneSynth({ pitchDecay: 0.04, octaves: 3, envelope: { attack: 0.001, decay: 0.3, sustain: 0 }, volume: -20 }).connect(out);
    const brush = new Tone.NoiseSynth({ noise: { type: 'pink' }, envelope: { attack: 0.002, decay: 0.07, sustain: 0 }, volume: -36 }).connect(out);
    keep(delay);
    keep(pluck);
    keep(pad);
    keep(kick);
    keep(brush);
    const chords = [
      ['A3', 'B3', 'C4', 'E4'],
      ['F3', 'A3', 'B3', 'E4'],
      ['C3', 'E3', 'G3', 'B3'],
      ['G3', 'B3', 'D4', 'E4'],
    ];
    let step = 0;
    const pulse = new Tone.Loop((t) => {
      const i = Math.floor(step / 16) % 4;
      const c = chords[i];
      if (step % 16 === 0) pad.triggerAttackRelease(c, '1m', t, 0.4);
      if (step % 4 === 0) kick.triggerAttackRelease('A1', '8n', t, step % 8 === 0 ? 0.7 : 0.45);
      if (step % 4 === 2) brush.triggerAttackRelease('32n', t, 0.4);
      if (rng() < 0.62) pluck.triggerAttackRelease(c[(step * 3 + Math.floor(rng() * 2)) % c.length], '16n', t);
      step++;
    }, '16n');
    return { loops: [pulse] };
  });
}

/** Lattice: two mallet ostinatos of 12 and 13 steps that drift in and out of phase. */
function lattice(Tone: ToneModule): Music {
  return makeMusic(Tone, -12, 96, (out, keep) => {
    const verb = new Tone.Reverb({ decay: 3.2, wet: 0.25 }).connect(out);
    const malletA = new Tone.Synth({ oscillator: { type: 'sine' }, envelope: { attack: 0.002, decay: 0.35, sustain: 0, release: 0.3 }, volume: -16 }).connect(verb);
    const malletB = new Tone.Synth({ oscillator: { type: 'triangle' }, envelope: { attack: 0.002, decay: 0.3, sustain: 0, release: 0.3 }, volume: -20 }).connect(verb);
    const drone = new Tone.Synth({ oscillator: { type: 'sine' }, envelope: { attack: 2, decay: 0, sustain: 1, release: 3 }, volume: -26 }).connect(out);
    keep(verb);
    keep(malletA);
    keep(malletB);
    keep(drone);
    const a = ['E4', 'G4', 'B4', 'E5', 'D5', 'B4', 'G4', 'A4', 'B4', 'D5', 'B4', 'G4'];
    const b = ['B3', 'D4', 'E4', 'G4', 'E4', 'D4', 'A3', 'B3', 'D4', 'G4', 'D4', 'B3', 'A3'];
    let i = 0;
    let j = 0;
    let bars = 0;
    const loopA = new Tone.Loop((t) => malletA.triggerAttackRelease(a[i++ % a.length], '16n', t, 0.55), '8n');
    const loopB = new Tone.Loop((t) => malletB.triggerAttackRelease(b[j++ % b.length], '16n', t, 0.45), '8n');
    const droneLoop = new Tone.Loop((t) => {
      drone.triggerAttackRelease(bars++ % 2 ? 'C3' : 'E2', '2m', t, 0.5);
    }, '2m');
    return { loops: [loopA, loopB, droneLoop] };
  });
}

export const MUSIC_FACTORIES: Record<TrackInfo['id'], (Tone: ToneModule) => Music> = { graphite, copper, lattice };
