import { describe, expect, it } from 'vitest';
import { decodeBoard } from '../sudoku/core';
import { RATING_VERSION, ratePuzzle, ratingLabelText } from './rating';

// A singles-only classic and a well-known puzzle that needs search beyond rating-1.
const EASY = '530070000600195000098000060800060003400803001700020006060000280000419005000080079';
const HARD_SEARCH = '800000000003600000070090200050007000000045700000100030001000068008500010090000400';

describe('rating-1', () => {
  it('labels a singles-only puzzle easy and records the method', () => {
    const r = ratePuzzle(decodeBoard(EASY));
    expect(r.version).toBe(RATING_VERSION);
    expect(r.label).toBe('easy');
    expect(r.hardestTier).toBe(1);
    expect(r.requiresSearch).toBe(false);
    expect(r.clueCount).toBe(30);
    expect(r.steps).toBe(51);
  });

  it('does not label puzzles the technique set cannot finish', () => {
    const r = ratePuzzle(decodeBoard(HARD_SEARCH));
    expect(r.requiresSearch).toBe(true);
    expect(r.label).toBeNull();
    expect(ratingLabelText(r)).toBe('Requires search');
  });
});
