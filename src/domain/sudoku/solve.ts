/**
 * Exact reference search used by the engine itself (not the Laboratory solvers).
 *
 * A bitmask MRV backtracker with an early cutoff. It powers uniqueness checks
 * during generation and import, solution verification, and serves as the test
 * oracle for deduction soundness. Laboratory algorithms live in
 * `src/domain/solvers` and are instrumented separately.
 */

import {
  CELLS,
  CELL_UNITS,
  FULL_MASK,
  UNITS,
  type Board,
  type MutableBoard,
  digitBit,
  popcount,
} from './core';
import type { RNG } from './rng';

export interface CountResult {
  /** Solutions found, capped at `cap`. */
  count: number;
  /** True when the search space was fully explored or the cap was reached. */
  complete: boolean;
  /** Search nodes visited (assignments tried). */
  nodes: number;
  /** First solution found, when any. */
  firstSolution: MutableBoard | null;
}

export interface CountOptions {
  cap?: number;
  /** Abort after this many nodes; the result is then marked incomplete. */
  maxNodes?: number;
  /** Shuffle value order with this RNG (used to build random complete grids). */
  rng?: RNG;
}

/**
 * Count solutions of `board` up to `cap` (default 2). Givens that conflict
 * yield zero solutions. Non-mutating.
 */
export function countSolutions(board: Board, opts: CountOptions = {}): CountResult {
  const cap = opts.cap ?? 2;
  const maxNodes = opts.maxNodes ?? Number.POSITIVE_INFINITY;
  const rng = opts.rng;
  const g = board.slice();
  // used[u] = digits placed in unit u.
  const used = new Int32Array(27);
  for (let i = 0; i < CELLS; i++) {
    const v = g[i];
    if (v === 0) continue;
    const bit = digitBit(v);
    for (const u of CELL_UNITS[i]) {
      if (used[u] & bit) return { count: 0, complete: true, nodes: 0, firstSolution: null };
      used[u] |= bit;
    }
  }

  let count = 0;
  let nodes = 0;
  let aborted = false;
  let first: MutableBoard | null = null;
  const vals = new Array<number>(9);

  const rec = (): boolean => {
    // Pick the empty cell with the fewest candidates (stable: lowest index on ties).
    let best = -1;
    let bestMask = 0;
    let bestCount = 10;
    for (let i = 0; i < CELLS; i++) {
      if (g[i] !== 0) continue;
      const [r, c, b] = CELL_UNITS[i];
      const m = ~(used[r] | used[c] | used[b]) & FULL_MASK;
      const k = popcount(m);
      if (k < bestCount) {
        bestCount = k;
        best = i;
        bestMask = m;
        if (k <= 1) break;
      }
    }
    if (best === -1) {
      count++;
      if (!first) first = g.slice();
      return count >= cap;
    }
    if (bestMask === 0) return false;

    let n = 0;
    for (let d = 1; d <= 9; d++) if (bestMask & digitBit(d)) vals[n++] = d;
    const order = vals.slice(0, n);
    if (rng) {
      for (let k = order.length - 1; k > 0; k--) {
        const j = Math.floor(rng() * (k + 1));
        const t = order[k];
        order[k] = order[j];
        order[j] = t;
      }
    }
    const [r, c, b] = CELL_UNITS[best];
    for (const d of order) {
      if (++nodes > maxNodes) {
        aborted = true;
        return true;
      }
      const bit = digitBit(d);
      g[best] = d;
      used[r] |= bit;
      used[c] |= bit;
      used[b] |= bit;
      const stop = rec();
      g[best] = 0;
      used[r] &= ~bit;
      used[c] &= ~bit;
      used[b] &= ~bit;
      if (stop) return true;
    }
    return false;
  };

  rec();
  return { count, complete: !aborted, nodes, firstSolution: first };
}

/** Uniqueness status of a puzzle under an optional node budget. */
export type UniquenessStatus = 'unique' | 'multiple' | 'unsolvable' | 'unknown';

export function uniqueness(board: Board, maxNodes?: number): UniquenessStatus {
  const r = countSolutions(board, { cap: 2, maxNodes });
  if (!r.complete) return 'unknown';
  if (r.count === 0) return 'unsolvable';
  return r.count === 1 ? 'unique' : 'multiple';
}

/** The first solution in deterministic search order, or null. */
export function solveBoard(board: Board, maxNodes?: number): MutableBoard | null {
  const r = countSolutions(board, { cap: 1, maxNodes });
  return r.firstSolution;
}

/** A uniformly shuffled-order complete grid built from an empty board. */
export function randomCompleteGrid(rng: RNG): MutableBoard {
  const r = countSolutions(new Array<number>(CELLS).fill(0), { cap: 1, rng });
  if (!r.firstSolution) throw new Error('Unreachable: empty board has solutions.');
  return r.firstSolution;
}

/**
 * Per-cell union of digits appearing in any solution, computed by exhaustive
 * enumeration up to `maxSolutions`. Used as the soundness oracle for deductions:
 * a sound elimination never removes a digit that appears in this set.
 */
export function solutionDigitUnion(
  board: Board,
  maxSolutions = 64,
): { union: number[]; solutions: number; complete: boolean } {
  const union = new Array<number>(CELLS).fill(0);
  const g = board.slice();
  let solutions = 0;
  let complete = true;
  const recurse = (): boolean => {
    let best = -1;
    let bestMask = 0;
    let bestCount = 10;
    for (let i = 0; i < CELLS; i++) {
      if (g[i] !== 0) continue;
      let used = 0;
      for (const u of CELL_UNITS[i]) used |= unitUsed(g, u);
      const m = ~used & FULL_MASK;
      const k = popcount(m);
      if (k < bestCount) {
        bestCount = k;
        best = i;
        bestMask = m;
      }
    }
    if (best === -1) {
      solutions++;
      for (let i = 0; i < CELLS; i++) union[i] |= digitBit(g[i]);
      if (solutions >= maxSolutions) {
        complete = false;
        return true;
      }
      return false;
    }
    for (let d = 1; d <= 9; d++) {
      if (!(bestMask & digitBit(d))) continue;
      g[best] = d;
      if (recurse()) return true;
      g[best] = 0;
    }
    return false;
  };
  recurse();
  return { union, solutions, complete };
}

function unitUsed(g: number[], u: number): number {
  let m = 0;
  for (const c of UNITS[u].cells) if (g[c]) m |= digitBit(g[c]);
  return m;
}
