/**
 * Sudoku as propositional satisfiability (`sat-1`): a CNF encoding and an
 * in-house DPLL solver.
 *
 * Encoding (the "extended" encoding): variable x(cell, d) = cell·9 + d for
 * d = 1..9, so variables are 1..729 and x is true when the cell holds d.
 * - Each cell holds at least one digit: 81 clauses of 9 positive literals.
 * - Each cell holds at most one digit: 81 × 36 binary clauses (¬a ∨ ¬b).
 * - Each row, column and box contains each digit at least once: 243 clauses
 *   of 9 literals, and at most once: 243 × 36 binary clauses.
 * - Each given is a unit clause.
 * That is 324 at-least-one clauses, 11 664 at-most-one clauses and one unit
 * clause per given. The minimal encoding (cell at-least-one plus unit
 * at-most-one) is also correct; the redundant clauses let unit propagation
 * find hidden singles.
 *
 * Solver: DPLL with unit propagation on two watched literals and
 * chronological backtracking (no clause learning, no restarts). A decision
 * sets a variable true; when that branch fails the variable is set false at
 * the same level; when both fail the solver backs up further. Decisions
 * choose either the lowest unassigned variable, or the first unassigned
 * literal of the at-least-one clause with the fewest unassigned literals
 * (the SAT analogue of MRV).
 *
 * Board view: a true variable is a placed digit; a false one is a removed
 * candidate. Undoing the trail restores both.
 */

import { CELLS, FULL_MASK, UNITS, type Board } from '../sudoku/core';
import type { AlgorithmDef, Outcome, OptionDef, SolverRun, TraceOptions } from './run';
import { EV, REMOVAL, type Trace, TraceRecorder } from './trace';
import type { SolverConfig } from './types';

export const SAT_VERSION = 'sat-1';
export const VARS = 729;

export const varOf = (cell: number, digit: number): number => cell * 9 + digit;
export const cellOfVar = (v: number): number => ((v - 1) / 9) | 0;
export const digitOfVar = (v: number): number => ((v - 1) % 9) + 1;

export interface Cnf {
  /** Literals as signed variable ids (+v true, −v false), clause after clause. */
  lits: Int32Array;
  start: Int32Array;
  len: Int32Array;
  clauses: number;
  /** Clauses 0..alo-1 are the at-least-one clauses. */
  alo: number;
  units: number;
}

/** Build the CNF for a puzzle (DIMACS-style signed literals). */
export function encodeSudoku(givens: Board): Cnf {
  const clauses: number[][] = [];
  const groups: number[][] = [];
  for (let cell = 0; cell < CELLS; cell++) groups.push(Array.from({ length: 9 }, (_, k) => varOf(cell, k + 1)));
  for (const unit of UNITS) for (let d = 1; d <= 9; d++) groups.push(unit.cells.map((c) => varOf(c, d)));
  for (const g of groups) clauses.push(g.slice());
  const alo = clauses.length;
  for (const g of groups) for (let a = 0; a < 9; a++) for (let b = a + 1; b < 9; b++) clauses.push([-g[a], -g[b]]);
  let units = 0;
  for (let cell = 0; cell < CELLS; cell++)
    if (givens[cell]) {
      clauses.push([varOf(cell, givens[cell])]);
      units++;
    }
  const total = clauses.reduce((s, c) => s + c.length, 0);
  const lits = new Int32Array(total);
  const start = new Int32Array(clauses.length);
  const len = new Int32Array(clauses.length);
  let o = 0;
  clauses.forEach((c, i) => {
    start[i] = o;
    len[i] = c.length;
    for (const l of c) lits[o++] = l;
  });
  return { lits, start, len, clauses: clauses.length, alo, units };
}

/** DIMACS text for export. */
export function toDimacs(cnf: Cnf): string {
  const lines = [`p cnf ${VARS} ${cnf.clauses}`];
  for (let i = 0; i < cnf.clauses; i++) lines.push(`${Array.from(cnf.lits.subarray(cnf.start[i], cnf.start[i] + cnf.len[i])).join(' ')} 0`);
  return lines.join('\n') + '\n';
}

