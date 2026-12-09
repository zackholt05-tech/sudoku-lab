/**
 * Candidate information measures (`info-1`) for the Information module.
 *
 * For an open cell i with local legal candidates C_i (digits not already in
 * its row, column or box): k_i = |C_i| and h_i = log2 k_i bits, the entropy of
 * a uniform distribution over C_i. Resolved cells (a placed digit that does
 * not conflict) have h_i = 0 and do not count toward Σk. An open cell with
 * k_i = 0 is a contradiction and has no h_i at all, never 0.
 *
 * U = Σ h_i is a marginal candidate-uncertainty proxy. It ignores the
 * dependencies between cells, so it is not the entropy of the solution (a
 * unique puzzle has exactly one completion however large U is). Any
 * contradiction, or a board with no valid completion, makes the aggregate
 * meaningless; the validity result says why, and callers must not present U
 * for such states.
 */

import { type CandidateState, checkState, stateFromBoard } from '../deductions/state';
import { solveLogically } from '../deductions/engine';
import type { TechniqueId } from '../deductions/types';
import { type Board, PEERS, UNITS, type Unit, cellLabel, conflictCells, digitBit, legalMasks, popcount } from '../sudoku/core';
import { countSolutions } from '../sudoku/solve';

export const INFORMATION_VERSION = 'info-1';
/** Largest local uncertainty of one cell: log2 9 ≈ 3.17 bits. */
export const H_MAX = Math.log2(9);

/**
 * given/placed: resolved digit; open: empty with k ≥ 1; conflict: a placed or
 * given digit duplicated in a unit; dead: empty cell with no candidate.
 */
export type CellStatus = 'given' | 'placed' | 'open' | 'conflict' | 'dead';

export interface CellInfo {
  cell: number;
  status: CellStatus;
  value: number;
  /** Candidate mask the measures were computed from (0 for resolved cells). */
  mask: number;
  /** Candidate count for open and dead cells; null for resolved or conflicting cells. */
  k: number | null;
  /** Bits: log2 k for open cells, 0 for resolved cells, null for conflict and dead cells. */
  h: number | null;
}

export interface InfoTotals {
  /** Open cells (not resolved, including contradictory empty cells). */
  unresolved: number;
  /** Σ k over open cells. */
  sumK: number;
  /** Σ h over open cells, in bits. */
  U: number;
  /** U / unresolved; null when nothing is unresolved. */
  meanH: number | null;
}

export interface UnitInfo extends InfoTotals {
  unit: Unit;
}

export type Validity =
  | { status: 'valid' }
  | { status: 'solved' }
  | { status: 'contradiction'; reason: string; cells: number[] }
  | { status: 'no-completion'; reason: string }
  | { status: 'unverified'; reason: string };

/** Whether totals may be read as meaningful for a state. */
export const interpretable = (v: Validity): boolean => v.status === 'valid' || v.status === 'solved';

export interface Measured {
  cells: CellInfo[];
  totals: InfoTotals;
  units: UnitInfo[];
}

const isOpen = (c: CellInfo) => c.status === 'open' || c.status === 'dead';

function totalsOf(cells: readonly CellInfo[]): InfoTotals {
  let unresolved = 0;
  let sumK = 0;
  let U = 0;
  for (const c of cells) {
    if (!isOpen(c)) continue;
    unresolved++;
    sumK += c.k ?? 0;
    U += c.h ?? 0;
  }
  return { unresolved, sumK, U, meanH: unresolved ? U / unresolved : null };
}

/**
 * Measure a board against candidate masks (local legal candidates, or a
 * proof-reduced candidate state). Masks of resolved cells are ignored.
 */
export function measureCandidates(values: Board, masks: readonly number[], givens?: Board): Measured {
  const conflicts = conflictCells(values);
  const cells: CellInfo[] = values.map((v, i) => {
    if (v) {
      if (conflicts.has(i)) return { cell: i, status: 'conflict', value: v, mask: 0, k: null, h: null };
      return { cell: i, status: givens?.[i] ? 'given' : 'placed', value: v, mask: 0, k: null, h: 0 };
    }
    const k = popcount(masks[i]);
    return k === 0
      ? { cell: i, status: 'dead', value: 0, mask: 0, k: 0, h: null }
      : { cell: i, status: 'open', value: 0, mask: masks[i], k, h: Math.log2(k) };
  });
  return {
    cells,
    totals: totalsOf(cells),
    units: UNITS.map((unit) => ({ unit, ...totalsOf(unit.cells.map((c) => cells[c])) })),
  };
}

