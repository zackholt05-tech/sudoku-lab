/**
 * Typical solve time on this device, for the landing caption.
 *
 * A single run is a poor figure: browsers coarsen `performance.now()` (Firefox
 * to whole milliseconds without cross-origin isolation), and the first run
 * includes compilation. So this warms up, times several batches of untraced
 * runs that each span many clock ticks, and returns the median batch mean.
 * Batches yield to the page between them so no one task runs long.
 */

export interface TimingOptions {
  /** Timed batches; the median of their means is returned. */
  batches?: number;
  /** Target length of the warm-up and of each batch, in ms. */
  batchMs?: number;
  now?: () => number;
  /** Called between batches; defaults to a macrotask. */
  pause?: () => Promise<void>;
}

const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export async function typicalSolveMs(solveOnce: () => void, opts: TimingOptions = {}): Promise<number> {
  const { batches = 5, batchMs = 20, now = () => performance.now(), pause = nextTask } = opts;
  // Warm-up, which also sizes the batches: as many runs as fit in batchMs.
  let size = 0;
  const w0 = now();
  do {
    solveOnce();
    size++;
  } while (now() - w0 < batchMs);

  const means: number[] = [];
  for (let b = 0; b < batches; b++) {
    await pause();
    const t0 = now();
    for (let k = 0; k < size; k++) solveOnce();
    means.push((now() - t0) / size);
  }
  means.sort((a, b) => a - b);
  return means[Math.floor(means.length / 2)];
}
