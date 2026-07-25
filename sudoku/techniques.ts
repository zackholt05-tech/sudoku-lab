import type { Grid, Difficulty } from './types';
import {
  CELLS,
  PEERS,
  ROWS,
  COLS,
  BOXES,
  ALL_UNITS,
  rowOf,
  colOf,
  boxOf,
  candidatesMask,
  maskToValues,
  popcount,
  isComplete,
} from './grid';

// Human solving techniques, ranked by difficulty. Used for BOTH grading a
// puzzle (hardest technique required) and for the in-game hint (the next
// logical move). Every technique only ever reports *real* progress.

export interface Move {
  technique: string;
  level: number;
  assign?: { cell: number; value: number };
  eliminations?: { cell: number; value: number }[];
  /** Cells forming the pattern (for hint highlighting). */
  cells: number[];
}

type Finding = Omit<Move, 'technique' | 'level'>;

interface St {
  g: Grid;
  cands: number[]; // bitmask (bits 1..9) per empty cell; 0 for filled
}

function initState(puzzle: Grid): St {
  const g = puzzle.slice();
  const cands = new Array(CELLS).fill(0);
  for (let i = 0; i < CELLS; i++) if (g[i] === 0) cands[i] = candidatesMask(g, i);
  return { g, cands };
}

function assign(st: St, i: number, v: number) {
  st.g[i] = v;
  st.cands[i] = 0;
  const bit = 1 << v;
  for (const p of PEERS[i]) st.cands[p] &= ~bit;
}

function combinations<T>(arr: T[], k: number): T[][] {
  const res: T[][] = [];
  const rec = (start: number, combo: T[]) => {
    if (combo.length === k) {
      res.push(combo.slice());
      return;
    }
    for (let i = start; i < arr.length; i++) {
      combo.push(arr[i]);
      rec(i + 1, combo);
      combo.pop();
    }
  };
  rec(0, []);
  return res;
}

function elimMove(value: number, cells: number[], pattern: number[]): Finding {
  return { eliminations: cells.map((c) => ({ cell: c, value })), cells: pattern };
}

// --- L1: Naked single ---
function findNakedSingle(st: St): Finding | null {
  for (let i = 0; i < CELLS; i++) {
    if (st.g[i] === 0 && popcount(st.cands[i]) === 1) {
      return { assign: { cell: i, value: maskToValues(st.cands[i])[0] }, cells: [i] };
    }
  }
  return null;
}

// --- L2: Hidden single ---
function findHiddenSingle(st: St): Finding | null {
  for (const unit of ALL_UNITS) {
    for (let v = 1; v <= 9; v++) {
      const bit = 1 << v;
      let spot = -1;
      let count = 0;
      for (const c of unit) {
        if (st.g[c] === 0 && st.cands[c] & bit) {
          spot = c;
          if (++count > 1) break;
        }
      }
      if (count === 1) return { assign: { cell: spot, value: v }, cells: [spot] };
    }
  }
  return null;
}

// --- L3: Locked candidates (pointing + claiming) ---
function findLockedCandidates(st: St): Finding | null {
  // Pointing: candidates confined to one line within a box → remove from rest of line.
  for (let b = 0; b < 9; b++) {
    const box = BOXES[b];
    for (let v = 1; v <= 9; v++) {
      const bit = 1 << v;
      const cells = box.filter((c) => st.g[c] === 0 && st.cands[c] & bit);
      if (cells.length < 2) continue;
      const rows = new Set(cells.map(rowOf));
      const cols = new Set(cells.map(colOf));
      if (rows.size === 1) {
        const elim = ROWS[[...rows][0]].filter(
          (c) => !box.includes(c) && st.g[c] === 0 && st.cands[c] & bit,
        );
        if (elim.length) return elimMove(v, elim, cells);
      }
      if (cols.size === 1) {
        const elim = COLS[[...cols][0]].filter(
          (c) => !box.includes(c) && st.g[c] === 0 && st.cands[c] & bit,
        );
        if (elim.length) return elimMove(v, elim, cells);
      }
    }
  }
  // Claiming: candidates in a line confined to one box → remove from rest of box.
  for (const line of [...ROWS, ...COLS]) {
    for (let v = 1; v <= 9; v++) {
      const bit = 1 << v;
      const cells = line.filter((c) => st.g[c] === 0 && st.cands[c] & bit);
      if (cells.length < 2) continue;
      const boxes = new Set(cells.map(boxOf));
      if (boxes.size === 1) {
        const elim = BOXES[[...boxes][0]].filter(
          (c) => !line.includes(c) && st.g[c] === 0 && st.cands[c] & bit,
        );
        if (elim.length) return elimMove(v, elim, cells);
      }
    }
  }
  return null;
}

