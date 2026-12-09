/**
 * A 7×7 square-dot loader that steps through frames of lit dots (adapted
 * from the 21st.dev dot-loader). Each frame lists the indices (0–48, row by
 * row) that are on. Dots are toggled directly on the DOM, so playing does not
 * re-render React. With reduced motion it holds the first frame.
 */
'use client';

import { type ComponentProps, useEffect, useRef } from 'react';
import { cx } from '@/components/ui/primitives';
import { useReducedMotion } from './env';

/** A glider-like path that loops round the grid. */
export const DOT_GLIDER: number[][] = [
  [14, 7, 0, 8, 6, 13, 20],
  [14, 7, 13, 20, 16, 27, 21],
  [14, 20, 27, 21, 34, 24, 28],
  [27, 21, 34, 28, 41, 32, 35],
  [34, 28, 41, 35, 48, 40, 42],
  [34, 28, 41, 35, 48, 42, 46],
  [34, 28, 41, 35, 48, 42, 38],
  [34, 28, 41, 35, 48, 30, 21],
  [34, 28, 41, 48, 21, 22, 14],
  [34, 28, 41, 21, 14, 16, 27],
  [34, 28, 21, 14, 10, 20, 27],
  [28, 21, 14, 4, 13, 20, 27],
  [28, 21, 14, 12, 6, 13, 20],
  [28, 21, 14, 6, 13, 20, 11],
  [28, 21, 14, 6, 13, 20, 10],
  [14, 6, 13, 20, 9, 7, 21],
];

type DotLoaderProps = {
  frames?: number[][];
  /** Milliseconds per frame. */
  duration?: number;
  playing?: boolean;
  dotClassName?: string;
} & Omit<ComponentProps<'div'>, 'children'>;

export function DotLoader({ frames = DOT_GLIDER, duration = 100, playing = true, className, dotClassName, ...rest }: DotLoaderProps) {
  const grid = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();

  useEffect(() => {
    const el = grid.current;
    if (!el) return;
    const dots = Array.from(el.children) as HTMLElement[];
    const show = (f: number) => {
      const on = new Set(frames[f] ?? []);
      dots.forEach((d, i) => d.classList.toggle('is-on', on.has(i)));
    };
    show(0);
    if (!playing || reduced || frames.length < 2) return;
    let f = 0;
    const id = window.setInterval(() => {
      f = (f + 1) % frames.length;
      show(f);
    }, duration);
    return () => window.clearInterval(id);
  }, [frames, duration, playing, reduced]);

  return (
    <div {...rest} ref={grid} aria-hidden className={cx('dot-loader grid w-fit grid-cols-7 gap-px', className)}>
      {Array.from({ length: 49 }, (_, i) => (
        <span key={i} className={cx('block size-[3px]', dotClassName)} />
      ))}
    </div>
  );
}
