import { describe, it, expect } from 'vitest';
import { gridFromString, gridToString, isValidGrid, isComplete } from './grid';
import { solve, countSolutions, hasUniqueSolution, solvedCopy } from './solver';

const PUZZLE =
  '53..7....6..195....98....6.8...6...34..8.3..17...2...6.6....28....419..5....8..79';
const SOLUTION =
  '534678912672195348198342567859761423426853791713924856961537284287419635345286179';

describe('solver', () => {
  it('solves a known puzzle to its unique solution', () => {
    const g = gridFromString(PUZZLE);
    expect(solve(g)).toBe(true);
    expect(gridToString(g)).toBe(SOLUTION);
    expect(isComplete(g)).toBe(true);
    expect(isValidGrid(g)).toBe(true);
  });

  it('counts exactly one solution for a proper puzzle', () => {
    expect(countSolutions(gridFromString(PUZZLE))).toBe(1);
    expect(hasUniqueSolution(gridFromString(PUZZLE))).toBe(true);
  });

  it('finds multiple solutions for an under-constrained grid (capped at 2)', () => {
    expect(countSolutions(gridFromString('.'.repeat(81)), 2)).toBe(2);
    expect(hasUniqueSolution(gridFromString('.'.repeat(81)))).toBe(false);
  });

  it('solvedCopy returns the solution without mutating the input', () => {
    const g = gridFromString(PUZZLE);
    const before = gridToString(g);
    const sol = solvedCopy(g);
    expect(gridToString(g)).toBe(before);
    expect(sol && gridToString(sol)).toBe(SOLUTION);
  });
});
