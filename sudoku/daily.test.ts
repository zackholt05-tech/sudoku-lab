import { describe, it, expect } from 'vitest';
import { dailyConfig, todayKey } from './daily';
import { generate } from './generator';
import { gridToString } from './grid';

describe('daily', () => {
  it('config is deterministic per date', () => {
    expect(dailyConfig('2026-07-25')).toEqual(dailyConfig('2026-07-25'));
    expect(dailyConfig('2026-07-26').seed).not.toBe(dailyConfig('2026-07-25').seed);
  });

  it('same seed yields the same puzzle', () => {
    const { difficulty, seed } = dailyConfig('2026-07-25');
    const p1 = generate(difficulty, { seed, maxAttempts: 6000 });
    const p2 = generate(difficulty, { seed, maxAttempts: 6000 });
    expect(p1).not.toBeNull();
    expect(p2).not.toBeNull();
    expect(gridToString(p1!.puzzle)).toBe(gridToString(p2!.puzzle));
  });

  it('todayKey formats as YYYY-MM-DD', () => {
    expect(todayKey(new Date('2026-07-05T12:00:00'))).toBe('2026-07-05');
  });
});
