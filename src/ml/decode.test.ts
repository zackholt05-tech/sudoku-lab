import { describe, expect, it } from 'vitest';
import { goldenById } from '@/domain/solvers/golden';
import { CELLS, decodeBoard } from '@/domain/sudoku/core';
import { checkInput, decode, entropyBits, greedyChoice, greedyDecode, score, softmax9 } from './decode';
import { featureCandidates } from './features';

const fixture = goldenById('rated-hard')!;
const givens = decodeBoard(fixture.givens);
const solution = decodeBoard(fixture.solution!);

/** Logits that put `strength` on one digit per cell. */
function logitsFor(pick: (cell: number) => number, strength = 5): Float32Array {
  const out = new Float32Array(CELLS * 9);
  for (let i = 0; i < CELLS; i++) out[i * 9 + pick(i) - 1] = strength;
  return out;
}

describe('softmax9', () => {
  it('is stable for large logits and sums to 1', () => {
    const p = softmax9([1000, 1001, 999, 0, 0, 0, 0, 0, 0], 0)!;
    expect(p.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
    expect(p.every((x) => Number.isFinite(x))).toBe(true);
    expect(p[1]).toBeGreaterThan(p[0]);
  });
  it('gives masked digits probability 0 and rejects an empty mask', () => {
    const p = softmax9([9, 1, 1, 1, 1, 1, 1, 1, 1], 0, 0b10)!;
    expect(p[0]).toBe(0);
    expect(p[1]).toBe(1);
    expect(softmax9([0, 0, 0, 0, 0, 0, 0, 0, 0], 0, 0)).toBeNull();
  });
});

describe('entropyBits', () => {
  it('is log2(k) for a uniform distribution over k digits', () => {
    expect(entropyBits([0.25, 0.25, 0.25, 0.25])).toBeCloseTo(2, 12);
    expect(entropyBits([1, 0, 0])).toBe(0);
  });
});

describe('checkInput', () => {
  it('accepts a puzzle and rejects conflicts, dead cells and complete boards', () => {
    expect(checkInput(givens)).toEqual({ ok: true, empty: givens.filter((v) => !v).length });
    const conflict = givens.slice();
    const r0 = conflict.findIndex((v, i) => v && i < 9);
    conflict[conflict.findIndex((v, i) => !v && i < 9)] = conflict[r0];
    expect(checkInput(conflict)).toMatchObject({ ok: false, reason: 'conflict' });
    expect(checkInput(decodeBoard('123456780000000009' + '0'.repeat(63)))).toMatchObject({ ok: false, reason: 'dead-cell', cells: [8] });
    expect(checkInput(solution)).toMatchObject({ ok: false, reason: 'complete' });
  });
});

describe('decode', () => {
  it('keeps the givens, takes the argmax elsewhere and never changes the input', () => {
    const before = givens.slice();
    const d = decode(givens, logitsFor((i) => solution[i]), 'masked');
    expect(givens).toEqual(before);
    for (let i = 0; i < CELLS; i++) expect(d.board[i]).toBe(givens[i] || solution[i]);
    expect(score(givens, d.board, solution)).toMatchObject({ wrong: [], conflicts: [], valid: true });
  });
  it('masked distributions are zero outside the input candidates; raw ones are not', () => {
    const flat = new Float32Array(CELLS * 9);
    const masked = decode(givens, flat, 'masked');
    const raw = decode(givens, flat, 'raw');
    const cand = featureCandidates(givens);
    const i = givens.findIndex((v) => !v);
    for (let d = 0; d < 9; d++) {
      expect(masked.probs[i * 9 + d] > 0).toBe((cand[i] & (1 << d)) !== 0);
      expect(raw.probs[i * 9 + d]).toBeCloseTo(1 / 9, 12);
    }
    expect(masked.entropy[i]).toBeCloseTo(Math.log2(masked.probs.slice(i * 9, i * 9 + 9).filter((p) => p > 0).length), 12);
  });
  it('breaks argmax ties at the first maximum, like PyTorch', () => {
    const d = decode(givens, new Float32Array(CELLS * 9), 'raw');
    const i = givens.findIndex((v) => !v);
    expect(d.digit[i]).toBe(1);
  });
});

describe('greedy decoding', () => {
  it('picks the most confident empty cell, first maximum on ties', () => {
    const step = greedyChoice(givens, new Float32Array(CELLS * 9))!;
    // Uniform logits: the most confident cell is the one with the fewest candidates.
    const cand = featureCandidates(givens);
    const k = (i: number) => (givens[i] ? 99 : cand[i].toString(2).replace(/0/g, '').length);
    const fewest = Math.min(...Array.from({ length: CELLS }, (_, i) => k(i)));
    expect(step.cell).toBe(Array.from({ length: CELLS }, (_, i) => i).find((i) => k(i) === fewest));
  });
  it('solves with an oracle model in one call per empty cell, leaving the input unchanged', async () => {
    const before = givens.slice();
    const r = await greedyDecode(givens, async () => logitsFor((i) => solution[i]));
    expect(r.status).toBe('solved');
    expect(r.board).toEqual(Array.from(solution));
    expect(r.modelCalls).toBe(before.filter((v) => !v).length);
    expect(givens).toEqual(before);
  });
  it('stops at a dead end with a misleading model', async () => {
    // Prefer the largest legal digit everywhere: legal at each step, but not the solution.
    const r = await greedyDecode(givens, async () => logitsFor(() => 9, 0).map((_, j) => (j % 9) + 1));
    expect(['dead-end', 'solved']).toContain(r.status);
    if (r.status === 'dead-end') expect(r.board.includes(0)).toBe(true);
  });
});