// --- L4/L5: Naked subset (pair/triple) ---
function findNakedSubset(size: number) {
  return (st: St): Finding | null => {
    for (const unit of ALL_UNITS) {
      const empties = unit.filter((c) => st.g[c] === 0 && popcount(st.cands[c]) <= size);
      for (const combo of combinations(empties, size)) {
        let mask = 0;
        for (const c of combo) mask |= st.cands[c];
        if (popcount(mask) === size) {
          const elims: { cell: number; value: number }[] = [];
          for (const c of unit) {
            if (st.g[c] === 0 && !combo.includes(c)) {
              for (const v of maskToValues(st.cands[c] & mask)) elims.push({ cell: c, value: v });
            }
          }
          if (elims.length) return { eliminations: elims, cells: combo };
        }
      }
    }
    return null;
  };
}

// --- L4/L5: Hidden subset (pair/triple) ---
function findHiddenSubset(size: number) {
  return (st: St): Finding | null => {
    for (const unit of ALL_UNITS) {
      const valCells: Record<number, number[]> = {};
      for (let v = 1; v <= 9; v++) {
        const bit = 1 << v;
        const cs = unit.filter((c) => st.g[c] === 0 && st.cands[c] & bit);
        if (cs.length >= 1 && cs.length <= size) valCells[v] = cs;
      }
      const vals = Object.keys(valCells).map(Number);
      for (const combo of combinations(vals, size)) {
        const cellSet = new Set<number>();
        for (const v of combo) for (const c of valCells[v]) cellSet.add(c);
        if (cellSet.size === size) {
          const comboMask = combo.reduce((m, v) => m | (1 << v), 0);
          const elims: { cell: number; value: number }[] = [];
          for (const c of cellSet) {
            for (const v of maskToValues(st.cands[c] & ~comboMask)) elims.push({ cell: c, value: v });
          }
          if (elims.length) return { eliminations: elims, cells: [...cellSet] };
        }
      }
    }
    return null;
  };
}

// --- L6: X-Wing ---
function findXWing(st: St): Finding | null {
  for (let v = 1; v <= 9; v++) {
    const bit = 1 << v;
    // Row-based
    const rowCols: Record<number, number[]> = {};
    for (let r = 0; r < 9; r++) {
      const cs = ROWS[r].filter((c) => st.g[c] === 0 && st.cands[c] & bit);
      if (cs.length === 2) rowCols[r] = cs.map(colOf);
    }
    const rs = Object.keys(rowCols).map(Number);
    for (const [r1, r2] of combinations(rs, 2)) {
      const a = rowCols[r1];
      const b = rowCols[r2];
      if (a[0] === b[0] && a[1] === b[1]) {
        const elims: { cell: number; value: number }[] = [];
        for (let r = 0; r < 9; r++) {
          if (r === r1 || r === r2) continue;
          for (const co of a) {
            const cell = r * 9 + co;
            if (st.g[cell] === 0 && st.cands[cell] & bit) elims.push({ cell, value: v });
          }
        }
        if (elims.length) {
          return {
            eliminations: elims,
            cells: [r1 * 9 + a[0], r1 * 9 + a[1], r2 * 9 + a[0], r2 * 9 + a[1]],
          };
        }
      }
    }
    // Column-based
    const colRows: Record<number, number[]> = {};
    for (let c = 0; c < 9; c++) {
      const cs = COLS[c].filter((cell) => st.g[cell] === 0 && st.cands[cell] & bit);
      if (cs.length === 2) colRows[c] = cs.map(rowOf);
    }
    const csList = Object.keys(colRows).map(Number);
    for (const [c1, c2] of combinations(csList, 2)) {
      const a = colRows[c1];
      const b = colRows[c2];
      if (a[0] === b[0] && a[1] === b[1]) {
        const elims: { cell: number; value: number }[] = [];
        for (let c = 0; c < 9; c++) {
          if (c === c1 || c === c2) continue;
          for (const r of a) {
            const cell = r * 9 + c;
            if (st.g[cell] === 0 && st.cands[cell] & bit) elims.push({ cell, value: v });
          }
        }
        if (elims.length) {
          return {
            eliminations: elims,
            cells: [a[0] * 9 + c1, a[1] * 9 + c1, a[0] * 9 + c2, a[1] * 9 + c2],
          };
        }
      }
    }
  }
  return null;
}

