type ToneModule = typeof import('tone');

export interface Music {
  start(): void;
  stop(): void;
  /** Set output level from a 0..1 linear gain (1 = the track's designed level). */
  setVolume(gain01: number): void;
  dispose(): void;
}

// An original dreamy-synthwave loop: warm fat-saw pads over a I–V–vi–IV
// progression (Cmaj7 – G7 – Am7 – Fmaj7), a soft sine bass, a shimmery
// triangle arpeggio, and a whispering hat — all built in code, no audio files.
export function createMusic(Tone: ToneModule): Music {
  const BASE_DB = -9; // level at gain 1.0
  const reverb = new Tone.Reverb({ decay: 7, wet: 0.35 }).toDestination();
  const master = new Tone.Volume(BASE_DB).connect(reverb);

  const pad = new Tone.PolySynth(Tone.Synth, {
    oscillator: { type: 'fatsawtooth', spread: 34, count: 3 },
    envelope: { attack: 0.9, decay: 0.4, sustain: 0.75, release: 2.6 },
    volume: -21,
  }).connect(master);

  const bass = new Tone.Synth({
    oscillator: { type: 'sine' },
    envelope: { attack: 0.04, decay: 0.3, sustain: 0.7, release: 0.5 },
    volume: -13,
  }).connect(master);

  const arp = new Tone.Synth({
    oscillator: { type: 'triangle' },
    envelope: { attack: 0.01, decay: 0.25, sustain: 0.08, release: 0.4 },
    volume: -23,
  }).connect(master);

  const hat = new Tone.NoiseSynth({
    noise: { type: 'white' },
    envelope: { attack: 0.001, decay: 0.05, sustain: 0 },
    volume: -34,
  }).connect(master);

  const chords: string[][] = [
    ['C3', 'E3', 'G3', 'B3'],
    ['G2', 'B2', 'D3', 'F3'],
    ['A2', 'C3', 'E3', 'G3'],
    ['F2', 'A2', 'C3', 'E3'],
  ];
  const bassNotes = ['C2', 'G1', 'A1', 'F1'];
  const arpShape = [0, 2, 3, 2, 1, 2, 3, 1];

  const transport = Tone.getTransport();
  transport.bpm.value = 84;

  let bar = 0;
  const halfBar = Tone.Time('2n').toSeconds();
  const chordLoop = new Tone.Loop((time) => {
    const i = bar % 4;
    pad.triggerAttackRelease(chords[i], '1m', time, 0.5);
    bass.triggerAttackRelease(bassNotes[i], '2n', time, 0.85);
    bass.triggerAttackRelease(bassNotes[i], '2n', time + halfBar, 0.6);
    bar += 1;
  }, '1m');

  let step = 0;
  const arpLoop = new Tone.Loop((time) => {
    const i = Math.floor(step / 8) % 4;
    const chord = chords[i];
    const note = Tone.Frequency(chord[arpShape[step % arpShape.length] % chord.length])
      .transpose(12)
      .toNote();
    arp.triggerAttackRelease(note, '8n', time, 0.5);
    step += 1;
  }, '8n');

  const hatLoop = new Tone.Loop((time) => {
    hat.triggerAttackRelease('16n', time, 0.3);
  }, '4n');

  let running = false;
  return {
    start() {
      if (running) return;
      running = true;
      bar = 0;
      step = 0;
      chordLoop.start(0);
      arpLoop.start(0);
      hatLoop.start('1m');
      transport.start();
    },
    stop() {
      if (!running) return;
      running = false;
      chordLoop.stop();
      arpLoop.stop();
      hatLoop.stop();
      transport.stop();
    },
    setVolume(gain01: number) {
      master.volume.rampTo(gain01 <= 0.001 ? -60 : BASE_DB + Tone.gainToDb(gain01), 0.05);
    },
    dispose() {
      chordLoop.dispose();
      arpLoop.dispose();
      hatLoop.dispose();
      pad.dispose();
      bass.dispose();
      arp.dispose();
      hat.dispose();
      master.dispose();
      reverb.dispose();
    },
  };
}
