/**
 * Exact-search oracle: no deduction may remove a digit that appears in any
 * completion of the analyzed board, and every placement must hold in all
 * completions. Checked on unique and deliberately non-unique boards, at every
 * state along the chained logical solve.
 */
import { describe, expect, it } from 'vitest';
import { CELLS, digitBit } from '../sudoku/core';
import { mulberry32, shuffle } from '../sudoku/rng';
import { countSolutions, randomCompleteGrid, solutionDigitUnion } from '../sudoku/solve';
import { applyDeduction, enumerateDeductions, hintChain, solveLogically } from './engine';
import { checkState, stateFromBoard } from './state';
import { TECHNIQUES, type TechniqueId } from './types';

/** Techniques the oracle exercised (filled by the tests above; tests in a file run in order). */
const fired = new Set<TechniqueId>();

function digToUnique(seed: number, floor: number): number[] {
  const rng = mulberry32(seed);
  const p = randomCompleteGrid(rng);
  let clues = 81;
  for (const i of shuffle(Array.from({ length: CELLS }, (_, k) => k), rng)) {
    if (clues <= floor) break;
    const s = p[i];
    p[i] = 0;
    if (countSolutions(p, { cap: 2 }).count === 1) clues--;
    else p[i] = s;
  }
  return p;
}

function digFree(seed: number, keep: number): number[] {
  const rng = mulberry32(seed);
  const p = randomCompleteGrid(rng);
  const order = shuffle(Array.from({ length: CELLS }, (_, k) => k), rng);
  for (let k = 0; k < CELLS - keep; k++) p[order[k]] = 0;
  return p;
}

function assertSound(board: number[]) {
  const oracle = solutionDigitUnion(board, 256);
  if (!oracle.complete || oracle.solutions === 0) return 0;
  const st = stateFromBoard(board);
  let checked = 0;
  for (let step = 0; step < 300; step++) {
    if (checkState(st).status !== 'valid') break;
    const all = enumerateDeductions(st, { skipHash: true });
    if (!all.length) break;
    for (const d of all) {
      for (const e of d.eliminations) {
        expect(oracle.union[e.cell] & digitBit(e.digit), `${d.technique} removed a possible digit`).toBe(0);
      }
      for (const p of d.placements) {
        expect(oracle.union[p.cell], `${d.technique} placement not forced`).toBe(digitBit(p.digit));
      }
      fired.add(d.technique);
      checked++;
    }
    applyDeduction(st, all[0]);
  }
  return checked;
}

describe('deduction soundness oracle', () => {
  it('holds on unique puzzles across difficulty floors', () => {
    let total = 0;
    for (let s = 0; s < 40; s++) total += assertSound(digToUnique(500 + s, 22 + (s % 4) * 4));
    expect(total).toBeGreaterThan(200);
  });

  it('holds on non-unique boards (multiple completions)', () => {
    let total = 0;
    for (let s = 0; s < 40; s++) total += assertSound(digFree(900 + s, 26 + (s % 3) * 3));
    expect(total).toBeGreaterThan(100);
  });

  it('exercised every supported technique', () => {
    expect([...fired].sort()).toEqual(TECHNIQUES.map((t) => t.id).sort());
  });
});

describe('engine guards', () => {
  it('suppresses advice on contradictory or incorrect boards', () => {
    const p = digToUnique(1, 30);
    const solved = solveLogically(p);
    expect(['solved', 'stalled']).toContain(solved.status);

    const dup = p.slice();
    const filled = dup.findIndex((v) => v !== 0);
    const peer = filled % 9 === 8 ? filled - 1 : filled + 1;
    dup[peer] = dup[filled];
    expect(hintChain(dup).kind).toBe('invalid');
    expect(solveLogically(dup).status).toBe('contradiction');
  });

  it('flags a structurally valid board with no completion', () => {
    // Fill an empty cell with a digit that is legal locally but wrong.
    const p = digToUnique(2, 30);
    const sol = countSolutions(p, { cap: 1 }).firstSolution!;
    for (let i = 0; i < CELLS; i++) {
      if (p[i] !== 0) continue;
      const st = stateFromBoard(p);
      const wrong = [1, 2, 3, 4, 5, 6, 7, 8, 9].find((d) => d !== sol[i] && st.masks[i] & digitBit(d));
      if (!wrong) continue;
      const b = p.slice();
      b[i] = wrong;
      if (checkState(stateFromBoard(b)).status !== 'valid') continue;
      expect(hintChain(b).kind).toBe('invalid');
      return;
    }
    throw new Error('fixture not found');
  });

  it('returns a placement-terminated chain for solvable states', () => {
    const p = digToUnique(3, 30);
    const h = hintChain(p);
    if (h.kind !== 'chain') throw new Error(`expected chain, got ${h.kind}`);
    expect(h.chain.at(-1)!.placements.length).toBeGreaterThan(0);
    expect(h.chain.every((d) => d.stateHash.length === 16)).toBe(true);
  });
});
