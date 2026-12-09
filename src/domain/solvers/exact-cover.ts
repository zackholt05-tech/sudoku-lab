/**
 * Sudoku as exact cover (`xcover-1`): Algorithm X with two backends.
 *
 * Matrix: 729 rows, one per (cell, digit) candidate, row id = cell·9 + digit−1.
 * 324 columns, each to be covered exactly once:
 *   0–80     cell r,c holds a digit        (cell column, id = cell)
 *   81–161   row r contains digit d        (81 + r·9 + d−1)
 *   162–242  column c contains digit d     (162 + c·9 + d−1)
 *   243–323  box b contains digit d        (243 + b·9 + d−1)
 * Every row covers exactly four columns. Givens are selected before search
 * (their rows and columns are removed); that is initialization, not search.
 *
 * Both backends make the same choices: the column with the fewest remaining
 * rows (ties to the lowest column id, or a seeded random draw), or simply the
 * first remaining column; rows are tried in ascending row id. They therefore
 * explore the same tree, which the tests check by comparing their counts.
 * - Algorithm X keeps each column's rows in a Set and each row's columns in a
 *   list, removing and restoring rows as columns are covered.
 * - DLX (dancing links) keeps the sparse matrix as circular doubly linked
 *   lists and covers columns by unlinking nodes, which uncovering relinks in
 *   reverse order.
 *
 * After selecting rows, the rows left in a cell's column are exactly the
 * digits still legal in that cell, so the board view derives candidates from
 * the placed values; the trace records selections and deselections as
 * placements and annotates them with the chosen column and row.
 */

import { CELLS, CELL_UNITS, FULL_MASK, type Board, boxOf, colOf, rowOf } from '../sudoku/core';
import { mulberry32, type RNG } from '../sudoku/rng';
import type { AlgorithmDef, Outcome, OptionDef, SolverRun, TraceOptions } from './run';
import { EV, type Trace, TraceRecorder } from './trace';
import type { SolverConfig } from './types';

export const XCOVER_VERSION = 'xcover-1';
export const ROWS_N = 729;
export const COLS_N = 324;

/** The four column ids a candidate row covers. */
export function rowColumns(row: number): [number, number, number, number] {
  const cell = (row / 9) | 0;
  const d = row % 9;
  return [cell, 81 + rowOf(cell) * 9 + d, 162 + colOf(cell) * 9 + d, 243 + boxOf(cell) * 9 + d];
}

/** Human description of a column, e.g. "R3C4 needs a digit" or "Row 3 needs a 7". */
export function describeColumn(col: number): string {
  if (col < 81) return `R${rowOf(col) + 1}C${colOf(col) + 1} needs a digit`;
  const k = col < 162 ? col - 81 : col < 243 ? col - 162 : col - 243;
  const unit = (k / 9) | 0;
  const digit = (k % 9) + 1;
  const kind = col < 162 ? 'Row' : col < 243 ? 'Column' : 'Box';
  return `${kind} ${unit + 1} needs a ${digit}`;
}

const ROW_COLS: readonly (readonly number[])[] = Array.from({ length: ROWS_N }, (_, r) => rowColumns(r));

export const xcoverOptions: OptionDef[] = [
  {
    key: 'column',
    label: 'Column choice',
    kind: 'choice',
    choices: [
      { value: 'min', label: 'Fewest rows (Knuth’s S heuristic)' },
      { value: 'first', label: 'First remaining column' },
    ],
    default: 'min',
  },
  {
    key: 'tieBreak',
    label: 'Ties',
    kind: 'choice',
    choices: [
      { value: 'stable', label: 'Lowest column id' },
      { value: 'random', label: 'Seeded random' },
    ],
    default: 'stable',
  },
  { key: 'stopAfter', label: 'Stop after solutions', kind: 'number', min: 1, max: 2, default: 1, help: '2 keeps searching to prove the solution unique.' },
];

/** The matrix operations a backend provides; the search loop is shared. */
interface Backend {
  /** Rows currently in a column, ascending. */
  rowsOf(col: number, out: Int16Array): number;
  size(col: number): number;
  isActive(col: number): boolean;
  select(row: number): void;
  deselect(row: number): void;
  covers: number;
  uncovers: number;
}

/** Algorithm X on a dict-of-sets: column → set of rows, row → its columns. */
class SetsBackend implements Backend {
  private readonly cols: Set<number>[] = Array.from({ length: COLS_N }, () => new Set<number>());
  private readonly active = new Uint8Array(COLS_N).fill(1);
  /** Per selected row, the row sets of the columns it removed (restored in reverse). */
  private readonly removed = new Map<number, Set<number>[]>();
  covers = 0;
  uncovers = 0;

