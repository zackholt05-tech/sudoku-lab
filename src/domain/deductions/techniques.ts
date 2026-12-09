/**
 * Human-style solving techniques.
 *
 * Each finder scans a candidate state in a fixed, deterministic order and
 * reports every instance it finds through `emit`; returning `true` from `emit`
 * stops the scan (used when only the next move is needed). Finders only report
 * findings that change the state (a placement or at least one elimination).
 *
 * Soundness assumptions: the state passed in is non-contradictory (see
 * `checkState`) and its masks are supersets of the digits possible in any
 * completion. Every rule is verified against an exact-search oracle in tests.
 */

import {
  CELLS,
  COLS,
  PEERS,
  ROWS,
  UNITS,
  type Unit,
  boxOf,
  cellLabel,
  colOf,
  digitBit,
  maskDigits,
  popcount,
  rowOf,
  singleDigit,
} from '../sudoku/core';
import type { CandidateState } from './state';
import type { CellDigit, TechniqueId } from './types';

export interface Finding {
  placements: CellDigit[];
  eliminations: CellDigit[];
  cells: number[];
  units: number[];
  digits: number[];
  explanation: string;
}

export type Emit = (f: Finding) => boolean;
export type Finder = (st: CandidateState, emit: Emit) => void;

const unitName = (u: Unit): string =>
  `${u.kind === 'col' ? 'column' : u.kind} ${u.index + 1}`;

const list = (cells: readonly number[]): string => cells.map(cellLabel).join(', ');

function combinations<T>(arr: readonly T[], k: number, visit: (combo: T[]) => boolean): void {
  const combo: T[] = [];
  const rec = (start: number): boolean => {
    if (combo.length === k) return visit(combo.slice());
    for (let i = start; i <= arr.length - (k - combo.length); i++) {
      combo.push(arr[i]);
      if (rec(i + 1)) return true;
      combo.pop();
    }
    return false;
  };
  rec(0);
}

const emptyCellsWith = (st: CandidateState, cells: readonly number[], bit: number): number[] =>
  cells.filter((c) => st.values[c] === 0 && (st.masks[c] & bit) !== 0);

// ---------------------------------------------------------------- singles

const nakedSingle: Finder = (st, emit) => {
  for (let i = 0; i < CELLS; i++) {
    if (st.values[i] !== 0) continue;
    const d = singleDigit(st.masks[i]);
    if (!d) continue;
    const stop = emit({
      placements: [{ cell: i, digit: d }],
      eliminations: [],
      cells: [i],
      units: [],
      digits: [d],
      explanation: `${cellLabel(i)} can only be ${d}: every other digit is excluded.`,
    });
    if (stop) return;
  }
};