export const satOptions: OptionDef[] = [
  {
    key: 'decision',
    label: 'Decision rule',
    kind: 'choice',
    choices: [
      { value: 'shortest-alo', label: 'Shortest at-least-one clause' },
      { value: 'ordered', label: 'Lowest unassigned variable' },
    ],
    default: 'shortest-alo',
  },
  { key: 'stopAfter', label: 'Stop after solutions', kind: 'number', min: 1, max: 2, default: 1, help: '2 keeps searching to prove the solution unique.' },
];

const litIndex = (lit: number): number => (lit > 0 ? lit * 2 : -lit * 2 + 1);

class SatRun implements SolverRun {
  readonly values = new Uint8Array(CELLS);
  readonly domains = new Uint16Array(CELLS);
  private readonly cnf: Cnf;
  /** Clause literals, reordered so positions 0 and 1 are the watched ones. */
  private readonly lits: Int32Array;
  private readonly watches: number[][];
  private readonly assign = new Int8Array(VARS + 1);
  private readonly trail = new Int32Array(VARS);
  private trailLen = 0;
  private qhead = 0;
  /** Trail length at the start of each decision level (index = level − 1). */
  private readonly levelStart = new Int32Array(VARS + 1);
  private readonly decisionVar = new Int32Array(VARS + 1);
  private readonly flipped = new Uint8Array(VARS + 1);
  private level = 0;
  work = 0;
  solutionsFound = 0;
  private done = false;
  private started = false;
  private status: Outcome['status'] = 'unsatisfiable';
  private message = '';
  private solution: number[] | undefined;
  private readonly rec: TraceRecorder | null;
  private readonly initialValues: Uint8Array;
  private readonly initialDomains: Uint16Array;
  private finished: Trace | undefined;
  private readonly shortest: boolean;
  private readonly stopAfter: number;
  private readonly m = { propagations: 0, conflicts: 0, backtracks: 0, maxDepth: 0 };

  get depth(): number {
    return this.level;
  }

  constructor(givens: Board, config: SolverConfig, trace: TraceOptions | null) {
    this.shortest = config.options.decision === 'shortest-alo';
    this.stopAfter = config.options.stopAfter as number;
    this.cnf = encodeSudoku(givens);
    this.lits = this.cnf.lits.slice();
    this.watches = Array.from({ length: (VARS + 1) * 2 }, () => []);
    for (let c = 0; c < this.cnf.clauses; c++) {
      if (this.cnf.len[c] < 2) continue;
      const s = this.cnf.start[c];
      this.watches[litIndex(this.lits[s])].push(c);
      this.watches[litIndex(this.lits[s + 1])].push(c);
    }
    // Board view starts from the givens with every digit open in empty cells: no inference yet.
    for (let i = 0; i < CELLS; i++) {
      this.values[i] = givens[i];
      this.domains[i] = givens[i] ? 0 : FULL_MASK;
    }
    this.initialValues = this.values.slice();
    this.initialDomains = this.domains.slice();
    this.rec = trace ? new TraceRecorder(trace.maxEvents, () => ({ values: this.values, domains: this.domains })) : null;
  }

  private value(lit: number): number {
    const a = this.assign[lit > 0 ? lit : -lit];
    return lit > 0 ? a : -a;
  }

  /** Make `lit` true and update the board view. */
  private set(lit: number, decision: boolean): void {
    const v = lit > 0 ? lit : -lit;
    this.assign[v] = lit > 0 ? 1 : -1;
    this.trail[this.trailLen++] = lit;
    const cell = cellOfVar(v);
    const d = digitOfVar(v);
    if (!this.rec) return;
    if (decision) this.rec.emit(EV.satDecision, this.level, cell, d, lit > 0 ? 1 : 0, v);
    else this.rec.emit(EV.satPropagate, this.level, cell, d, lit > 0 ? 1 : 0, v);
    if (lit > 0) {
      if (this.values[cell] !== d) {
        this.values[cell] = d;
        this.rec.emit(EV.assign, this.level, cell, d);
      }
    } else if (this.values[cell] === 0 && this.domains[cell] & (1 << (d - 1))) {
      this.domains[cell] &= ~(1 << (d - 1));
      this.rec.emit(EV.removeCandidate, this.level, cell, 1 << (d - 1), REMOVAL.sat, v);
    }
  }

