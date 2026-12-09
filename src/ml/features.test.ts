import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeBoard } from '@/domain/sudoku/core';
import { FEATURE_SCHEMAS, FEATURE_WIDTH, encodeCells, featureCandidates } from './features';
import { GOLDEN_FEATURE_BOARDS } from './fixtures';

const golden = JSON.parse(readFileSync('research/tests/fixtures/features-golden.json', 'utf8')) as {
  boards: string[];
  encodings: Record<string, number[][]>;
};

describe('model features', () => {
  it('match the golden fixture that pytest also checks', () => {
    expect(golden.boards).toEqual(GOLDEN_FEATURE_BOARDS);
    for (const schema of FEATURE_SCHEMAS) {
      golden.boards.forEach((b, k) => {
        const x = encodeCells(decodeBoard(b), schema);
        expect(x.length).toBe(81 * FEATURE_WIDTH[schema]);
        const ones: number[] = [];
        x.forEach((v, i) => v && ones.push(i));
        expect(ones).toEqual(golden.encodings[schema][k]);
      });
    }
  });

  it('give filled cells their own digit and empty cells the digits no peer holds', () => {
    const board = decodeBoard(GOLDEN_FEATURE_BOARDS[0]);
    const cand = featureCandidates(board);
    expect(cand[0]).toBe(1 << 4); // r1c1 holds 5
    // r1c3 is empty; its row holds 5,3,7, its column 8 and its box 5,3,6,9,8.
    expect(cand[2]).toBe((1 << 0) | (1 << 1) | (1 << 3));
  });
});
