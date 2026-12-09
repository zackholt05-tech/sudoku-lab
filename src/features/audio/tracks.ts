/**
 * Music track catalogue (metadata only; synthesis lives in music.ts and is
 * loaded lazily with Tone.js the first time sound is switched on).
 */
export interface TrackInfo {
  id: 'graphite' | 'copper' | 'lattice';
  name: string;
  description: string;
}

export const TRACKS: readonly TrackInfo[] = [
  { id: 'graphite', name: 'Graphite', description: 'Slow electric-piano chords with a soft sine bass. 68 BPM.' },
  { id: 'copper', name: 'Copper', description: 'Warm muted plucks over a steady low pulse. 88 BPM.' },
  { id: 'lattice', name: 'Lattice', description: 'Two interlocking mallet patterns that drift in and out of phase. 96 BPM.' },
];

export const trackById = (id: string): TrackInfo => TRACKS.find((t) => t.id === id) ?? TRACKS[0];
