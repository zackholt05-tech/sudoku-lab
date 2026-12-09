/**
 * Candidate state for logical deduction: placed values plus per-cell candidate
 * masks that may already include proven eliminations.
 *
 * The state starts from local legal candidates (row/column/box constraints) and
 * only ever shrinks through sound deductions. It never consults a solution.
 */

import {
  CELLS,
  PEERS,
  UNITS,
  type Board,
  cellLabel,
  conflictCells,
  digitBit,
  legalMask,
} from '../sudoku/core';
import { hashSeed } from '../sudoku/rng';
import type { CellDigit, StateCheck } from './types';

export interface CandidateState {
  values: number[];
  masks: number[];
}

/** Build a state from a board using local legal candidates. */
export function stateFromBoard(board: Board): CandidateState {
  const values = board.slice();
  const masks = new Array<number>(CELLS);
  for (let i = 0; i < CELLS; i++) masks[i] = legalMask(board, i);
  return { values, masks };
}

export function cloneState(st: CandidateState): CandidateState {
  return { values: st.values.slice(), masks: st.masks.slice() };
}

/** Place a digit and remove it from peers' candidates (mutating). */
export function placeDigit(st: CandidateState, cell: number, digit: number): void {
  st.values[cell] = digit;
  st.masks[cell] = 0;
  const bit = digitBit(digit);
  for (const p of PEERS[cell]) st.masks[p] &= ~bit;
}

export function eliminate(st: CandidateState, items: readonly CellDigit[]): void {
  for (const e of items) st.masks[e.cell] &= ~digitBit(e.digit);
}

/**
 * Detect states where logical advice would be vacuous: duplicate values, an
 * empty cell with no candidates, or a unit where an unplaced digit has no cell.
 */
export function checkState(st: CandidateState): StateCheck {
  const dup = conflictCells(st.values);
  if (dup.size) {
    const cells = [...dup].sort((a, b) => a - b);
    return { status: 'contradiction', reason: `Duplicate digits at ${cells.map(cellLabel).join(', ')}.`, cells };
  }
  let empty = 0;
  for (let i = 0; i < CELLS; i++) {
    if (st.values[i] !== 0) continue;
    empty++;
    if (st.masks[i] === 0) {
      return { status: 'contradiction', reason: `${cellLabel(i)} has no remaining candidate.`, cells: [i] };
    }
  }
  if (empty === 0) return { status: 'solved' };
  for (const u of UNITS) {
    let placed = 0;
    let possible = 0;
    for (const c of u.cells) {
      if (st.values[c]) placed |= digitBit(st.values[c]);
      else possible |= st.masks[c];
    }
    const missing = ~(placed | possible) & 0x1ff;
    if (missing) {
      const d = 31 - Math.clz32(missing) + 1;
      return {
        status: 'contradiction',
        reason: `Digit ${d} has no possible cell in ${u.kind} ${u.index + 1}.`,
        cells: [...u.cells],
      };
    }
  }
  return { status: 'valid' };
}

/**
 * Stable 64-bit-ish hash (two FNV-1a lanes) of values and masks. Identifies the
 * exact state a deduction or cached analysis belongs to.
 */
export function stateHash(st: CandidateState): string {
  let s = '';
  // Fixed two characters per cell: '#d' for a placed digit, base-36 mask otherwise.
  for (let i = 0; i < CELLS; i++) s += st.values[i] ? `#${st.values[i]}` : st.masks[i].toString(36).padStart(2, '0');
  const a = hashSeed(s);
  const b = hashSeed(`${s.length}:${s}`);
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}
