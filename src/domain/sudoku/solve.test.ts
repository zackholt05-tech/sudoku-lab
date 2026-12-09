import { describe, expect, it } from 'vitest';
import { decodeBoard, isValidSolution } from './core';
import { mulberry32 } from './rng';
import { countSolutions, randomCompleteGrid, solutionDigitUnion, solveBoard, uniqueness } from './solve';

const P = '530070000600195000098000060800060003400803001700020006060000280000419005000080079';
const SOL = '534678912672195348198342567859761423426853791713924856961537284287419635345286179';

describe('exact reference search', () => {
  it('solves and verifies a classic puzzle', () => {
    const s = solveBoard(decodeBoard(P));
    expect(s?.join('')).toBe(SOL);
    expect(isValidSolution(s!, decodeBoard(P))).toBe(true);
  });

  it('counts with an early cutoff', () => {
    expect(countSolutions(decodeBoard(P)).count).toBe(1);
    const sparse = decodeBoard(P);
    sparse[0] = 0;
    sparse[1] = 0;
    sparse[4] = 0;
    const capped = countSolutions(sparse, { cap: 1 });
    expect(capped.count).toBe(1);
    expect(isValidSolution(capped.firstSolution!, sparse)).toBe(true);
    // Removing those three clues admits a second completion.
    expect(countSolutions(sparse, { cap: 2 }).count).toBe(2);
    expect(countSolutions(new Array(81).fill(0), { cap: 2 }).count).toBe(2);
  });

  it('reports unsolvable, multiple and budget-limited outcomes', () => {
    const bad = decodeBoard(P);
    bad[2] = 5;
    expect(uniqueness(bad)).toBe('unsolvable');
    expect(uniqueness(new Array(81).fill(0))).toBe('multiple');
    expect(uniqueness(new Array(81).fill(0), 3)).toBe('unknown');
  });

  it('builds valid random grids deterministically per seed', () => {
    const a = randomCompleteGrid(mulberry32(9));
    const b = randomCompleteGrid(mulberry32(9));
    expect(a).toEqual(b);
    expect(isValidSolution(a, a)).toBe(true);
    expect(randomCompleteGrid(mulberry32(10))).not.toEqual(a);
  });

  it('collects the digit union over all solutions', () => {
    const u = solutionDigitUnion(decodeBoard(P));
    expect(u.solutions).toBe(1);
    expect(u.complete).toBe(true);
    expect(u.union[2]).toBe(1 << (Number(SOL[2]) - 1));
  });
});
