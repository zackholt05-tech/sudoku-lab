import { describe, expect, it } from 'vitest';
import { dailyConfig, dailyPuzzle, dateKey, seededPuzzle } from './daily';
import { generatePuzzle } from './generator';
import { isPlayable } from '../sudoku/puzzle';

describe('daily seed', () => {
  it('formats local date keys', () => {
    expect(dateKey(new Date(2026, 0, 5))).toBe('2026-01-05');
  });

  it('is deterministic per date and differs across dates', () => {
    expect(dailyConfig('2026-12-08')).toEqual(dailyConfig('2026-12-08'));
    expect(dailyConfig('2026-12-08').seed).not.toBe(dailyConfig('2026-12-09').seed);
  });

  it('maps weekdays to a fixed target', () => {
    // 2026-12-06 is a Sunday.
    expect(dailyConfig('2026-12-06').target).toBe('medium');
    expect(dailyConfig('2026-12-12').target).toBe('expert');
  });

  it('produces the same daily puzzle regardless of device speed', () => {
    const a = dailyPuzzle('2026-12-09');
    const b = dailyPuzzle('2026-12-09');
    expect(a.givens).toBe(b.givens);
    expect(isPlayable(a)).toBe(true);
    expect(a.rating?.label).toBe(dailyConfig('2026-12-09').target);

    // A clock that races forward (a very slow device) must not change the result
    // when no time budget is set.
    let t = 0;
    const slow = generatePuzzle({ target: 'medium', seed: 99, now: () => (t += 1e9) });
    const fast = generatePuzzle({ target: 'medium', seed: 99 });
    expect(slow?.record.givens).toBe(fast?.record.givens);
    expect(seededPuzzle('medium', 99).givens).toBe(fast?.record.givens);
  });
});
