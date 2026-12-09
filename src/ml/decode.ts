/**
 * Model outputs to predictions, with the definitions the research evaluation
 * uses (research/src/sudoku_research/evaluation/metrics.py):
 *
 * - raw: softmax over all nine digits of a cell's logits;
 * - masked: the same logits with every digit that is illegal in the input
 *   state removed before normalizing (the candidate mask comes from the
 *   board alone, never from the solution);
 * - one-shot board: input values kept, the argmax digit everywhere else
 *   (the first maximum wins, as in PyTorch);
 * - greedy decoding: place the single most confident legal digit, run the
 *   model again, and repeat until the board is complete or some empty cell
 *   has no candidate left (a dead end).
 *
 * A board with a conflict or an empty cell that has no legal digit is
 * rejected before inference: a masked distribution over no candidates is
 * undefined, and the model never saw contradictory inputs in training.
 */

import { type Board, CELLS, FULL_MASK, conflictCells, deadCells, isSolvedBoard } from '@/domain/sudoku/core';
import { featureCandidates } from './features';

export type ScoreMode = 'raw' | 'masked';

export type InputCheck =
  | { ok: true; empty: number }
  | { ok: false; reason: 'conflict' | 'dead-cell' | 'complete'; cells: number[]; message: string };

/** Whether a board can be given to a model. */
export function checkInput(board: Board): InputCheck {
  const conflicts = [...conflictCells(board)];
  if (conflicts.length) return { ok: false, reason: 'conflict', cells: conflicts, message: 'The board has a repeated digit in a row, column or box.' };
  const dead = deadCells(board);
  if (dead.length) return { ok: false, reason: 'dead-cell', cells: dead, message: 'An empty cell has no legal digit, so the board has no solution.' };
  const empty = board.reduce((n, v) => n + (v ? 0 : 1), 0);
  if (!empty) return { ok: false, reason: 'complete', cells: [], message: 'The board is already complete: there is nothing to predict.' };
  return { ok: true, empty };
}

/**
 * Softmax of nine logits at `offset`, restricted to the digits in `mask`
 * (bit d-1 for digit d). Returns null when the mask is empty. Subtracting
 * the maximum keeps exp() in range.
 */
export function softmax9(logits: ArrayLike<number>, offset: number, mask = FULL_MASK): Float64Array | null {
  if (!(mask & FULL_MASK)) return null;
  let max = -Infinity;
  for (let d = 0; d < 9; d++) if (mask & (1 << d) && logits[offset + d] > max) max = logits[offset + d];
  const out = new Float64Array(9);
  let sum = 0;
  for (let d = 0; d < 9; d++) {
    if (!(mask & (1 << d))) continue;
    const e = Math.exp(logits[offset + d] - max);
    out[d] = e;
    sum += e;
  }
  for (let d = 0; d < 9; d++) out[d] /= sum;
  return out;
}

/** Shannon entropy in bits. */
export function entropyBits(p: ArrayLike<number>): number {
  let h = 0;
  for (let d = 0; d < p.length; d++) if (p[d] > 0) h -= p[d] * Math.log2(p[d]);
  return h;
}

export interface Decoded {
  mode: ScoreMode;
  /** 81 × 9 probabilities, row-major by cell. Filled input cells hold their own digit with probability 1 when masked. */
  probs: Float64Array;
  /** Argmax digit per cell (1-9); filled input cells keep their value. */
  digit: Uint8Array;
  /** Probability of the argmax digit (1 for filled input cells). */
  confidence: Float64Array;
  /** Entropy of each cell's distribution in bits (0 for filled input cells). */
  entropy: Float64Array;
  /** One-shot board: input values kept, argmax elsewhere. */
  board: Uint8Array;
  /** Candidate mask each cell's masked distribution was restricted to. */
  candidates: number[];
}

