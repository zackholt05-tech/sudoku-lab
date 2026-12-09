import { describe, expect, it } from 'vitest';
import { FORWARD_CHECKING } from '@/domain/solvers/csp';
import { GOLDEN, goldenById } from '@/domain/solvers/golden';
import { defaultOptions } from '@/domain/solvers/registry';
import { runHeadless } from '@/domain/solvers/run';
import { CELLS, decodeBoard } from '@/domain/sudoku/core';
import { guidedSearch } from './search';

const SEARCHABLE = GOLDEN.filter((f) => f.expect !== 'invalid' && f.givens.includes('0'));

/** Scores that rank each cell's solution digit first (oracle) or last (adversary). */
function scorer(solution: readonly number[], adversary = false) {
  return async () => {
    const s = new Float32Array(CELLS * 9);
    for (let i = 0; i < CELLS; i++) s[i * 9 + solution[i] - 1] = adversary ? -10 : 10;
    return s;
  };
}

describe('guided search', () => {
  it.each(['ascending', 'lcv'] as const)('with %s order matches the Laboratory MRV + forward-checking solver on the golden suite', async (order) => {
    for (const f of SEARCHABLE) {
      const givens = decodeBoard(f.givens);
      const options = { ...defaultOptions(FORWARD_CHECKING), valueOrder: order, tieBreak: 'stable', stopAfter: 1 };
      const ref = runHeadless(FORWARD_CHECKING, givens, { algorithmId: FORWARD_CHECKING.id, options, seed: 1, budget: { maxMs: 20_000 } });
      const ours = await guidedSearch(givens, order);
      expect({ id: f.id, nodes: ours.nodes, valueTrials: ours.valueTrials, backtracks: ours.backtracks, solved: ours.status === 'solved' }).toEqual({
        id: f.id,
        nodes: ref.metrics.nodes,
        valueTrials: ref.metrics.valueTrials,
        backtracks: ref.metrics.backtracks,
        solved: ref.status === 'solved',
      });
      if (ours.solution) expect(ours.solution).toEqual(ref.solution);
    }
  });

  it('follows an oracle model without backtracking and stays complete under an adversarial one', async () => {
    const f = goldenById('requires-search')!;
    const givens = decodeBoard(f.givens);
    const solution = decodeBoard(f.solution!);
    const oracle = await guidedSearch(givens, 'model', { scorer: scorer(solution) });
    expect(oracle).toMatchObject({ status: 'solved', backtracks: 0, fallback: false });
    expect(oracle.solution).toEqual(Array.from(solution));
    expect(oracle.modelCalls).toBe(oracle.branchingDecisions);
    const adversary = await guidedSearch(givens, 'model', { scorer: scorer(solution, true) });
    expect(adversary.status).toBe('solved');
    expect(adversary.solution).toEqual(Array.from(solution));
    expect(adversary.backtracks).toBeGreaterThan(oracle.backtracks);
  });

  it('falls back to ascending order when the model fails, and still solves', async () => {
    const f = goldenById('rated-expert')!;
    const givens = decodeBoard(f.givens);
    const r = await guidedSearch(givens, 'model', {
      scorer: async () => {
        throw new Error('model offline');
      },
    });
    const asc = await guidedSearch(givens, 'ascending');
    expect(r).toMatchObject({ status: 'solved', fallback: true, fallbackReason: 'model offline', nodes: asc.nodes });
  });

  it('reports unsatisfiable puzzles and stops at the node budget', async () => {
    expect((await guidedSearch(decodeBoard(goldenById('unsatisfiable')!.givens), 'ascending')).status).toBe('unsatisfiable');
    const r = await guidedSearch(decodeBoard(goldenById('requires-search')!.givens), 'ascending', { budget: { maxNodes: 3, maxMs: 10_000 } });
    expect(r).toMatchObject({ status: 'budget', nodes: 3 });
  });
});