  constructor() {
    for (let r = 0; r < ROWS_N; r++) for (const c of ROW_COLS[r]) this.cols[c].add(r);
  }
  rowsOf(col: number, out: Int16Array): number {
    let n = 0;
    for (const r of this.cols[col]) out[n++] = r;
    // Insertion sort: set order changes as rows are removed and restored.
    for (let i = 1; i < n; i++) {
      const v = out[i];
      let j = i - 1;
      while (j >= 0 && out[j] > v) {
        out[j + 1] = out[j];
        j--;
      }
      out[j + 1] = v;
    }
    return n;
  }
  size(col: number): number {
    return this.cols[col].size;
  }
  isActive(col: number): boolean {
    return this.active[col] === 1;
  }
  select(row: number): void {
    const saved: Set<number>[] = [];
    for (const j of ROW_COLS[row]) {
      for (const i of this.cols[j]) for (const k of ROW_COLS[i]) if (k !== j) this.cols[k].delete(i);
      saved.push(this.cols[j]);
      this.cols[j] = new Set();
      this.active[j] = 0;
      this.covers++;
    }
    this.removed.set(row, saved);
  }
  deselect(row: number): void {
    const saved = this.removed.get(row)!;
    this.removed.delete(row);
    const rc = ROW_COLS[row];
    for (let x = rc.length - 1; x >= 0; x--) {
      const j = rc[x];
      this.cols[j] = saved[x];
      this.active[j] = 1;
      for (const i of this.cols[j]) for (const k of ROW_COLS[i]) if (k !== j) this.cols[k].add(i);
      this.uncovers++;
    }
  }
}

/** Dancing links: Knuth's DLX on index arrays. */
class LinksBackend implements Backend {
  // Node 0 is the root; 1..324 are column headers; data nodes follow.
  private readonly L: Int32Array;
  private readonly R: Int32Array;
  private readonly U: Int32Array;
  private readonly D: Int32Array;
  private readonly C: Int32Array;
  private readonly rowOfNode: Int32Array;
  private readonly S = new Int32Array(COLS_N + 1);
  /** First data node of each matrix row. */
  private readonly rowHead = new Int32Array(ROWS_N);
  private readonly active = new Uint8Array(COLS_N).fill(1);
  covers = 0;
  uncovers = 0;

  constructor() {
    const n = 1 + COLS_N + ROWS_N * 4;
    this.L = new Int32Array(n);
    this.R = new Int32Array(n);
    this.U = new Int32Array(n);
    this.D = new Int32Array(n);
    this.C = new Int32Array(n);
    this.rowOfNode = new Int32Array(n).fill(-1);
    for (let h = 0; h <= COLS_N; h++) {
      this.L[h] = h === 0 ? COLS_N : h - 1;
      this.R[h] = h === COLS_N ? 0 : h + 1;
      this.U[h] = h;
      this.D[h] = h;
      this.C[h] = h;
    }
    let node = COLS_N + 1;
    for (let r = 0; r < ROWS_N; r++) {
      const first = node;
      this.rowHead[r] = first;
      const cols = ROW_COLS[r];
      for (let k = 0; k < 4; k++, node++) {
        const h = cols[k] + 1;
        this.C[node] = h;
        this.rowOfNode[node] = r;
        this.U[node] = this.U[h];
        this.D[node] = h;
        this.D[this.U[h]] = node;
        this.U[h] = node;
        this.S[h]++;
        this.L[node] = k === 0 ? first + 3 : node - 1;
        this.R[node] = k === 3 ? first : node + 1;
      }
    }
  }
  rowsOf(col: number, out: Int16Array): number {
    const h = col + 1;
    let n = 0;
    for (let i = this.D[h]; i !== h; i = this.D[i]) out[n++] = this.rowOfNode[i];
    return n;
  }
  size(col: number): number {
    return this.S[col + 1];
  }
  isActive(col: number): boolean {
    return this.active[col] === 1;
  }
  private cover(h: number): void {
    const { L, R, U, D, C, S } = this;
    R[L[h]] = R[h];
    L[R[h]] = L[h];
    for (let i = D[h]; i !== h; i = D[i])
      for (let j = R[i]; j !== i; j = R[j]) {
        U[D[j]] = U[j];
        D[U[j]] = D[j];
        S[C[j]]--;
      }
    this.active[h - 1] = 0;
    this.covers++;
  }
  private uncover(h: number): void {
    const { L, R, U, D, C, S } = this;
    for (let i = U[h]; i !== h; i = U[i])
      for (let j = L[i]; j !== i; j = L[j]) {
        S[C[j]]++;
        U[D[j]] = j;
        D[U[j]] = j;
      }
    R[L[h]] = h;
    L[R[h]] = h;
    this.active[h - 1] = 1;
    this.uncovers++;
  }
  select(row: number): void {
    const r0 = this.rowHead[row];
    this.cover(this.C[r0]);
    for (let j = this.R[r0]; j !== r0; j = this.R[j]) this.cover(this.C[j]);
  }
  deselect(row: number): void {
    const r0 = this.rowHead[row];
    for (let j = this.L[r0]; j !== r0; j = this.L[j]) this.uncover(this.C[j]);
    this.uncover(this.C[r0]);
  }
}

