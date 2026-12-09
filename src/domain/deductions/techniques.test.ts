/**
 * Positive and near-miss fixtures for every technique, run against each finder
 * in isolation on hand-built candidate states.
 */
import { describe, expect, it } from 'vitest';
import { CELLS, FULL_MASK, digitBit, digitsMask } from '../sudoku/core';
import { FINDERS, type Finding } from './techniques';
import type { CandidateState } from './state';
import type { TechniqueId } from './types';

const open = (): CandidateState => ({ values: new Array(CELLS).fill(0), masks: new Array(CELLS).fill(FULL_MASK) });
const without = (d: number) => FULL_MASK & ~digitBit(d);

function findAll(id: TechniqueId, st: CandidateState): Finding[] {
  const out: Finding[] = [];
  FINDERS.find((f) => f.id === id)!.find(st, (f) => {
    out.push(f);
    return false;
  });
  return out;
}

const elimSet = (fs: Finding[]) => new Set(fs.flatMap((f) => f.eliminations.map((e) => `${e.cell}-${e.digit}`)));

describe('naked single', () => {
  it('places the only candidate', () => {
    const st = open();
    st.masks[0] = digitBit(5);
    expect(findAll('naked-single', st)[0].placements).toEqual([{ cell: 0, digit: 5 }]);
  });
  it('near miss: two candidates', () => {
    const st = open();
    st.masks[0] = digitsMask([5, 6]);
    expect(findAll('naked-single', st)).toHaveLength(0);
  });
});

describe('hidden single', () => {
  it('places a digit with one spot in a row', () => {
    const st = open();
    for (let c = 0; c < 9; c++) if (c !== 4) st.masks[c] = without(7);
    const f = findAll('hidden-single', st);
    expect(f.map((x) => x.placements[0])).toContainEqual({ cell: 4, digit: 7 });
  });
  it('near miss: two spots', () => {
    const st = open();
    for (let c = 0; c < 9; c++) if (c !== 4 && c !== 5) st.masks[c] = without(7);
    expect(findAll('hidden-single', st)).toHaveLength(0);
  });
});

describe('pointing', () => {
  it('removes a box-confined digit from the rest of the line', () => {
    const st = open();
    for (const c of [2, 9, 10, 11, 18, 19, 20]) st.masks[c] = without(3); // box 0 keeps 3 only at 0,1
    const elims = elimSet(findAll('pointing', st));
    for (let c = 3; c < 9; c++) expect(elims.has(`${c}-3`)).toBe(true);
    expect(elims.has('0-3')).toBe(false);
  });
  it('near miss: digit spans two lines in the box', () => {
    const st = open();
    for (const c of [1, 2, 9, 11, 18, 19, 20]) st.masks[c] = without(3); // 3 at cells 0 and 10
    expect(findAll('pointing', st)).toHaveLength(0);
  });
});

describe('claiming', () => {
  it('removes a line-confined digit from the rest of the box', () => {
    const st = open();
    for (let c = 3; c < 9; c++) st.masks[c] = without(4); // row 0 keeps 4 only in box 0
    const elims = elimSet(findAll('claiming', st));
    for (const c of [9, 10, 11, 18, 19, 20]) expect(elims.has(`${c}-4`)).toBe(true);
  });
  it('near miss: digit spans two boxes', () => {
    const st = open();
    for (const c of [1, 2, 4, 5, 6, 7, 8]) st.masks[c] = without(4); // 4 at cells 0 and 3
    expect(findAll('claiming', st)).toHaveLength(0);
  });
});

describe('naked subsets', () => {
  it('pair removes its digits from the unit', () => {
    const st = open();
    st.masks[0] = digitsMask([1, 2]);
    st.masks[1] = digitsMask([1, 2]);
    const elims = elimSet(findAll('naked-pair', st));
    expect(elims.has('5-1')).toBe(true);
    expect(elims.has('10-2')).toBe(true); // box 0 as well
    expect(elims.has('0-1')).toBe(false);
  });
  it('pair near miss', () => {
    const st = open();
    st.masks[0] = digitsMask([1, 2]);
    st.masks[1] = digitsMask([1, 3]);
    expect(findAll('naked-pair', st)).toHaveLength(0);
  });
  it('triple with no cell holding all three digits', () => {
    const st = open();
    st.masks[0] = digitsMask([1, 2]);
    st.masks[1] = digitsMask([2, 3]);
    st.masks[2] = digitsMask([1, 3]);
    const elims = elimSet(findAll('naked-triple', st));
    expect(elims.has('8-3')).toBe(true);
  });
  it('triple near miss', () => {
    const st = open();
    st.masks[0] = digitsMask([1, 2]);
    st.masks[1] = digitsMask([2, 3]);
    st.masks[2] = digitsMask([1, 4]);
    expect(findAll('naked-triple', st)).toHaveLength(0);
  });
});

