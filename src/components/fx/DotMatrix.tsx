/**
 * A dot-matrix display of square pixels (adapted from the unlumen matrix on
 * 21st.dev). Show a fixed `pattern`, loop `frames` at `fps`, or pass `levels`
 * (0–1 per column) to draw a level meter whose columns fill from the bottom.
 * Brightness is a value from 0 to 1 per pixel; lit pixels use the accent.
 */
'use client';

import { type HTMLAttributes, useEffect, useMemo, useState } from 'react';
import { cx } from '@/components/ui/primitives';
import { useReducedMotion } from './env';

export type Frame = number[][];

export const emptyFrame = (rows: number, cols: number): Frame => Array.from({ length: rows }, () => new Array<number>(cols).fill(0));

/** A level meter: each column lit from the bottom to its level; upper rows a little brighter. */
export function levelFrame(rows: number, levels: readonly number[]): Frame {
  const frame = emptyFrame(rows, levels.length);
  levels.forEach((raw, col) => {
    const level = Math.max(0, Math.min(1, raw));
    // Round up so any remaining level keeps at least one pixel lit.
    const height = level > 0 ? Math.max(1, Math.round(level * rows)) : 0;
    for (let row = 0; row < rows; row++) {
      if (rows - 1 - row < height) frame[row][col] = row < rows * 0.3 ? 1 : row < rows * 0.6 ? 0.8 : 0.62;
    }
  });
  return frame;
}

interface DotMatrixProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  rows: number;
  cols: number;
  pattern?: Frame;
  frames?: Frame[];
  fps?: number;
  levels?: readonly number[];
  /** Pixel side in CSS pixels. */
  size?: number;
  gap?: number;
  /** Accessible description; the display is an image. */
  label: string;
}

export function DotMatrix({ rows, cols, pattern, frames, fps = 12, levels, size = 6, gap = 2, label, className, style, ...rest }: DotMatrixProps) {
  const reduced = useReducedMotion();
  const [index, setIndex] = useState(0);
  const animating = !pattern && !levels && !!frames && frames.length > 1 && !reduced;

  useEffect(() => {
    if (!animating || !frames) return;
    const id = window.setInterval(() => setIndex((i) => (i + 1) % frames.length), 1000 / fps);
    return () => window.clearInterval(id);
  }, [animating, frames, fps]);

  const frame = useMemo(() => {
    if (levels) return levelFrame(rows, levels.slice(0, cols));
    if (pattern) return pattern;
    return frames?.[animating ? index : 0] ?? emptyFrame(rows, cols);
  }, [levels, pattern, frames, index, animating, rows, cols]);

  const w = cols * (size + gap) - gap;
  const h = rows * (size + gap) - gap;
  return (
    <div {...rest} role="img" aria-label={label} className={cx('inline-block', className)} style={style}>
      <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="block" aria-hidden>
        {Array.from({ length: rows }, (_, r) =>
          Array.from({ length: cols }, (_, c) => {
            const v = Math.max(0, Math.min(1, frame[r]?.[c] ?? 0));
            const on = v > 0.05;
            return (
              <rect
                key={`${r}-${c}`}
                x={c * (size + gap)}
                y={r * (size + gap)}
                width={size}
                height={size}
                fill={on ? 'var(--accent)' : 'var(--line)'}
                opacity={on ? v : 1}
                className="transition-[fill,opacity] duration-300 ease-out"
              />
            );
          }),
        )}
      </svg>
    </div>
  );
}