/** Decode one 81 × 9 logit block (at `offset` floats into `logits`). The input board is never changed. */
export function decode(board: Board, logits: ArrayLike<number>, mode: ScoreMode, offset = 0): Decoded {
  const candidates = featureCandidates(board);
  const probs = new Float64Array(CELLS * 9);
  const digit = new Uint8Array(CELLS);
  const confidence = new Float64Array(CELLS);
  const entropy = new Float64Array(CELLS);
  for (let i = 0; i < CELLS; i++) {
    const mask = mode === 'masked' ? candidates[i] : FULL_MASK;
    const p = softmax9(logits, offset + i * 9, mask);
    if (!p) throw new Error(`Cell ${i} has no candidates; check the board with checkInput first.`);
    probs.set(p, i * 9);
    let best = -1;
    for (let d = 0; d < 9; d++) if (mask & (1 << d) && (best < 0 || logits[offset + i * 9 + d] > logits[offset + i * 9 + best])) best = d;
    if (board[i]) {
      digit[i] = board[i];
      confidence[i] = 1;
    } else {
      digit[i] = best + 1;
      confidence[i] = p[best];
      entropy[i] = entropyBits(p);
    }
  }
  return { mode, probs, digit, confidence, entropy, board: digit.slice(), candidates };
}

export interface CellOutcome {
  /** Cells the one-shot board got right or wrong, against a verified solution (empty input cells only). */
  correct: number[];
  wrong: number[];
  /** Cells involved in a row, column or box repeat on the one-shot board. */
  conflicts: number[];
  valid: boolean;
}

/** Compare a one-shot board with the verified solution. */
export function score(input: Board, predicted: ArrayLike<number>, solution: Board | null): CellOutcome {
  const board = Array.from(predicted);
  const correct: number[] = [];
  const wrong: number[] = [];
  if (solution) for (let i = 0; i < CELLS; i++) if (!input[i]) (board[i] === solution[i] ? correct : wrong).push(i);
  return { correct, wrong, conflicts: [...conflictCells(board)], valid: isSolvedBoard(board) };
}

export interface GreedyStep {
  cell: number;
  digit: number;
  /** Masked probability of the placed digit when it was chosen. */
  confidence: number;
}

/**
 * The cell and digit greedy decoding places next: over empty cells, the
 * highest masked probability; the first maximum wins for both the digit and
 * the cell, as PyTorch's argmax does.
 */
export function greedyChoice(board: Board, logits: ArrayLike<number>): GreedyStep | null {
  const candidates = featureCandidates(board);
  let best: GreedyStep | null = null;
  for (let i = 0; i < CELLS; i++) {
    if (board[i]) continue;
    const p = softmax9(logits, i * 9, candidates[i]);
    if (!p) return null;
    let d = 0;
    for (let k = 1; k < 9; k++) if (p[k] > p[d]) d = k;
    if (!best || p[d] > best.confidence) best = { cell: i, digit: d + 1, confidence: p[d] };
  }
  return best;
}

export interface GreedyResult {
  status: 'solved' | 'dead-end' | 'invalid' | 'cancelled';
  steps: GreedyStep[];
  board: number[];
  modelCalls: number;
  modelMs: number;
  totalMs: number;
}

/**
 * Greedy decoding with a model in the loop. `infer` returns 81 × 9 logits
 * for a board. A complete board is checked by the classical validator.
 */
export async function greedyDecode(
  input: Board,
  infer: (board: Board) => Promise<ArrayLike<number>>,
  opts: { now?: () => number; cancelled?: () => boolean } = {},
): Promise<GreedyResult> {
  const now = opts.now ?? (() => performance.now());
  const t0 = now();
  const board = Array.from(input);
  const steps: GreedyStep[] = [];
  let modelMs = 0;
  let calls = 0;
  let status: GreedyResult['status'] = 'solved';
  while (board.includes(0)) {
    if (opts.cancelled?.()) {
      status = 'cancelled';
      break;
    }
    const m0 = now();
    const logits = await infer(board);
    calls++;
    modelMs += now() - m0;
    const step = greedyChoice(board, logits);
    if (!step) {
      status = 'dead-end';
      break;
    }
    board[step.cell] = step.digit;
    steps.push(step);
    if (deadCells(board).length) {
      status = 'dead-end';
      break;
    }
  }
  if (status === 'solved' && !isSolvedBoard(board)) status = 'invalid';
  return { status, steps, board, modelCalls: calls, modelMs, totalMs: now() - t0 };
}
