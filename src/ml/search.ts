/**
 * Neural-guided exact search (`guided-1`): depth-first backtracking with MRV
 * variable order and forward checking, where only the value order changes.
 *
 * - ascending: digits 1-9;
 * - lcv: least constraining value first (fewest unassigned peers that still
 *   have the digit), ties by digit;
 * - model: a model's masked probabilities for the selected cell, most
 *   probable first, ties by digit.
 *
 * With ascending or LCV order this is the same search as the Laboratory's
 * MRV + forward-checking solver (csp-1 with stable ties): same cell choice,
 * same value trials, same node and backtrack counts (checked in tests). The
 * model only reorders the legal digits of the chosen cell; it never removes
 * one, so the search stays complete and every solution is checked by the
 * classical validator.
 *
 * The model is called at every decision with two or more options (forced
 * cells need no ordering) on the current board, with no cache. If a call
 * fails, the search falls back to ascending order for the rest of the run
 * and says so. Model time is measured separately from search time.
 */

import { type Board, CELLS, CELL_UNITS, FULL_MASK, PEERS, isSolvedBoard, popcount } from '@/domain/sudoku/core';

export const GUIDED_VERSION = 'guided-1';

export type ValueOrder = 'ascending' | 'lcv' | 'model';

/** Returns, for the given board, 81 × 9 scores where higher means try sooner (probabilities or logits). */
export type Scorer = (board: Board) => Promise<ArrayLike<number>>;

export interface SearchBudget {
  maxNodes: number;
  maxMs: number;
}

export interface SearchResult {
  order: ValueOrder;
  status: 'solved' | 'unsatisfiable' | 'budget' | 'cancelled';
  solution: number[] | null;
  /** Assignments made (each tried digit that passed the legality check). */
  nodes: number;
  valueTrials: number;
  backtracks: number;
  /** Tried digits that emptied a peer's domain (forward-checking wipe-outs). */
  contradictions: number;
  maxDepth: number;
  /** Decision points: cells chosen by MRV. */
  decisions: number;
  /** Decisions with two or more options, i.e. where the value order matters. */
  branchingDecisions: number;
  modelCalls: number;
  modelMs: number;
  /** Total wall time, model calls included. */
  totalMs: number;
  /** True when a model call failed and the run continued in ascending order. */
  fallback: boolean;
  fallbackReason?: string;
}

const bit = (v: number) => 1 << (v - 1);

/** Run the search. `scorer` is required for the model order and ignored otherwise. */
export async function guidedSearch(
  givens: Board,
  order: ValueOrder,
  opts: { scorer?: Scorer; budget?: SearchBudget; now?: () => number; cancelled?: () => boolean } = {},
): Promise<SearchResult> {
  const now = opts.now ?? (() => performance.now());
  const budget = opts.budget ?? { maxNodes: 1_000_000, maxMs: 10_000 };
  const t0 = now();
  const values = Uint8Array.from(givens);
  const used = new Int32Array(27);
  for (let i = 0; i < CELLS; i++) if (values[i]) for (const u of CELL_UNITS[i]) used[u] |= bit(values[i]);
  const legal = (i: number) => ~(used[CELL_UNITS[i][0]] | used[CELL_UNITS[i][1]] | used[CELL_UNITS[i][2]]) & FULL_MASK;
  const domains = new Uint16Array(CELLS);
  for (let i = 0; i < CELLS; i++) domains[i] = values[i] ? 0 : legal(i);
  const trailCell: number[] = [];
  const trailBit: number[] = [];

  const r: SearchResult = {
    order,
    status: 'unsatisfiable',
    solution: null,
    nodes: 0,
    valueTrials: 0,
    backtracks: 0,
    contradictions: 0,
    maxDepth: 0,
    decisions: 0,
    branchingDecisions: 0,
    modelCalls: 0,
    modelMs: 0,
    totalMs: 0,
    fallback: false,
  };
  let useModel = order === 'model';
  if (useModel && !opts.scorer) {
    useModel = false;
    r.fallback = true;
    r.fallbackReason = 'No model was available.';
  }

  const pickCell = (): number => {
    let best = -1;
    let bestCount = 10;
    for (let i = 0; i < CELLS; i++) {
      if (values[i]) continue;
      const k = popcount(domains[i]);
      if (k === 0) return i;
      if (k < bestCount) {
        best = i;
        bestCount = k;
      }
    }
    return best;
  };

  const lcvOrder = (cell: number, digits: number[]): number[] => {
    const key = (v: number) => {
      let n = 0;
      for (const p of PEERS[cell]) if (!values[p] && domains[p] & bit(v)) n++;
      return n * 16 + v;
    };
    return digits.map((v) => [key(v), v]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  };

  const modelOrder = async (cell: number, digits: number[]): Promise<number[]> => {
    const m0 = now();
    try {
      const scores = await opts.scorer!(Array.from(values));
      r.modelCalls++;
      r.modelMs += now() - m0;
      return digits.map((v) => [scores[cell * 9 + v - 1], v]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map((x) => x[1]);
    } catch (err) {
      r.modelMs += now() - m0;
      useModel = false;
      r.fallback = true;
      r.fallbackReason = err instanceof Error ? err.message : String(err);
      return digits;
    }
  };

  const outOfBudget = () => {
    if (opts.cancelled?.()) {
      r.status = 'cancelled';
      return true;
    }
    if (r.nodes >= budget.maxNodes || now() - t0 > budget.maxMs) {
      r.status = 'budget';
      return true;
    }
    return false;
  };

  /** Returns true when the search should stop (solved or out of budget). */
  const solve = async (depth: number): Promise<boolean> => {
    const cell = pickCell();
    if (cell < 0) {
      r.solution = Array.from(values);
      r.status = isSolvedBoard(r.solution) ? 'solved' : 'unsatisfiable';
      return true;
    }
    r.decisions++;
    if (depth + 1 > r.maxDepth) r.maxDepth = depth + 1;
    let digits: number[] = [];
    for (let v = 1; v <= 9; v++) if (domains[cell] & bit(v)) digits.push(v);
    if (digits.length >= 2) {
      r.branchingDecisions++;
      if (order === 'lcv') digits = lcvOrder(cell, digits);
      else if (useModel) digits = await modelOrder(cell, digits);
    }
    for (const v of digits) {
      if (outOfBudget()) return true;
      r.valueTrials++;
      values[cell] = v;
      for (const u of CELL_UNITS[cell]) used[u] |= bit(v);
      r.nodes++;
      const mark = trailCell.length;
      let wiped = false;
      for (const p of PEERS[cell]) {
        if (values[p] || !(domains[p] & bit(v))) continue;
        domains[p] &= ~bit(v);
        trailCell.push(p);
        trailBit.push(bit(v));
        if (!domains[p]) {
          wiped = true;
          break;
        }
      }
      if (wiped) r.contradictions++;
      else if (await solve(depth + 1)) return true;
      while (trailCell.length > mark) domains[trailCell.pop()!] |= trailBit.pop()!;
      values[cell] = 0;
      for (const u of CELL_UNITS[cell]) used[u] &= ~bit(v);
    }
    r.backtracks++;
    return false;
  };

  await solve(0);
  r.totalMs = now() - t0;
  return r;
}
