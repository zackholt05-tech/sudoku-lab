import { describe, expect, it } from 'vitest';
import { decodeBoard, encodeBoard } from '../sudoku/core';
import { mulberry32 } from '../sudoku/rng';
import { randomCompleteGrid } from '../sudoku/solve';
import { type CorpusConfig, canonicalGridKey, generateCorpus, groupOf, splitLines, verifyCorpusRecord } from './corpus';

const CONFIG: CorpusConfig = {
  id: 'test',
  seed: 7,
  main: { attempts: 120, floorMin: 17, floorMax: 36 },
  seedShift: { seed: 99, count: 6, maxAttempts: 40 },
  split: { train: 0.8, val: 0.1, test: 0.1 },
  oodSearchCap: 10,
  clueBands: [
    [17, 25],
    [26, 30],
    [31, 81],
  ],
};

function transform(grid: number[], f: (r: number, c: number) => [number, number], relabel: number[]): number[] {
  const out = new Array<number>(81);
  for (let r = 0; r < 9; r++)
    for (let c = 0; c < 9; c++) {
      const [sr, sc] = f(r, c);
      out[r * 9 + c] = relabel[grid[sr * 9 + sc]];
    }
  return out;
}

describe('canonicalGridKey', () => {
  const grid = randomCompleteGrid(mulberry32(3));
  const relabel = [0, 4, 7, 1, 9, 2, 8, 3, 6, 5];
  it('is invariant under transposition, band/stack permutation and relabeling', () => {
    const key = canonicalGridKey(grid);
    const transposed = transform(grid, (r, c) => [c, r], relabel);
    const bandSwap = transform(grid, (r, c) => [((((r / 3) | 0) + 1) % 3) * 3 + (r % 3), c], relabel);
    const stackSwap = transform(grid, (r, c) => [r, ((((c / 3) | 0) + 2) % 3) * 3 + (c % 3)], relabel);
    expect(canonicalGridKey(transposed)).toBe(key);
    expect(canonicalGridKey(bandSwap)).toBe(key);
    expect(canonicalGridKey(stackSwap)).toBe(key);
  });
  it('separates independent grids', () => {
    expect(canonicalGridKey(randomCompleteGrid(mulberry32(4)))).not.toBe(canonicalGridKey(grid));
  });
});

describe('generateCorpus', () => {
  const a = generateCorpus(CONFIG);
  it('is deterministic', () => {
    const b = generateCorpus(CONFIG);
    expect(b.records.map((r) => JSON.stringify(r))).toEqual(a.records.map((r) => JSON.stringify(r)));
  });
  it('produces verified unique puzzles with matching IDs and groups', () => {
    for (const r of a.records) expect(verifyCorpusRecord(r)).toBeNull();
    expect(groupOf(decodeBoard(a.records[0].solution))).toBe(a.records[0].group);
  });
  it('never lets a group straddle splits, and keeps search puzzles out of training', () => {
    const splitOfGroup = new Map<string, string>();
    for (const r of a.records) {
      expect(splitOfGroup.get(r.group) ?? r.split).toBe(r.split);
      splitOfGroup.set(r.group, r.split);
      if (r.requires_search) expect(r.split).toBe('ood-search');
      if (r.split === 'seed-shift') expect(r.stream).toBe('seed-shift');
    }
    expect(new Set(a.records.map((r) => r.id)).size).toBe(a.records.length);
  });
  it('fills every split and reports counts that match the records', () => {
    const counts = a.stats.bySplit;
    expect(counts.train).toBeGreaterThan(counts.val);
    expect(counts.val + counts.test).toBeGreaterThan(0);
    expect(counts['ood-search']).toBeGreaterThan(0);
    expect(counts['ood-search']).toBeLessThanOrEqual(CONFIG.oodSearchCap);
    expect(counts['seed-shift']).toBe(CONFIG.seedShift.count);
    expect(Object.values(counts).reduce((x, y) => x + y, 0)).toBe(a.records.length);
    expect(splitLines(a.records).split('\n')).toHaveLength(a.records.length);
  });
  it('detects a tampered record', () => {
    const r = { ...a.records[0] };
    const s = decodeBoard(r.solution);
    [s[0], s[1]] = [s[1], s[0]];
    expect(verifyCorpusRecord({ ...r, solution: encodeBoard(s) })).not.toBeNull();
  });
});
