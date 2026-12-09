/**
 * Replay playback: advances one event at a time, waiting for the event's
 * active-time gap divided by the speed. Long gaps are shortened (and the UI
 * says so) so playback never stalls on a long think.
 */
'use client';

import { useEffect, useState } from 'react';
import type { ReplayFrame } from '@/domain/sessions/replay';

export const SPEEDS = [1, 4, 16] as const;
export type Speed = (typeof SPEEDS)[number];
export const MAX_STEP_MS = 1500;
const MIN_STEP_MS = 60;

export function usePlayback(frames: readonly ReplayFrame[], index: number, setIndex: (i: number) => void) {
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<Speed>(4);

  useEffect(() => {
    if (!playing || index >= frames.length - 1) return;
    const gap = frames[index + 1].event.elapsedActiveMs - frames[index].event.elapsedActiveMs;
    const timer = setTimeout(
      () => {
        setIndex(index + 1);
        if (index + 1 >= frames.length - 1) setPlaying(false);
      },
      Math.min(MAX_STEP_MS, Math.max(MIN_STEP_MS, gap / speed)),
    );
    return () => clearTimeout(timer);
  }, [playing, index, speed, frames, setIndex]);

  const toggle = () => {
    if (!playing && index >= frames.length - 1) setIndex(0);
    setPlaying((p) => !p);
  };
  return { playing, setPlaying, toggle, speed, setSpeed };
}