/**
 * Validity of a board for information and proof displays. With a verified
 * solution of a uniquely solvable puzzle, a completion exists exactly when
 * every placed digit agrees with it; otherwise a bounded exact search decides.
 */
export function boardValidity(values: Board, solution?: Board | null, maxNodes = 300_000): Validity {
  const check = checkState(stateFromBoard(values));
  if (check.status === 'contradiction') return { status: 'contradiction', reason: check.reason ?? 'The board is contradictory.', cells: check.cells ?? [] };
  if (check.status === 'solved') {
    if (solution && values.some((v, i) => v !== solution[i])) {
      return { status: 'no-completion', reason: 'The grid is full but differs from the verified solution.' };
    }
    return { status: 'solved' };
  }
  if (solution) {
    return values.some((v, i) => v !== 0 && v !== solution[i])
      ? { status: 'no-completion', reason: 'No valid completion exists from these digits: at least one placed digit is incorrect.' }
      : { status: 'valid' };
  }
  const r = countSolutions(values, { cap: 1, maxNodes });
  if (!r.complete) return { status: 'unverified', reason: 'Completability could not be verified within the search limit.' };
  return r.count > 0 ? { status: 'valid' } : { status: 'no-completion', reason: 'No valid completion exists from these digits.' };
}

export interface InformationResult extends Measured {
  version: typeof INFORMATION_VERSION;
  validity: Validity;
}

/** Local legal-candidate measures of a board, with its validity. */
export function informationFor(values: Board, opts: { givens?: Board; solution?: Board | null; maxNodes?: number } = {}): InformationResult {
  return {
    version: INFORMATION_VERSION,
    validity: boardValidity(values, opts.solution, opts.maxNodes),
    ...measureCandidates(values, legalMasks(values), opts.givens),
  };
}

export interface LogicalCandidates {
  /** Per-cell candidates after applying supported deductions to a fixpoint (0 for resolved cells). */
  masks: number[];
  steps: number;
  /** Whether the logical solve resolved every cell. */
  solved: boolean;
  techniqueCounts: Partial<Record<TechniqueId, number>>;
}

/**
 * Proof-reduced candidates: start from local legal candidates and apply the
 * deduction engine's supported techniques (canonical order) until no rule
 * applies. A cell the logic places keeps exactly that digit. Only call for a
 * valid state: on a board without completions the result would be vacuous.
 */
export function logicalCandidates(values: Board, maxSteps = 2000): LogicalCandidates {
  const r = solveLogically(values, { skipHash: true, maxSteps });
  const masks = values.map((v, i) => (v ? 0 : r.state.values[i] ? digitBit(r.state.values[i]) : r.state.masks[i]));
  const techniqueCounts: Partial<Record<TechniqueId, number>> = {};
  for (const s of r.steps) techniqueCounts[s.technique] = (techniqueCounts[s.technique] ?? 0) + 1;
  return { masks, steps: r.steps.length, solved: r.status === 'solved', techniqueCounts };
}

/** Candidate masks of a deduction-engine state (placed cells resolved). */
export function stateMasks(st: CandidateState): number[] {
  return st.values.map((v, i) => (v ? 0 : st.masks[i]));
}

/**
 * Shannon entropy in bits of a distribution over digits, with 0·log 0 = 0.
 * Rejects negative entries and totals that are not 1 (within 1e-6).
 */
export function entropyBits(p: readonly number[]): number {
  let total = 0;
  let h = 0;
  for (const x of p) {
    if (!(x >= 0)) throw new RangeError('Probabilities must be non-negative numbers.');
    total += x;
    if (x > 0) h -= x * Math.log2(x);
  }
  if (Math.abs(total - 1) > 1e-6) throw new RangeError(`Probabilities must sum to 1 (got ${total}).`);
  return h;
}

/** Plain-language description of one cell for labels and the inspector. */
export function describeCell(c: CellInfo): string {
  const at = cellLabel(c.cell);
  switch (c.status) {
    case 'given':
      return `${at}, given ${c.value}, resolved`;
    case 'placed':
      return `${at}, placed ${c.value}, resolved`;
    case 'conflict':
      return `${at}, ${c.value} conflicts with a peer`;
    case 'dead':
      return `${at}, empty with no legal candidate (contradiction)`;
    case 'open':
      return `${at}, ${c.k} candidate${c.k === 1 ? '' : 's'}, ${c.h!.toFixed(2)} bits`;
  }
}

/** Peers of a cell holding a digit (for the inspector). */
export const placedPeers = (values: Board, cell: number): { cell: number; value: number }[] =>
  PEERS[cell].filter((p) => values[p]).map((p) => ({ cell: p, value: values[p] }));

