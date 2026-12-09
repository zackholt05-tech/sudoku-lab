/**
 * Canonical 9×9 Sudoku geometry and candidate-mask primitives.
 *
 * Conventions shared by every module (engine, workers, UI, research):
 * - A board is a flat, row-major array of 81 integers: 0 = empty, 1..9 = digit.
 * - Cell indices are zero-based (0..80); the UI shows one-based `R{r}C{c}`.
 * - Candidate masks use bit 0 for digit 1 … bit 8 for digit 9 (full = 0x1ff).
 *
 * Everything here is pure and allocation-light; tables are precomputed once.
 */

export const SIZE = 9;
export const CELLS = 81;
export const DIGITS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;
export const FULL_MASK = 0x1ff;

/** A board snapshot: 81 values, 0 = empty. Treat as immutable outside reducers. */
export type Board = readonly number[];
export type MutableBoard = number[];

export const rowOf = (i: number): number => (i / 9) | 0;
export const colOf = (i: number): number => i % 9;
export const boxOf = (i: number): number => ((rowOf(i) / 3) | 0) * 3 + ((colOf(i) / 3) | 0);
export const cellAt = (row: number, col: number): number => row * 9 + col;

/** One-based coordinate label used throughout the UI, e.g. `R4C7`. */
export const cellLabel = (i: number): string => `R${rowOf(i) + 1}C${colOf(i) + 1}`;

export type UnitKind = 'row' | 'col' | 'box';

export interface Unit {
  /** 0..26: rows 0–8, columns 9–17, boxes 18–26. */
  id: number;
  kind: UnitKind;
  /** Index within its family (0..8). */
  index: number;
  cells: readonly number[];
}

function buildUnits(): Unit[] {
  const units: Unit[] = [];
  for (let r = 0; r < 9; r++) {
    units.push({ id: r, kind: 'row', index: r, cells: DIGITS.map((_, c) => cellAt(r, c)) });
  }
  for (let c = 0; c < 9; c++) {
    units.push({ id: 9 + c, kind: 'col', index: c, cells: DIGITS.map((_, r) => cellAt(r, c)) });
  }
  for (let b = 0; b < 9; b++) {
    const r0 = ((b / 3) | 0) * 3;
    const c0 = (b % 3) * 3;
    const cells: number[] = [];
    for (let dr = 0; dr < 3; dr++) for (let dc = 0; dc < 3; dc++) cells.push(cellAt(r0 + dr, c0 + dc));
    units.push({ id: 18 + b, kind: 'box', index: b, cells });
  }
  return units;
}

/** All 27 units in fixed order: rows, columns, boxes. */
export const UNITS: readonly Unit[] = buildUnits();
export const ROWS: readonly (readonly number[])[] = UNITS.slice(0, 9).map((u) => u.cells);
export const COLS: readonly (readonly number[])[] = UNITS.slice(9, 18).map((u) => u.cells);
export const BOXES: readonly (readonly number[])[] = UNITS.slice(18, 27).map((u) => u.cells);

/** For each cell, the ids of its [row, col, box] units. */
export const CELL_UNITS: readonly (readonly [number, number, number])[] = Array.from(
  { length: CELLS },
  (_, i) => [rowOf(i), 9 + colOf(i), 18 + boxOf(i)] as const,
);

/** For each cell, its 20 unique peers in ascending order. */
export const PEERS: readonly (readonly number[])[] = Array.from({ length: CELLS }, (_, i) => {
  const set = new Set<number>();
  for (const u of CELL_UNITS[i]) for (const c of UNITS[u].cells) if (c !== i) set.add(c);
  return [...set].sort((a, b) => a - b);
});

/** Bit flags describing why two cells are peers (they may share several units). */
export const REL_ROW = 1;
export const REL_COL = 2;
export const REL_BOX = 4;

export interface PeerEdge {
  a: number;
  b: number;
  /** Bitwise OR of REL_ROW / REL_COL / REL_BOX. */
  relations: number;
}

/** The 810 unique undirected constraint-graph edges (a < b), with relation types. */
export const PEER_EDGES: readonly PeerEdge[] = (() => {
  const edges: PeerEdge[] = [];
  for (let a = 0; a < CELLS; a++) {
    for (const b of PEERS[a]) {
      if (b <= a) continue;
      let relations = 0;
      if (rowOf(a) === rowOf(b)) relations |= REL_ROW;
      if (colOf(a) === colOf(b)) relations |= REL_COL;
      if (boxOf(a) === boxOf(b)) relations |= REL_BOX;
      edges.push({ a, b, relations });
    }
  }
  return edges;
})();

