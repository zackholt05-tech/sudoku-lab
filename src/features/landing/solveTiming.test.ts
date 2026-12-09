import { describe, expect, it } from 'vitest';
import { typicalSolveMs } from './solveTiming';

const noPause = async () => {};

describe('typicalSolveMs', () => {
  it('recovers a sub-millisecond-precise time from a clock that only ticks in whole milliseconds', async () => {
    let t = 0;
    const now = () => Math.floor(t); // 1 ms resolution, like Firefox
    const ms = await typicalSolveMs(() => (t += 1.6), { now, pause: noPause });
    expect(ms).toBeGreaterThan(1.5);
    expect(ms).toBeLessThan(1.7);
  });

  it('reports the median batch, so one slow batch does not move it', async () => {
    let t = 0;
    let runs = 0;
    const ms = await typicalSolveMs(
      () => {
        runs++;
        t += runs > 40 && runs <= 52 ? 10 : 2; // a burst of slow runs lands in one batch
      },
      { now: () => t, pause: noPause },
    );
    expect(ms).toBeCloseTo(2, 5);
  });

  it('still measures when a single solve is longer than a batch', async () => {
    let t = 0;
    const ms = await typicalSolveMs(() => (t += 50), { now: () => t, pause: noPause });
    expect(ms).toBe(50);
  });
});
