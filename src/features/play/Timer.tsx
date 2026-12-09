/**
 * Active-time readout. Geom has no tabular figures, so each digit sits in a
 * fixed-width slot to keep the display stable as it updates. Accuracy comes
 * from the controller's monotonic clock; the interval only repaints.
 */
'use client';

import { useEffect, useReducer } from 'react';
import { formatDuration } from '@/domain/sessions/clock';

export function Timer({ read, running, className }: { read: () => number; running: boolean; className?: string }) {
  const [, repaint] = useReducer((x: number) => x + 1, 0);
  useEffect(() => {
    if (!running) return;
    const id = setInterval(repaint, 250);
    return () => clearInterval(id);
  }, [running]);
  const text = formatDuration(read());
  return (
    <span className={className} role="timer" aria-label={`Active time ${text}`}>
      {[...text].map((ch, i) => (
        <span key={i} aria-hidden className="inline-block text-center" style={{ width: ch === ':' ? '0.32em' : '0.6em' }}>
          {ch}
        </span>
      ))}
    </span>
  );
}