class ExactCoverRun implements SolverRun {
  readonly values = new Uint8Array(CELLS);
  private readonly domains = new Uint16Array(CELLS);
  private readonly fCol = new Int16Array(CELLS + 1);
  private readonly fRows = new Int16Array((CELLS + 1) * 9);
  private readonly fLen = new Uint8Array(CELLS + 1);
  private readonly fIdx = new Uint8Array(CELLS + 1);
  private readonly fSel = new Int16Array(CELLS + 1).fill(-1);
  private readonly scratch = new Int16Array(9);
  depth = 0;
  work = 0;
  solutionsFound = 0;
  private done = false;
  private status: Outcome['status'] = 'unsatisfiable';
  private message = '';
  private solution: number[] | undefined;
  private readonly rng: RNG;
  private readonly rec: TraceRecorder | null;
  private readonly initialValues: Uint8Array;
  private finished: Trace | undefined;
  private readonly m = { backtracks: 0, emptyColumns: 0, maxDepth: 0 };
  private readonly minRule: boolean;
  private readonly random: boolean;
  private readonly stopAfter: number;
  /** True while the next step should choose a column; false while trying rows of the top frame. */
  private choosing = true;

  constructor(
    private readonly backend: Backend,
    givens: Board,
    config: SolverConfig,
    trace: TraceOptions | null,
  ) {
    this.minRule = config.options.column === 'min';
    this.random = config.options.tieBreak === 'random';
    this.stopAfter = config.options.stopAfter as number;
    this.rng = mulberry32(config.seed);
    const used = new Int32Array(27);
    for (let i = 0; i < CELLS; i++) {
      const v = givens[i];
      if (!v) continue;
      this.values[i] = v;
      backend.select(i * 9 + v - 1);
      for (const u of CELL_UNITS[i]) used[u] |= 1 << (v - 1);
    }
    for (let i = 0; i < CELLS; i++) {
      if (this.values[i]) continue;
      const [r, c, b] = CELL_UNITS[i];
      this.domains[i] = ~(used[r] | used[c] | used[b]) & FULL_MASK;
    }
    // Givens are initialization: only search covers count.
    backend.covers = 0;
    this.initialValues = this.values.slice();
    this.rec = trace ? new TraceRecorder(trace.maxEvents, () => ({ values: this.values, domains: this.domains })) : null;
  }

  private chooseColumn(): number {
    let best = -1;
    let bestSize = 1 << 30;
    let ties = 0;
    for (let c = 0; c < COLS_N; c++) {
      if (!this.backend.isActive(c)) continue;
      if (!this.minRule) return c;
      const s = this.backend.size(c);
      if (s === 0) return c;
      if (s < bestSize) {
        best = c;
        bestSize = s;
        ties = 1;
      } else if (s === bestSize && this.random) {
        ties++;
        if (this.rng() * ties < 1) best = c;
      }
    }
    return best;
  }

  advance(steps: number): boolean {
    for (let n = 0; n < steps && !this.done; n++) {
      if (this.choosing) this.choose();
      else this.next();
    }
    return this.done;
  }

  private finish(status: Outcome['status'], message: string): void {
    this.done = true;
    this.status = status;
    this.message = message;
    this.rec?.emit(EV.stop, this.depth, -1, status === 'solved' ? 0 : 1);
  }

