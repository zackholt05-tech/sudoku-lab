/**
 * Active-time accounting.
 *
 * Duration is the sum of running segments measured with a monotonic clock
 * (`performance.now()` by default). Paused, hidden or closed periods are never
 * counted, and wall-clock changes cannot affect it. After a reload the clock
 * resumes from the persisted accumulated value, so time the page was closed is
 * excluded by construction. Display ticks only read `elapsed()`; accuracy never
 * depends on interval timers.
 */

export type MonotonicNow = () => number;

const defaultNow: MonotonicNow = () => performance.now();

export class ActiveClock {
  private accumulated: number;
  private segmentStart: number | null = null;

  constructor(
    accumulatedMs = 0,
    private readonly now: MonotonicNow = defaultNow,
  ) {
    this.accumulated = Math.max(0, accumulatedMs);
  }

  get running(): boolean {
    return this.segmentStart !== null;
  }

  start(): void {
    if (this.segmentStart === null) this.segmentStart = this.now();
  }

  /** Stop the current segment and fold it into the accumulated total. */
  stop(): void {
    if (this.segmentStart === null) return;
    this.accumulated += Math.max(0, this.now() - this.segmentStart);
    this.segmentStart = null;
  }

  /** Active milliseconds so far (rounded down to whole ms). */
  elapsed(): number {
    const live = this.segmentStart === null ? 0 : Math.max(0, this.now() - this.segmentStart);
    return Math.floor(this.accumulated + live);
  }
}

/** mm:ss or h:mm:ss for display. */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(h ? 2 : 1, '0');
  return h ? `${h}:${mm}:${String(s).padStart(2, '0')}` : `${mm}:${String(s).padStart(2, '0')}`;
}