const hiddenSingle: Finder = (st, emit) => {
  const seen = new Set<string>();
  for (const u of UNITS) {
    for (let d = 1; d <= 9; d++) {
      const spots = emptyCellsWith(st, u.cells, digitBit(d));
      if (spots.length !== 1) continue;
      const cell = spots[0];
      // The same placement can be hidden in several units; report it once.
      const key = `${cell}:${d}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const stop = emit({
        placements: [{ cell, digit: d }],
        eliminations: [],
        cells: [cell],
        units: [u.id],
        digits: [d],
        explanation: `In ${unitName(u)}, ${d} fits only at ${cellLabel(cell)}.`,
      });
      if (stop) return;
    }
  }
};

// ---------------------------------------------------------------- locked candidates

const pointing: Finder = (st, emit) => {
  for (let b = 0; b < 9; b++) {
    const box = UNITS[18 + b];
    for (let d = 1; d <= 9; d++) {
      const bit = digitBit(d);
      const cells = emptyCellsWith(st, box.cells, bit);
      if (cells.length < 2) continue;
      const r = rowOf(cells[0]);
      const c = colOf(cells[0]);
      const line = cells.every((x) => rowOf(x) === r)
        ? UNITS[r]
        : cells.every((x) => colOf(x) === c)
          ? UNITS[9 + c]
          : null;
      if (!line) continue;
      const elim = emptyCellsWith(st, line.cells, bit).filter((x) => boxOf(x) !== b);
      if (!elim.length) continue;
      const stop = emit({
        placements: [],
        eliminations: elim.map((cell) => ({ cell, digit: d })),
        cells,
        units: [box.id, line.id],
        digits: [d],
        explanation: `In ${unitName(box)}, ${d} lies only in ${unitName(line)}, so ${d} is removed from ${list(elim)}.`,
      });
      if (stop) return;
    }
  }
};

const claiming: Finder = (st, emit) => {
  for (let li = 0; li < 18; li++) {
    const line = UNITS[li];
    for (let d = 1; d <= 9; d++) {
      const bit = digitBit(d);
      const cells = emptyCellsWith(st, line.cells, bit);
      if (cells.length < 2) continue;
      const b = boxOf(cells[0]);
      if (!cells.every((x) => boxOf(x) === b)) continue;
      const box = UNITS[18 + b];
      const elim = emptyCellsWith(st, box.cells, bit).filter((x) => !line.cells.includes(x));
      if (!elim.length) continue;
      const stop = emit({
        placements: [],
        eliminations: elim.map((cell) => ({ cell, digit: d })),
        cells,
        units: [line.id, box.id],
        digits: [d],
        explanation: `In ${unitName(line)}, ${d} lies only in ${unitName(box)}, so ${d} is removed from ${list(elim)}.`,
      });
      if (stop) return;
    }
  }
};

// ---------------------------------------------------------------- subsets

function nakedSubset(size: number, label: string): Finder {
  return (st, emit) => {
    for (const u of UNITS) {
      const pool = u.cells.filter((c) => st.values[c] === 0 && popcount(st.masks[c]) >= 2 && popcount(st.masks[c]) <= size);
      let stopped = false;
      combinations(pool, size, (combo) => {
        let mask = 0;
        for (const c of combo) mask |= st.masks[c];
        if (popcount(mask) !== size) return false;
        const elims: CellDigit[] = [];
        for (const c of u.cells) {
          if (st.values[c] !== 0 || combo.includes(c)) continue;
          for (const d of maskDigits(st.masks[c] & mask)) elims.push({ cell: c, digit: d });
        }
        if (!elims.length) return false;
        const digits = maskDigits(mask);
        stopped = emit({
          placements: [],
          eliminations: elims,
          cells: combo,
          units: [u.id],
          digits,
          explanation: `${list(combo)} in ${unitName(u)} form a ${label} on {${digits.join(',')}}, so those digits leave the unit’s other cells.`,
        });
        return stopped;
      });
      if (stopped) return;
    }
  };
}

function hiddenSubset(size: number, label: string): Finder {
  return (st, emit) => {
    for (const u of UNITS) {
      const placed = new Set(u.cells.map((c) => st.values[c]).filter(Boolean));
      const digitCells = new Map<number, number[]>();
      for (let d = 1; d <= 9; d++) {
        if (placed.has(d)) continue;
        const cs = emptyCellsWith(st, u.cells, digitBit(d));
        if (cs.length >= 1 && cs.length <= size) digitCells.set(d, cs);
      }
      let stopped = false;
      combinations([...digitCells.keys()], size, (digits) => {
        const cellSet = new Set<number>();
        for (const d of digits) for (const c of digitCells.get(d)!) cellSet.add(c);
        if (cellSet.size !== size) return false;
        const keep = digits.reduce((m, d) => m | digitBit(d), 0);
        const cells = [...cellSet].sort((a, b) => a - b);
        const elims: CellDigit[] = [];
        for (const c of cells) for (const d of maskDigits(st.masks[c] & ~keep)) elims.push({ cell: c, digit: d });
        if (!elims.length) return false;
        stopped = emit({
          placements: [],
          eliminations: elims,
          cells,
          units: [u.id],
          digits,
          explanation: `In ${unitName(u)}, digits {${digits.join(',')}} appear only in ${list(cells)}, forming a ${label}; other candidates leave those cells.`,
        });
        return stopped;
      });
      if (stopped) return;
    }
  };
}

// ---------------------------------------------------------------- fish

function fish(size: number, label: string): Finder {
  return (st, emit) => {
    for (const orientation of ['row', 'col'] as const) {
      const bases = orientation === 'row' ? ROWS : COLS;
      const covers = orientation === 'row' ? COLS : ROWS;
      const coverIndex = orientation === 'row' ? colOf : rowOf;
      for (let d = 1; d <= 9; d++) {
        const bit = digitBit(d);
        const candidateLines: { line: number; spots: number[] }[] = [];
        for (let li = 0; li < 9; li++) {
          const cells = emptyCellsWith(st, bases[li], bit);
          if (cells.length >= 2 && cells.length <= size) candidateLines.push({ line: li, spots: cells.map(coverIndex) });
        }
        let stopped = false;
        combinations(candidateLines, size, (combo) => {
          const coverSet = new Set<number>();
          for (const l of combo) for (const s of l.spots) coverSet.add(s);
          if (coverSet.size !== size) return false;
          const baseLines = new Set(combo.map((l) => l.line));
          const elims: CellDigit[] = [];
          for (const ci of [...coverSet].sort((a, b) => a - b)) {
            for (const cell of emptyCellsWith(st, covers[ci], bit)) {
              const base = orientation === 'row' ? rowOf(cell) : colOf(cell);
              if (!baseLines.has(base)) elims.push({ cell, digit: d });
            }
          }
          if (!elims.length) return false;
          const patternCells: number[] = [];
          for (const l of combo) for (const c of emptyCellsWith(st, bases[l.line], bit)) patternCells.push(c);
          const baseIds = combo.map((l) => (orientation === 'row' ? l.line : 9 + l.line));
          const coverIds = [...coverSet].map((ci) => (orientation === 'row' ? 9 + ci : ci));
          const baseNames = combo.map((l) => l.line + 1).join(', ');
          const coverNames = [...coverSet].sort((a, b) => a - b).map((x) => x + 1).join(', ');
          const baseWord = orientation === 'row' ? 'rows' : 'columns';
          const coverWord = orientation === 'row' ? 'columns' : 'rows';
          stopped = emit({
            placements: [],
            eliminations: elims,
            cells: patternCells.sort((a, b) => a - b),
            units: [...baseIds, ...coverIds],
            digits: [d],
            explanation: `${label}: in ${baseWord} ${baseNames}, ${d} is confined to ${coverWord} ${coverNames}, so ${d} is removed elsewhere in those ${coverWord}.`,
          });
          return stopped;
        });
        if (stopped) return;
      }
    }
  };
}

// ---------------------------------------------------------------- wings

const xyWing: Finder = (st, emit) => {
  const isBivalue = (c: number) => st.values[c] === 0 && popcount(st.masks[c]) === 2;
  for (let pivot = 0; pivot < CELLS; pivot++) {
    if (!isBivalue(pivot)) continue;
    const [x, y] = maskDigits(st.masks[pivot]);
    const wings = PEERS[pivot].filter(isBivalue);
    for (const a of wings) {
      for (const b of wings) {
        if (b <= a) continue;
        for (const [p, q] of [
          [x, y],
          [y, x],
        ] as const) {
          const am = st.masks[a];
          const bm = st.masks[b];
          // a = {p, z}, b = {q, z} with z ∉ {p, q}.
          if (!(am & digitBit(p)) || am & digitBit(q)) continue;
          const zMask = am & ~digitBit(p);
          const z = singleDigit(zMask);
          if (!z || z === q) continue;
          if (bm !== (digitBit(q) | zMask)) continue;
          const seenByA = new Set(PEERS[a]);
          const elims = PEERS[b]
            .filter((c) => c !== a && c !== pivot && seenByA.has(c) && st.values[c] === 0 && (st.masks[c] & zMask) !== 0)
            .map((cell) => ({ cell, digit: z }));
          if (!elims.length) continue;
          const stop = emit({
            placements: [],
            eliminations: elims,
            cells: [pivot, a, b],
            units: [],
            digits: [p, q, z],
            explanation: `XY-Wing: pivot ${cellLabel(pivot)} {${p},${q}} with wings ${cellLabel(a)} {${p},${z}} and ${cellLabel(b)} {${q},${z}}; one wing must be ${z}, so ${z} is removed from ${list(elims.map((e) => e.cell))}.`,
          });
          if (stop) return;
        }
      }
    }
  }
};

/** Finders in the canonical technique order (see TECHNIQUES). */
export const FINDERS: readonly { id: TechniqueId; find: Finder }[] = [
  { id: 'naked-single', find: nakedSingle },
  { id: 'hidden-single', find: hiddenSingle },
  { id: 'pointing', find: pointing },
  { id: 'claiming', find: claiming },
  { id: 'naked-pair', find: nakedSubset(2, 'naked pair') },
  { id: 'hidden-pair', find: hiddenSubset(2, 'hidden pair') },
  { id: 'naked-triple', find: nakedSubset(3, 'naked triple') },
  { id: 'hidden-triple', find: hiddenSubset(3, 'hidden triple') },
  { id: 'x-wing', find: fish(2, 'X-Wing') },
  { id: 'swordfish', find: fish(3, 'Swordfish') },
  { id: 'xy-wing', find: xyWing },
];