  /** Undo the trail down to `len` (board view restored event by event). */
  private undoTo(len: number): void {
    while (this.trailLen > len) {
      const lit = this.trail[--this.trailLen];
      const v = lit > 0 ? lit : -lit;
      this.assign[v] = 0;
      if (!this.rec) continue;
      const cell = cellOfVar(v);
      const d = digitOfVar(v);
      if (lit > 0) {
        if (this.values[cell] === d && this.initialValues[cell] === 0) {
          this.values[cell] = 0;
          this.rec.emit(EV.unassign, this.level, cell, d);
        }
      } else if (this.initialValues[cell] === 0 && !(this.domains[cell] & (1 << (d - 1)))) {
        this.domains[cell] |= 1 << (d - 1);
        this.rec.emit(EV.restoreCandidate, this.level, cell, 1 << (d - 1));
      }
    }
    this.qhead = Math.min(this.qhead, this.trailLen);
  }

  /** Unit propagation; returns true on conflict. */
  private propagate(): boolean {
    while (this.qhead < this.trailLen) {
      const lit = this.trail[this.qhead++];
      const falseLit = -lit;
      const ws = this.watches[litIndex(falseLit)];
      let i = 0;
      while (i < ws.length) {
        const c = ws[i];
        const s = this.cnf.start[c];
        const n = this.cnf.len[c];
        const L = this.lits;
        if (L[s] === falseLit) {
          L[s] = L[s + 1];
          L[s + 1] = falseLit;
        }
        if (this.value(L[s]) === 1) {
          i++;
          continue;
        }
        let moved = false;
        for (let k = 2; k < n; k++) {
          if (this.value(L[s + k]) !== -1) {
            const t = L[s + 1];
            L[s + 1] = L[s + k];
            L[s + k] = t;
            this.watches[litIndex(L[s + 1])].push(c);
            ws[i] = ws[ws.length - 1];
            ws.pop();
            moved = true;
            break;
          }
        }
        if (moved) continue;
        const first = L[s];
        if (this.value(first) === -1) {
          this.m.conflicts++;
          this.rec?.emit(EV.contradiction, this.level, cellOfVar(Math.abs(first)), digitOfVar(Math.abs(first)), c, 0);
          return true;
        }
        this.m.propagations++;
        this.set(first, false);
        i++;
      }
    }
    return false;
  }

  private pickLiteral(): number {
    if (!this.shortest) {
      for (let v = 1; v <= VARS; v++) if (this.assign[v] === 0) return v;
      return 0;
    }
    let best = 0;
    let bestCount = 10;
    for (let c = 0; c < this.cnf.alo; c++) {
      const s = this.cnf.start[c];
      let count = 0;
      let firstOpen = 0;
      let satisfied = false;
      for (let k = 0; k < 9; k++) {
        const lit = this.cnf.lits[s + k];
        const val = this.value(lit);
        if (val === 1) {
          satisfied = true;
          break;
        }
        if (val === 0) {
          count++;
          if (!firstOpen) firstOpen = lit;
        }
      }
      if (satisfied || count === 0) continue;
      if (count < bestCount) {
        best = firstOpen;
        bestCount = count;
        if (count === 1) break;
      }
    }
    if (best) return best;
    for (let v = 1; v <= VARS; v++) if (this.assign[v] === 0) return v;
    return 0;
  }

  advance(steps: number): boolean {
    for (let n = 0; n < steps && !this.done; n++) this.step();
    return this.done;
  }

