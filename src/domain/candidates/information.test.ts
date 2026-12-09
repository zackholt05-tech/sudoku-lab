import { describe, expect, it } from 'vitest';
import { bankPick } from '@/domain/generator/bank';
import { CELLS, PEERS, PEER_EDGES, REL_BOX, REL_COL, REL_ROW, decodeBoard, digitBit } from '@/domain/sudoku/core';
import { H_MAX, boardValidity, entropyBits, informationFor, interpretable, logicalCandidates, measureCandidates } from './information';

const CLASSIC = decodeBoard('530070000600195000098000060800060003400803001700020006060000280000419005000080079');
const CLASSIC_SOL = decodeBoard('534678912672195348198342567859761423426853791713924856961537284287419635345286179');
const EMPTY = new Array<number>(CELLS).fill(0);

/** Independent candidate computation for cross-checking (no shared helpers). */
function naiveCandidates(b: readonly number[], i: number): number[] {
  const r = Math.floor(i / 9);
  const c = i % 9;
  const used = new Set<number>();
  for (let j = 0; j < 9; j++) {
    used.add(b[r * 9 + j]);
    used.add(b[j * 9 + c]);
  }
  const br = r - (r % 3);
  const bc = c - (c % 3);
  for (let dr = 0; dr < 3; dr++) for (let dc = 0; dc < 3; dc++) used.add(b[(br + dr) * 9 + bc + dc]);
  return [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((d) => !used.has(d));
}

describe('candidate information (info-1)', () => {
  it('empty board: 81 unresolved, 729 candidates, U = 81·log2 9 ≈ 256.76 bits', () => {
    const r = informationFor(EMPTY);
    expect(r.validity.status).toBe('valid');
    expect(r.totals.unresolved).toBe(81);
    expect(r.totals.sumK).toBe(729);
    expect(r.totals.U).toBeCloseTo(81 * Math.log2(9), 10);
    expect(r.totals.U).toBeCloseTo(256.76, 2);
    expect(r.totals.meanH).toBeCloseTo(H_MAX, 12);
    expect(H_MAX).toBeCloseTo(3.17, 2);
  });

  it('solved board: zero unresolved, zero candidates, U = 0, no mean', () => {
    const r = informationFor(CLASSIC_SOL, { givens: CLASSIC });
    expect(r.validity.status).toBe('solved');
    expect(r.totals).toEqual({ unresolved: 0, sumK: 0, U: 0, meanH: null });
    expect(r.cells.every((c) => c.h === 0 && (c.status === 'given' || c.status === 'placed'))).toBe(true);
  });

  it('matches an independent candidate computation on a known puzzle', () => {
    const r = informationFor(CLASSIC, { givens: CLASSIC, solution: CLASSIC_SOL });
    let sumK = 0;
    let U = 0;
    for (let i = 0; i < CELLS; i++) {
      if (CLASSIC[i]) {
        expect(r.cells[i].status).toBe('given');
        continue;
      }
      const cand = naiveCandidates(CLASSIC, i);
      expect(r.cells[i].k).toBe(cand.length);
      expect(r.cells[i].mask).toBe(cand.reduce((m, d) => m | digitBit(d), 0));
      sumK += cand.length;
      U += Math.log2(cand.length);
    }
    expect(r.totals.sumK).toBe(sumK);
    expect(r.totals.U).toBeCloseTo(U, 10);
    expect(r.totals.unresolved).toBe(51);
    // R1C3 sees 5,3,7 (row), 8 (column), 9,8,6 (box): candidates 1, 2, 4.
    expect(naiveCandidates(CLASSIC, 2)).toEqual([1, 2, 4]);
    expect(r.cells[2].k).toBe(3);
  });

  it('unit totals: each family partitions the board, so each family sums to the board totals', () => {
    const r = informationFor(CLASSIC);
    for (const kind of ['row', 'col', 'box'] as const) {
      const fam = r.units.filter((u) => u.unit.kind === kind);
      expect(fam).toHaveLength(9);
      expect(fam.reduce((a, u) => a + u.sumK, 0)).toBe(r.totals.sumK);
      expect(fam.reduce((a, u) => a + u.U, 0)).toBeCloseTo(r.totals.U, 10);
    }
  });

  it('duplicate digits are a contradiction, never resolved', () => {
    const b = CLASSIC.slice();
    b[2] = 5; // R1C3 = 5 duplicates R1C1
    const r = informationFor(b);
    expect(r.validity.status).toBe('contradiction');
    expect(interpretable(r.validity)).toBe(false);
    expect(r.cells[0].status).toBe('conflict');
    expect(r.cells[2].status).toBe('conflict');
    expect(r.cells[2].h).toBeNull();
  });

  it('an empty cell with no candidate is a contradiction with undefined (not zero) uncertainty', () => {
    const b = EMPTY.slice();
    for (let c = 1; c < 9; c++) b[c] = c; // R1C2..R1C9 = 1..8
    b[9] = 9; // R2C1 = 9 → R1C1 has no candidate
    const r = informationFor(b);
    expect(r.cells[0]).toMatchObject({ status: 'dead', k: 0, h: null });
    expect(r.validity.status).toBe('contradiction');
  });

  it('a wrong digit without any local contradiction has no completion (with and without a known solution)', () => {
    // Find a legal but incorrect digit that passes every local check.
    let b: number[] | null = null;
    for (let i = 0; i < CELLS && !b; i++) {
      if (CLASSIC[i]) continue;
      for (const d of naiveCandidates(CLASSIC, i)) {
        if (d === CLASSIC_SOL[i]) continue;
        const t = CLASSIC.slice();
        t[i] = d;
        if (informationFor(t, { solution: null, maxNodes: 1 }).validity.status !== 'contradiction') {
          b = t;
          break;
        }
      }
    }
    expect(b).not.toBeNull();
    expect(boardValidity(b!, CLASSIC_SOL).status).toBe('no-completion');
    expect(boardValidity(b!).status).toBe('no-completion');
    expect(boardValidity(CLASSIC).status).toBe('valid');
    expect(boardValidity(CLASSIC, CLASSIC_SOL).status).toBe('valid');
  });

  it('logical candidates are a sound subset of legal candidates and resolve a logic-solvable puzzle', () => {
    const p = bankPick('easy', 1);
    const givens = decodeBoard(p.givens);
    const sol = decodeBoard(p.solution!);
    const legal = informationFor(givens);
    const logic = logicalCandidates(givens);
    expect(logic.solved).toBe(true);
    for (let i = 0; i < CELLS; i++) {
      if (givens[i]) continue;
      expect(logic.masks[i] & ~legal.cells[i].mask).toBe(0);
      expect(logic.masks[i]).toBe(digitBit(sol[i]));
    }
    expect(measureCandidates(givens, logic.masks).totals.U).toBe(0);

    const hard = bankPick('expert', 3);
    const hg = decodeBoard(hard.givens);
    const hs = decodeBoard(hard.solution!);
    const lm = logicalCandidates(hg).masks;
    for (let i = 0; i < CELLS; i++) if (!hg[i]) expect(lm[i] & digitBit(hs[i])).not.toBe(0);
  });

  it('entropy of a distribution: 0·log 0 = 0, uniform over k gives log2 k', () => {
    expect(entropyBits([1, 0, 0])).toBe(0);
    expect(entropyBits([0.5, 0.5])).toBeCloseTo(1, 12);
    expect(entropyBits([0.25, 0.25, 0.25, 0.25])).toBeCloseTo(2, 12);
    expect(entropyBits(new Array(9).fill(1 / 9))).toBeCloseTo(H_MAX, 12);
    expect(() => entropyBits([0.5, 0.4])).toThrow(RangeError);
    expect(() => entropyBits([1.5, -0.5])).toThrow(RangeError);
  });
});

describe('constraint graph', () => {
  it('has 81 nodes, 810 unique edges, 20 neighbours per node, and 162 overlapping relations', () => {
    const nodes = new Set(PEER_EDGES.flatMap((e) => [e.a, e.b]));
    expect(nodes.size).toBe(81);
    expect(PEER_EDGES).toHaveLength(810);
    const degree = new Array<number>(CELLS).fill(0);
    for (const e of PEER_EDGES) {
      degree[e.a]++;
      degree[e.b]++;
    }
    expect(degree.every((d) => d === 20)).toBe(true);
    expect(PEERS.every((p) => p.length === 20)).toBe(true);
    const count = (bit: number) => PEER_EDGES.filter((e) => e.relations & bit).length;
    expect([count(REL_ROW), count(REL_COL), count(REL_BOX)]).toEqual([324, 324, 324]);
    expect(PEER_EDGES.filter((e) => e.relations === (REL_ROW | REL_BOX))).toHaveLength(81);
    expect(PEER_EDGES.filter((e) => e.relations === (REL_COL | REL_BOX))).toHaveLength(81);
    expect(PEER_EDGES.filter((e) => (e.relations & REL_ROW) && (e.relations & REL_COL))).toHaveLength(0);
  });
});
