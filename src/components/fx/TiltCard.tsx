/**
 * A card that tilts slightly toward the pointer, with a soft spotlight under
 * it (adapted from the 21st.dev tilt card). Square and restrained: a few
 * degrees at most. The transform is written straight to the element, so
 * moving the pointer does not re-render. Touch screens and reduced motion get
 * a still card.
 */
'use client';

import { type CSSProperties, type ReactNode, useRef } from 'react';
import { cx } from '@/components/ui/primitives';
import { hasFinePointer, prefersReducedMotion } from './env';

interface TiltCardProps {
  /** Largest tilt in degrees. */
  tiltLimit?: number;
  scale?: number;
  perspective?: number;
  /** Lean toward the pointer ("gravitate") or away from it ("evade"). */
  effect?: 'gravitate' | 'evade';
  spotlight?: boolean;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
}

export function TiltCard({ tiltLimit = 5, scale = 1.015, perspective = 1200, effect = 'gravitate', spotlight = true, className, style, children }: TiltCardProps) {
  const card = useRef<HTMLDivElement>(null);
  const spot = useRef<HTMLDivElement>(null);
  const dir = effect === 'evade' ? -1 : 1;
  const still = () => !hasFinePointer() || prefersReducedMotion();

  const move = (e: React.PointerEvent) => {
    const el = card.current;
    if (!el || e.pointerType !== 'mouse' || still()) return;
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width;
    const py = (e.clientY - r.top) / r.height;
    const rx = (0.5 - py) * tiltLimit * 2 * dir;
    const ry = (px - 0.5) * tiltLimit * 2 * dir;
    el.style.transform = `perspective(${perspective}px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) scale3d(${scale}, ${scale}, 1)`;
    if (spot.current) {
      spot.current.style.opacity = '1';
      spot.current.style.background = `radial-gradient(circle at ${(px * 100).toFixed(1)}% ${(py * 100).toFixed(1)}%, var(--spotlight) 0%, transparent 45%)`;
    }
  };

  const leave = () => {
    if (card.current) card.current.style.transform = '';
    if (spot.current) spot.current.style.opacity = '0';
  };

  return (
    <div
      ref={card}
      onPointerMove={move}
      onPointerLeave={leave}
      className={cx('relative transition-transform duration-200 ease-out will-change-transform', className)}
      style={{ transformStyle: 'preserve-3d', ...style }}
    >
      {children}
      {spotlight ? <div ref={spot} aria-hidden className="pointer-events-none absolute inset-0 z-10 opacity-0 transition-opacity duration-300" /> : null}
    </div>
  );
}
