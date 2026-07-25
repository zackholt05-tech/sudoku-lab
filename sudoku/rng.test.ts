import { describe, it, expect } from 'vitest';
import { mulberry32, hashSeed, shuffle } from './rng';

describe('mulberry32', () => {
  it('is deterministic for a given seed', () => {
    const a = mulberry32(12345);
    const b = mulberry32(12345);
    const seqA = Array.from({ length: 6 }, () => a());
    const seqB = Array.from({ length: 6 }, () => b());
    expect(seqA).toEqual(seqB);
    for (const x of seqA) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });

  it('produces different sequences for different seeds', () => {
    expect(mulberry32(1)()).not.toEqual(mulberry32(2)());
  });
});

describe('hashSeed', () => {
  it('is stable and unsigned 32-bit', () => {
    expect(hashSeed('2026-07-25')).toBe(hashSeed('2026-07-25'));
    expect(hashSeed('a')).not.toBe(hashSeed('b'));
    expect(hashSeed('anything')).toBeGreaterThanOrEqual(0);
  });
});

describe('shuffle', () => {
  it('is a deterministic permutation for a given seed', () => {
    const base = [1, 2, 3, 4, 5, 6, 7, 8, 9];
    const s1 = shuffle(base.slice(), mulberry32(7));
    const s2 = shuffle(base.slice(), mulberry32(7));
    expect(s1).toEqual(s2);
    expect([...s1].sort((a, b) => a - b)).toEqual(base);
  });
});