  private choose(): void {
    const col = this.chooseColumn();
    if (col < 0) {
      this.solutionsFound++;
      if (this.solutionsFound === 1) this.solution = Array.from(this.values);
      this.rec?.emit(EV.solution, this.depth, -1, this.solutionsFound);
      if (this.solutionsFound >= this.stopAfter)
        this.finish('solved', this.stopAfter > 1 ? 'Found a second exact cover: the puzzle is not unique.' : 'Found an exact cover (search stopped at the first one).');
      else this.choosing = false;
      return;
    }
    const d = this.depth++;
    if (this.depth > this.m.maxDepth) this.m.maxDepth = this.depth;
    this.fCol[d] = col;
    this.fIdx[d] = 0;
    this.fSel[d] = -1;
    const n = this.backend.rowsOf(col, this.scratch);
    this.fLen[d] = n;
    this.fRows.set(this.scratch.subarray(0, n), d * 9);
    this.rec?.emit(EV.selectVariable, this.depth, col < 81 ? col : -1, 0, col, n);
    if (n === 0) {
      this.m.emptyColumns++;
      this.rec?.emit(EV.contradiction, this.depth, col < 81 ? col : -1, 0, col, 0);
    }
    this.choosing = false;
  }

  private next(): void {
    if (this.depth === 0) {
      if (this.solutionsFound > 0) this.finish('solved', 'Search exhausted every branch: the exact cover is unique.');
      else this.finish('unsatisfiable', 'Search exhausted every branch: no exact cover exists.');
      return;
    }
    const d = this.depth - 1;
    if (this.fSel[d] >= 0) {
      const row = this.fSel[d];
      this.backend.deselect(row);
      const cell = (row / 9) | 0;
      // Annotations are emitted before the board change, board events after it.
      this.rec?.emit(EV.exactCoverDeselect, this.depth, cell, (row % 9) + 1, row, this.fCol[d]);
      this.values[cell] = 0;
      this.fSel[d] = -1;
      this.rec?.emit(EV.unassign, this.depth, cell, (row % 9) + 1);
    }
    if (this.fIdx[d] >= this.fLen[d]) {
      this.depth--;
      this.m.backtracks++;
      this.rec?.emit(EV.backtrack, this.depth, this.fCol[d] < 81 ? this.fCol[d] : -1, 0, this.fCol[d]);
      return;
    }
    const row = this.fRows[d * 9 + this.fIdx[d]++];
    this.work++;
    this.backend.select(row);
    this.fSel[d] = row;
    const cell = (row / 9) | 0;
    this.rec?.emit(EV.exactCoverSelect, this.depth, cell, (row % 9) + 1, row, this.fCol[d]);
    this.values[cell] = (row % 9) + 1;
    this.rec?.emit(EV.assign, this.depth, cell, (row % 9) + 1);
    this.choosing = true;
  }

  outcome(): Outcome {
    return { status: this.status, message: this.message, solution: this.solution, solutionsFound: this.solutionsFound };
  }

  metrics(): Partial<Record<string, number>> {
    return {
      rowSelections: this.work,
      covers: this.backend.covers,
      uncovers: this.backend.uncovers,
      backtracks: this.m.backtracks,
      emptyColumns: this.m.emptyColumns,
      maxDepth: this.m.maxDepth,
      solutionsFound: this.solutionsFound,
    };
  }

  trace(): Trace | undefined {
    if (!this.rec) return undefined;
    this.finished ??= this.rec.finish('derived', this.initialValues, this.domains.slice());
    return this.finished;
  }
}

const invalidReason = (o: Record<string, unknown>) =>
  o.tieBreak === 'random' && o.column === 'first' ? 'Random tie-breaking needs the fewest-rows rule: “first remaining column” has no ties.' : null;

export const ALGORITHM_X: AlgorithmDef = {
  id: 'algorithm-x',
  name: 'Algorithm X',
  family: 'exact-cover',
  version: XCOVER_VERSION,
  summary: 'Knuth’s Algorithm X on the 729 × 324 exact-cover matrix, with rows kept in sets per column.',
  complete: true,
  options: xcoverOptions,
  invalidReason,
  create: (givens, config, trace) => new ExactCoverRun(new SetsBackend(), givens, config, trace),
};

export const DLX: AlgorithmDef = {
  id: 'dlx',
  name: 'Dancing Links (DLX)',
  family: 'exact-cover',
  version: XCOVER_VERSION,
  summary: 'Algorithm X on circular doubly linked lists: covering unlinks nodes and uncovering relinks them in reverse.',
  complete: true,
  options: xcoverOptions,
  invalidReason,
  create: (givens, config, trace) => new ExactCoverRun(new LinksBackend(), givens, config, trace),
};
