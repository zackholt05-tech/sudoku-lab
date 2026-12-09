/**
 * A framed figure card (adapted from the 21st.dev glowing card): a rim lit
 * from the top-left corner, a faint ray of light across the face, thin inset
 * guide lines, and a small square that travels round them. The original's
 * glow is reduced to a soft wash so it fits the no-glow rule; reduced motion
 * keeps the square still. Styles live under `.glow-card` in globals.css.
 */
import type { CSSProperties, ReactNode } from 'react';
import { cx } from '@/components/ui/primitives';

export function GlowingCard({ children, className, delay = 0 }: { children: ReactNode; className?: string; /** Seconds to offset the travelling square, so neighbours move out of step. */ delay?: number }) {
  return (
    <div className={cx('glow-card', className)} style={{ '--gc-delay': `${-delay}s` } as CSSProperties}>
      <div className="glow-card-face">
        <span aria-hidden className="glow-card-ray" />
        <span aria-hidden className="glow-card-line glow-card-top" />
        <span aria-hidden className="glow-card-line glow-card-left" />
        <span aria-hidden className="glow-card-line glow-card-bottom" />
        <span aria-hidden className="glow-card-line glow-card-right" />
        <span aria-hidden className="glow-card-dot" />
        <div className="relative z-10">{children}</div>
      </div>
    </div>
  );
}