describe('hidden subsets', () => {
  it('pair strips other candidates', () => {
    const st = open();
    for (let c = 0; c < 9; c++) if (c !== 3 && c !== 4) st.masks[c] = FULL_MASK & ~digitsMask([8, 9]);
    const f = findAll('hidden-pair', st);
    const elims = elimSet(f);
    expect(elims.has('3-1')).toBe(true);
    expect(elims.has('4-7')).toBe(true);
    expect(elims.has('3-8')).toBe(false);
  });
  it('pair near miss', () => {
    const st = open();
    for (let c = 0; c < 9; c++) {
      let m = FULL_MASK;
      if (c !== 3 && c !== 4) m &= ~digitBit(8);
      if (c !== 3 && c !== 5) m &= ~digitBit(9);
      st.masks[c] = m;
    }
    expect(findAll('hidden-pair', st).filter((f) => f.units.includes(0))).toHaveLength(0);
  });
  it('triple strips other candidates', () => {
    const st = open();
    for (let c = 0; c < 9; c++) if (c < 3 || c > 5) st.masks[c] = FULL_MASK & ~digitsMask([7, 8, 9]);
    expect(elimSet(findAll('hidden-triple', st)).has('4-1')).toBe(true);
  });
  it('triple near miss', () => {
    const st = open();
    for (let c = 0; c < 9; c++) {
      let m = FULL_MASK;
      if (c < 3 || c > 5) m &= ~digitsMask([7, 8]);
      if ((c < 3 || c > 5) && c !== 6) m &= ~digitBit(9);
      st.masks[c] = m;
    }
    expect(findAll('hidden-triple', st).filter((f) => f.units.includes(0))).toHaveLength(0);
  });
});

describe('fish', () => {
  const confine = (st: CandidateState, d: number, row: number, cols: number[]) => {
    for (let c = 0; c < 9; c++) if (!cols.includes(c)) st.masks[row * 9 + c] &= ~digitBit(d);
  };
  it('X-Wing eliminates in the cover columns', () => {
    const st = open();
    confine(st, 5, 0, [1, 7]);
    confine(st, 5, 4, [1, 7]);
    const elims = elimSet(findAll('x-wing', st));
    expect(elims.has(`${2 * 9 + 1}-5`)).toBe(true);
    expect(elims.has(`${8 * 9 + 7}-5`)).toBe(true);
    expect(elims.has(`${0 * 9 + 1}-5`)).toBe(false);
  });
  it('X-Wing near miss', () => {
    const st = open();
    confine(st, 5, 0, [1, 7]);
    confine(st, 5, 4, [1, 6]);
    expect(findAll('x-wing', st)).toHaveLength(0);
  });
  it('Swordfish eliminates in three cover columns', () => {
    const st = open();
    confine(st, 6, 0, [0, 4]);
    confine(st, 6, 3, [4, 8]);
    confine(st, 6, 6, [0, 8]);
    const elims = elimSet(findAll('swordfish', st));
    expect(elims.has(`${1 * 9 + 0}-6`)).toBe(true);
    expect(elims.has(`${8 * 9 + 8}-6`)).toBe(true);
    expect(elims.has(`${3 * 9 + 4}-6`)).toBe(false);
  });
  it('Swordfish near miss', () => {
    const st = open();
    confine(st, 6, 0, [0, 4]);
    confine(st, 6, 3, [4, 8]);
    confine(st, 6, 6, [0, 7]);
    expect(findAll('swordfish', st)).toHaveLength(0);
  });
});

describe('XY-Wing', () => {
  it('removes the shared digit from cells seeing both wings', () => {
    const st = open();
    st.masks[0] = digitsMask([1, 2]); // pivot R1C1
    st.masks[3] = digitsMask([1, 3]); // wing R1C4
    st.masks[27] = digitsMask([2, 3]); // wing R4C1
    const elims = elimSet(findAll('xy-wing', st));
    expect(elims).toEqual(new Set(['30-3']));
  });
  it('near miss: wings do not share a digit', () => {
    const st = open();
    st.masks[0] = digitsMask([1, 2]);
    st.masks[3] = digitsMask([1, 3]);
    st.masks[27] = digitsMask([2, 4]);
    expect(findAll('xy-wing', st)).toHaveLength(0);
  });
});