// ---------------------------------------------------------------- masks

export const digitBit = (d: number): number => 1 << (d - 1);
export const hasDigit = (mask: number, d: number): boolean => (mask & digitBit(d)) !== 0;

const POPCOUNT = new Uint8Array(512);
for (let m = 1; m < 512; m++) POPCOUNT[m] = POPCOUNT[m >> 1] + (m & 1);

/** Number of candidate digits in a 9-bit mask. */
export const popcount = (mask: number): number => POPCOUNT[mask & FULL_MASK];

/** Digits present in a mask, ascending. */
export function maskDigits(mask: number): number[] {
  const out: number[] = [];
  for (let d = 1; d <= 9; d++) if (mask & digitBit(d)) out.push(d);
  return out;
}

export function digitsMask(digits: Iterable<number>): number {
  let m = 0;
  for (const d of digits) m |= digitBit(d);
  return m;
}

/** The single digit of a one-bit mask, or 0 if the mask is not a singleton. */
export function singleDigit(mask: number): number {
  if (popcount(mask) !== 1) return 0;
  return 31 - Math.clz32(mask) + 1;
}

// ---------------------------------------------------------------- boards

export const emptyBoard = (): MutableBoard => new Array<number>(CELLS).fill(0);

/** Mask of digits already used by the peers of cell `i`. */
export function usedByPeers(board: Board, i: number): number {
  let used = 0;
  for (const p of PEERS[i]) {
    const v = board[p];
    if (v) used |= digitBit(v);
  }
  return used;
}

/**
 * Local legal candidates of cell `i` under row/column/box constraints only.
 * Filled cells return 0. An empty cell returning 0 is a contradiction.
 */
export function legalMask(board: Board, i: number): number {
  if (board[i] !== 0) return 0;
  return ~usedByPeers(board, i) & FULL_MASK;
}

/** Legal-candidate masks for all 81 cells (0 for filled cells). */
export function legalMasks(board: Board): number[] {
  const out = new Array<number>(CELLS);
  for (let i = 0; i < CELLS; i++) out[i] = legalMask(board, i);
  return out;
}

/** Cells whose value duplicates a peer's value (both cells are reported). */
export function conflictCells(board: Board): Set<number> {
  const set = new Set<number>();
  for (const e of PEER_EDGES) {
    const v = board[e.a];
    if (v !== 0 && v === board[e.b]) {
      set.add(e.a);
      set.add(e.b);
    }
  }
  return set;
}

export function hasConflicts(board: Board): boolean {
  for (const e of PEER_EDGES) {
    const v = board[e.a];
    if (v !== 0 && v === board[e.b]) return true;
  }
  return false;
}

/** Empty cells with no legal candidate (each one makes the state contradictory). */
export function deadCells(board: Board): number[] {
  const out: number[] = [];
  for (let i = 0; i < CELLS; i++) if (board[i] === 0 && legalMask(board, i) === 0) out.push(i);
  return out;
}

export function isFilled(board: Board): boolean {
  for (let i = 0; i < CELLS; i++) if (board[i] === 0) return false;
  return true;
}

export function countFilled(board: Board): number {
  let n = 0;
  for (let i = 0; i < CELLS; i++) if (board[i] !== 0) n++;
  return n;
}

/** True when `board` is a complete grid satisfying every row/column/box constraint. */
export function isSolvedBoard(board: Board): boolean {
  return board.length === CELLS && isFilled(board) && !hasConflicts(board);
}

/** True when `board` is solved and agrees with every given in `givens`. */
export function isValidSolution(board: Board, givens: Board): boolean {
  if (!isSolvedBoard(board)) return false;
  for (let i = 0; i < CELLS; i++) if (givens[i] !== 0 && givens[i] !== board[i]) return false;
  return true;
}

/** Canonical 81-character encoding, '0' for empty cells. */
export function encodeBoard(board: Board): string {
  let s = '';
  for (let i = 0; i < CELLS; i++) s += String(board[i]);
  return s;
}

/** Decode a canonical 81-character board. Throws on malformed input (use parsePuzzle for user text). */
export function decodeBoard(s: string): MutableBoard {
  if (!/^[0-9]{81}$/.test(s)) throw new Error('Board encoding must be 81 digits 0-9.');
  return Array.from(s, (ch) => ch.charCodeAt(0) - 48);
}
