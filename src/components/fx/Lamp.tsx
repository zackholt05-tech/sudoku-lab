/**
 * A lamp above its content (adapted from the Aceternity lamp on 21st.dev, in
 * platinum instead of cyan): a thin lit bar widens, a soft cone of light
 * opens beneath it, and then the content materializes downward out of the
 * light. The lamp stays behind the content as a background. Styles live under
 * `.lamp` in globals.css; with reduced motion everything is shown at once.
 */
import type { ReactNode } from 'react';
import { cx } from '@/components/ui/primitives';

export function Lamp({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cx('lamp-stage', className)}>
      <div aria-hidden className="lamp">
        <span className="lamp-cone" />
        <span className="lamp-bar" />
      </div>
      <div className="lamp-emerge">{children}</div>
    </div>
  );
}
