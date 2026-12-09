/**
 * Deterministic deduction engine: next-move selection, exhaustive enumeration
 * of available deductions, logical solving with a step trace, and hint chains.
 *
 * Contradictory states produce no deductions; callers receive the reason
 * instead, so advice is never derived from an impossible board.
 */

import { type Board, countFilled } from '../sudoku/core';
import { countSolutions } from '../sudoku/solve';
import { FINDERS, type Finding } from './techniques';
import {
  type CandidateState,
  checkState,
  cloneState,
  eliminate,
  placeDigit,
  stateFromBoard,
  stateHash,
} from './state';
import type { Deduction, StateCheck, TechniqueId } from './types';

export const ENGINE_VERSION = 'deduce-1';

export interface DeduceOptions {
  /** Restrict to these techniques (default: all, in canonical order). */
  techniques?: readonly TechniqueId[];
  /** Skip computing state hashes (hot loops such as generation). */
  skipHash?: boolean;
}

function toDeduction(id: TechniqueId, f: Finding, hash: string): Deduction {
  return {
    technique: id,
    stateHash: hash,
    placements: f.placements,
    eliminations: f.eliminations,
    cells: f.cells,
    units: f.units,
    digits: f.digits,
    explanation: f.explanation,
  };
}

const activeFinders = (opts?: DeduceOptions) =>
  opts?.techniques ? FINDERS.filter((f) => opts.techniques!.includes(f.id)) : FINDERS;

/** The first deduction in canonical technique order, or null when stalled. Assumes a valid state. */
export function nextDeduction(st: CandidateState, opts?: DeduceOptions): Deduction | null {
  const hash = opts?.skipHash ? '' : stateHash(st);
  for (const { id, find } of activeFinders(opts)) {
    let found: Finding | null = null;
    find(st, (f) => {
      found = f;
      return true;
    });
    if (found) return toDeduction(id, found, hash);
  }
  return null;
}

/**
 * Every deduction available in `st` (not chained), in deterministic order:
 * technique order, then each finder's scan order. Identical effects found by
 * different patterns of the same technique are reported once.
 */
export function enumerateDeductions(
  st: CandidateState,
  opts?: DeduceOptions & { maxTotal?: number },
): Deduction[] {
  const hash = opts?.skipHash ? '' : stateHash(st);
  const out: Deduction[] = [];
  const max = opts?.maxTotal ?? 500;
  for (const { id, find } of activeFinders(opts)) {
    const effects = new Set<string>();
    find(st, (f) => {
      const key = [
        ...f.placements.map((p) => `p${p.cell}=${p.digit}`),
        ...f.eliminations.map((e) => `e${e.cell}-${e.digit}`),
      ]
        .sort()
        .join('|');
      if (!effects.has(key)) {
        effects.add(key);
        out.push(toDeduction(id, f, hash));
      }
      return out.length >= max;
    });
    if (out.length >= max) break;
  }
  return out;
}

/** Apply a deduction to a state (mutating). */
export function applyDeduction(st: CandidateState, d: Deduction): void {
  for (const p of d.placements) placeDigit(st, p.cell, p.digit);
  eliminate(st, d.eliminations);
}

export type LogicalStatus = 'solved' | 'stalled' | 'contradiction';

export interface LogicalSolveResult {
  status: LogicalStatus;
  steps: Deduction[];
  state: CandidateState;
  check: StateCheck;
}

/**
 * Solve with logic only, never guessing. Stops when solved, when no supported
 * technique applies (stalled), or when the state is contradictory.
 */
export function solveLogically(
  input: Board | CandidateState,
  opts: DeduceOptions & { maxSteps?: number } = {},
): LogicalSolveResult {
  const st = Array.isArray(input) ? stateFromBoard(input as Board) : cloneState(input as CandidateState);
  const steps: Deduction[] = [];
  const maxSteps = opts.maxSteps ?? 2000;
  for (;;) {
    const check = checkState(st);
    if (check.status !== 'valid') return { status: check.status, steps, state: st, check };
    if (steps.length >= maxSteps) return { status: 'stalled', steps, state: st, check };
    const d = nextDeduction(st, opts);
    if (!d) return { status: 'stalled', steps, state: st, check };
    applyDeduction(st, d);
    steps.push(d);
  }
}

export interface BoardAnalysis {
  check: StateCheck;
  /**
   * Whether at least one completion exists. `null` when the bounded check could
   * not decide. Only meaningful when `check.status === 'valid'`.
   */
  completable: boolean | null;
}

/** Validity guard for advice: structural check plus a bounded completability check. */
export function analyzeBoard(board: Board, maxNodes = 200_000): BoardAnalysis {
  const check = checkState(stateFromBoard(board));
  if (check.status !== 'valid') return { check, completable: check.status === 'solved' };
  const r = countSolutions(board, { cap: 1, maxNodes });
  return { check, completable: r.complete ? r.count > 0 : null };
}

export type HintResult =
  | { kind: 'chain'; chain: Deduction[] }
  | { kind: 'stalled'; reason: string }
  | { kind: 'invalid'; reason: string; cells: number[] }
  | { kind: 'solved' };

/**
 * A placement hint for the player's current values: the deductions (from legal
 * candidates) leading to the next forced placement. Eliminations along the way
 * are included as supporting evidence. Requires a completable state.
 */
export function hintChain(board: Board, opts: DeduceOptions & { maxChain?: number } = {}): HintResult {
  const analysis = analyzeBoard(board);
  if (analysis.check.status === 'solved') return { kind: 'solved' };
  if (analysis.check.status === 'contradiction') {
    return { kind: 'invalid', reason: analysis.check.reason ?? 'The board is contradictory.', cells: analysis.check.cells ?? [] };
  }
  if (analysis.completable === false) {
    return {
      kind: 'invalid',
      reason: 'No valid completion exists from the current digits; at least one placed digit is incorrect.',
      cells: [],
    };
  }
  const st = stateFromBoard(board);
  const chain: Deduction[] = [];
  const maxChain = opts.maxChain ?? 80;
  while (chain.length < maxChain) {
    const d = nextDeduction(st, opts);
    if (!d) break;
    chain.push(d);
    if (d.placements.length) return { kind: 'chain', chain };
    applyDeduction(st, d);
    if (checkState(st).status !== 'valid') break;
  }
  return {
    kind: 'stalled',
    reason: `No supported technique produces a placement from this position (${81 - countFilled(board)} cells open).`,
  };
}