  private finish(status: Outcome['status'], message: string): void {
    this.done = true;
    this.status = status;
    this.message = message;
    this.rec?.emit(EV.stop, this.level, -1, status === 'solved' ? 0 : 1);
  }

  /** Chronological backtracking after a conflict (or a found solution when enumerating). */
  private backtrack(): void {
    while (this.level > 0) {
      const lvl = this.level;
      const v = this.decisionVar[lvl];
      this.undoTo(this.levelStart[lvl]);
      if (!this.flipped[lvl]) {
        this.flipped[lvl] = 1;
        this.m.backtracks++;
        this.rec?.emit(EV.backtrack, lvl, cellOfVar(v), digitOfVar(v));
        this.set(-v, true);
        return;
      }
      this.level--;
    }
    if (this.solutionsFound > 0) this.finish('solved', 'Search exhausted every branch: the solution is unique.');
    else this.finish('unsatisfiable', 'Search exhausted every branch: the formula is unsatisfiable.');
  }

  private step(): void {
    if (!this.started) {
      // Level 0: enqueue the given unit clauses and propagate.
      this.started = true;
      for (let c = 0; c < this.cnf.clauses; c++) if (this.cnf.len[c] === 1) {
        const lit = this.cnf.lits[this.cnf.start[c]];
        if (this.value(lit) === -1) {
          this.finish('unsatisfiable', 'The givens contradict each other.');
          return;
        }
        if (this.value(lit) === 0) {
          this.m.propagations++;
          this.set(lit, false);
        }
      }
      if (this.propagate()) this.finish('unsatisfiable', 'Unit propagation from the givens reached a conflict: the formula is unsatisfiable.');
      return;
    }
    if (this.qhead < this.trailLen) {
      if (this.propagate()) this.backtrack();
      return;
    }
    const lit = this.pickLiteral();
    if (!lit) {
      this.solutionsFound++;
      if (this.solutionsFound === 1) {
        const sol = new Array<number>(CELLS).fill(0);
        for (let v = 1; v <= VARS; v++) if (this.assign[v] === 1) sol[cellOfVar(v)] = digitOfVar(v);
        this.solution = sol;
      }
      this.rec?.emit(EV.solution, this.level, -1, this.solutionsFound);
      if (this.solutionsFound >= this.stopAfter) {
        this.finish('solved', this.stopAfter > 1 ? 'Found a second model: the puzzle is not unique.' : 'Found a satisfying assignment (search stopped at the first one).');
        return;
      }
      this.backtrack();
      return;
    }
    this.level++;
    if (this.level > this.m.maxDepth) this.m.maxDepth = this.level;
    this.levelStart[this.level] = this.trailLen;
    this.decisionVar[this.level] = Math.abs(lit);
    this.flipped[this.level] = 0;
    this.work++;
    this.set(Math.abs(lit), true);
  }

  outcome(): Outcome {
    return { status: this.status, message: this.message, solution: this.solution, solutionsFound: this.solutionsFound };
  }

  metrics(): Partial<Record<string, number>> {
    return {
      decisions: this.work,
      propagations: this.m.propagations,
      conflicts: this.m.conflicts,
      backtracks: this.m.backtracks,
      maxDepth: this.m.maxDepth,
      variables: VARS,
      clauses: this.cnf.clauses,
      solutionsFound: this.solutionsFound,
    };
  }

  trace(): Trace | undefined {
    if (!this.rec) return undefined;
    this.finished ??= this.rec.finish('maintained', this.initialValues, this.initialDomains);
    return this.finished;
  }
}

export const SAT: AlgorithmDef = {
  id: 'sat',
  name: 'SAT (DPLL)',
  family: 'sat',
  version: SAT_VERSION,
  summary: 'Encodes the puzzle as CNF over 729 variables and solves it with DPLL: unit propagation on watched literals and chronological backtracking.',
  complete: true,
  options: satOptions,
  create: (givens, config, trace) => new SatRun(givens, config, trace),
};
