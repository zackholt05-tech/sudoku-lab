/**
 * Neural model input features. This must match
 * research/src/sudoku_research/data/features.py exactly; the golden fixture
 * (research/tests/fixtures/features-golden.json) is checked by both Vitest
 * and pytest.
 *
 * Per cell, concatenated: a one-hot of the value (index 0 = empty), then for
 * `cells-onehot-cand-v1` a 9-bit candidate mask computed from the state
 * alone: for an empty cell, the digits no peer holds; for a filled cell, its
 * own digit. No solution information is used.
 */

import { type Board, CELLS, FULL_MASK, digitBit, usedByPeers } from '@/domain/sudoku/core';

export type FeatureSchema = 'cells-onehot-v1' | 'cells-onehot-cand-v1';
export const FEATURE_WIDTH: Record<FeatureSchema, number> = { 'cells-onehot-v1': 10, 'cells-onehot-cand-v1': 19 };
export const FEATURE_SCHEMAS = Object.keys(FEATURE_WIDTH) as FeatureSchema[];

/** Per-cell candidate masks as model features see them (filled cells: their own digit). */
export function featureCandidates(board: Board): number[] {
  const out = new Array<number>(CELLS);
  for (let i = 0; i < CELLS; i++) out[i] = board[i] ? digitBit(board[i]) : ~usedByPeers(board, i) & FULL_MASK;
  return out;
}

/** Encode a board as a [1, 81, F] float tensor in row-major order. */
export function encodeCells(board: Board, schema: FeatureSchema): Float32Array {
  const width = FEATURE_WIDTH[schema];
  const out = new Float32Array(CELLS * width);
  const cand = schema === 'cells-onehot-cand-v1' ? featureCandidates(board) : null;
  for (let i = 0; i < CELLS; i++) {
    const o = i * width;
    out[o + board[i]] = 1;
    if (cand) for (let d = 0; d < 9; d++) if (cand[i] & (1 << d)) out[o + 10 + d] = 1;
  }
  return out;
}
