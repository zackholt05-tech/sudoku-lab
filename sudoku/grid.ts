import type { Grid } from './types';

export const SIZE = 9;
export const CELLS = 81;

export const rowOf = (i: number) => Math.floor(i / 9);
export const colOf = (i: number) => i % 9;
export const boxOf = (i: number) => Math.floor(rowOf(i) / 3) * 3 + Math.floor(colOf(i) / 3);

// Precomputed units (row/col/box → cell indices) and per-cell peer lists.
export const ROWS: number[][] = Array.from({ length: 9 }, () => []);
export const COLS: number[][] = Array.from({ length: 9 }, () => []);
export const BOXES: number[][] = Array.from({ length: 9 }, () => []);
for (let i = 0; i < CELLS; i++) {
  ROWS[rowOf(i)].push(i);
  COLS[colOf(i)].push(i);
  BOXES[boxOf(i)].push(i);
}

/** For each cell: [rowUnit, colUnit, boxUnit]. */
export const UNITS: number[][][] = [];
/** For each cell: the 20 peer cells sharing a row/col/box. */
export const PEERS: number[][] = [];
for (let i = 0; i < CELLS; i++) {
  const units = [ROWS[rowOf(i)], COLS[colOf(i)], BOXES[boxOf(i)]];
  UNITS.push(units);
  const peers = new Set<number>();
  for (const u of units) for (const c of u) if (c !== i) peers.add(c);
  PEERS.push([...peers]);
}

/** All 27 units (9 rows, 9 cols, 9 boxes) as a flat list. */
export const ALL_UNITS: number[][] = [...ROWS, ...COLS, ...BOXES];

export const emptyGrid = (): Grid => new Array(CELLS).fill(0);
export const cloneGrid = (g: Grid): Grid => g.slice();

export function popcount(x: number): number {
  let c = 0;
  while (x) {
    x &= x - 1;
    c++;
  }
  return c;
}

/** Bitmask (bits 1..9) of legal candidates for empty cell i; 0 if filled. */
export function candidatesMask(g: Grid, i: number): number {
  if (g[i]) return 0;
  let used = 0;
  for (const p of PEERS[i]) {
    const v = g[p];
    if (v) used |= 1 << v;
  }
  return ~used & 0b1111111110;
}

export function maskToValues(mask: number): number[] {
  const out: number[] = [];
  for (let v = 1; v <= 9; v++) if (mask & (1 << v)) out.push(v);
  return out;
}

export function candidates(g: Grid, i: number): number[] {
  return maskToValues(candidatesMask(g, i));
}

/** Is placing `val` at `i` valid given the current grid (no peer conflict)? */
export function isSafe(g: Grid, i: number, val: number): boolean {
  for (const p of PEERS[i]) if (g[p] === val) return false;
  return true;
}

/** Is the (complete or partial) grid free of duplicate conflicts? */
export function isValidGrid(g: Grid): boolean {
  for (let i = 0; i < CELLS; i++) {
    const v = g[i];
    if (v === 0) continue;
    for (const p of PEERS[i]) if (g[p] === v) return false;
  }
  return true;
}

export function isComplete(g: Grid): boolean {
  for (let i = 0; i < CELLS; i++) if (g[i] === 0) return false;
  return true;
}

/** Parse an 81-char string ('.' or '0' = empty) into a Grid. */
export function gridFromString(s: string): Grid {
  const g = emptyGrid();
  for (let i = 0; i < CELLS && i < s.length; i++) {
    const c = s[i];
    g[i] = c === '.' || c === '0' ? 0 : Number(c) || 0;
  }
  return g;
}

export function gridToString(g: Grid): string {
  return g.map((v) => (v === 0 ? '.' : v)).join('');
}
