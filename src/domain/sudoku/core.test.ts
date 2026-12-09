import { describe, expect, it } from 'vitest';
import {
  CELLS,
  PEERS,
  PEER_EDGES,
  REL_BOX,
  REL_COL,
  REL_ROW,
  UNITS,
  cellLabel,
  conflictCells,
  decodeBoard,
  digitBit,
  encodeBoard,
  isValidSolution,
  legalMask,
  maskDigits,
  popcount,
  singleDigit,
} from './core';

const SOLVED = '534678912672195348198342567859761423426853791713924856961537284287419635345286179';

describe('geometry', () => {
  it('has 27 units of 9 distinct cells', () => {
    expect(UNITS).toHaveLength(27);
    for (const u of UNITS) expect(new Set(u.cells).size).toBe(9);
  });

  it('gives every cell exactly 20 unique peers', () => {
    for (let i = 0; i < CELLS; i++) {
      expect(PEERS[i]).toHaveLength(20);
      expect(new Set(PEERS[i]).size).toBe(20);
      expect(PEERS[i]).not.toContain(i);
    }
  });

  it('has 810 unique undirected edges with relation types', () => {
    expect(PEER_EDGES).toHaveLength(810);
    const keys = new Set(PEER_EDGES.map((e) => `${e.a}-${e.b}`));
    expect(keys.size).toBe(810);
    // Row+box and column+box overlaps exist; row+column never coincide.
    expect(PEER_EDGES.some((e) => e.relations === (REL_ROW | REL_BOX))).toBe(true);
    expect(PEER_EDGES.some((e) => e.relations === (REL_COL | REL_BOX))).toBe(true);
    expect(PEER_EDGES.some((e) => (e.relations & (REL_ROW | REL_COL)) === (REL_ROW | REL_COL))).toBe(false);
  });

  it('labels cells one-based', () => {
    expect(cellLabel(0)).toBe('R1C1');
    expect(cellLabel(80)).toBe('R9C9');
    expect(cellLabel(34)).toBe('R4C8');
  });
});

describe('masks', () => {
  it('uses bit 0 for digit 1', () => {
    expect(digitBit(1)).toBe(1);
    expect(digitBit(9)).toBe(256);
    expect(maskDigits(0b100000101)).toEqual([1, 3, 9]);
    expect(popcount(0x1ff)).toBe(9);
    expect(singleDigit(digitBit(7))).toBe(7);
    expect(singleDigit(3)).toBe(0);
  });

  it('computes legal candidates from peers only', () => {
    const b = decodeBoard(SOLVED);
    b[0] = 0;
    expect(maskDigits(legalMask(b, 0))).toEqual([5]);
    expect(legalMask(decodeBoard('0'.repeat(81)), 40)).toBe(0x1ff);
  });
});

describe('boards', () => {
  it('round-trips the canonical encoding', () => {
    expect(encodeBoard(decodeBoard(SOLVED))).toBe(SOLVED);
    expect(() => decodeBoard('12')).toThrow();
  });

  it('detects conflicts and validates solutions against givens', () => {
    const b = decodeBoard(SOLVED);
    expect(conflictCells(b).size).toBe(0);
    expect(isValidSolution(b, b)).toBe(true);
    const bad = b.slice();
    [bad[0], bad[1]] = [bad[1], bad[0]];
    expect(conflictCells(bad).size).toBeGreaterThan(0);
    expect(isValidSolution(bad, bad)).toBe(false);
    const givens = new Array(81).fill(0);
    givens[0] = 1;
    expect(isValidSolution(b, givens)).toBe(false);
  });
});