// --- L7: XY-Wing ---
function findXYWing(st: St): Finding | null {
  const bivalue: number[] = [];
  for (let i = 0; i < CELLS; i++) if (st.g[i] === 0 && popcount(st.cands[i]) === 2) bivalue.push(i);

  for (const pivot of bivalue) {
    const [x, y] = maskToValues(st.cands[pivot]);
    const wings = PEERS[pivot].filter((c) => st.g[c] === 0 && popcount(st.cands[c]) === 2);
    for (const a of wings) {
      const av = maskToValues(st.cands[a]);
      for (const b of wings) {
        if (b <= a) continue;
        const bv = maskToValues(st.cands[b]);
        for (const [p, q] of [
          [x, y],
          [y, x],
        ]) {
          if (av.includes(p) && !av.includes(q)) {
            const z = av.find((w) => w !== p);
            if (z !== undefined && bv.includes(q) && bv.includes(z) && !bv.includes(p)) {
              const zbit = 1 << z;
              const seenA = new Set(PEERS[a]);
              const elims: { cell: number; value: number }[] = [];
              for (const c of PEERS[b]) {
                if (c !== a && c !== pivot && seenA.has(c) && st.g[c] === 0 && st.cands[c] & zbit) {
                  elims.push({ cell: c, value: z });
                }
              }
              if (elims.length) return { eliminations: elims, cells: [pivot, a, b] };
            }
          }
        }
      }
    }
  }
  return null;
}

const TECHNIQUES: { level: number; name: string; find: (st: St) => Finding | null }[] = [
  { level: 1, name: 'Naked Single', find: findNakedSingle },
  { level: 2, name: 'Hidden Single', find: findHiddenSingle },
  { level: 3, name: 'Locked Candidates', find: findLockedCandidates },
  { level: 4, name: 'Naked Pair', find: findNakedSubset(2) },
  { level: 4, name: 'Hidden Pair', find: findHiddenSubset(2) },
  { level: 5, name: 'Naked Triple', find: findNakedSubset(3) },
  { level: 5, name: 'Hidden Triple', find: findHiddenSubset(3) },
  { level: 6, name: 'X-Wing', find: findXWing },
  { level: 7, name: 'XY-Wing', find: findXYWing },
];

function nextMove(st: St): Move | null {
  for (const t of TECHNIQUES) {
    const f = t.find(st);
    if (f) return { ...f, technique: t.name, level: t.level };
  }
  return null;
}

function applyMove(st: St, m: Move) {
  if (m.assign) assign(st, m.assign.cell, m.assign.value);
  if (m.eliminations) for (const e of m.eliminations) st.cands[e.cell] &= ~(1 << e.value);
}

/** Solve using only human techniques. Reports whether solved + the hardest level used. */
export function solveLogically(puzzle: Grid): { solved: boolean; grid: Grid; maxLevel: number } {
  const st = initState(puzzle);
  let maxLevel = 0;
  for (;;) {
    const m = nextMove(st);
    if (!m) break;
    applyMove(st, m);
    if (m.level > maxLevel) maxLevel = m.level;
  }
  return { solved: isComplete(st.g), grid: st.g, maxLevel };
}

const BAND: [number, Difficulty][] = [
  [2, 'easy'],
  [4, 'medium'],
  [6, 'hard'],
  [7, 'extreme'],
];

/** Grade a puzzle by the hardest technique needed, or null if not logically solvable. */
export function grade(puzzle: Grid): Difficulty | null {
  const { solved, maxLevel } = solveLogically(puzzle);
  if (!solved) return null;
  for (const [ceil, d] of BAND) if (maxLevel <= ceil) return d;
  return 'extreme';
}

/** The next logical move for a hint (cheapest technique), or null if stuck. */
export function hint(puzzle: Grid): Move | null {
  return nextMove(initState(puzzle));
}
