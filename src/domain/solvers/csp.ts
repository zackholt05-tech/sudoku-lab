/**
 * Depth-first backtracking search over the 81-variable Sudoku CSP (`csp-1`).
 *
 * One engine with three independent choices covers the classic family:
 * - variable order: row-major (first empty cell) or MRV (fewest remaining
 *   values; ties broken by cell order, or by a seeded random draw);
 * - value order: ascending digits or LCV (digits that remove the fewest
 *   options from unassigned peers first);
 * - propagation: none (a digit's legality is checked when it is tried),
 *   forward checking (assigning a digit removes it from unassigned peers'
 *   domains; a wiped-out domain rejects the digit; removals are restored on
 *   backtrack) or MAC (forward checking followed by AC-3 over the binary ≠
 *   constraints between peers).
 *
 * MAC here is arc consistency on pairwise ≠ arcs, which only prunes when a
 * peer's domain is a single digit. It is weaker than all-different
 * reasoning (it does not find hidden singles, for example).
 *
 * The search keeps an explicit stack of frames so it can stop and resume
 * between steps. Every board change is emitted as a trace event after it is
 * made, so a replay reproduces the solver's own state.
 */

import { CELLS, CELL_UNITS, FULL_MASK, PEERS, type Board, popcount } from '../sudoku/core';
import { mulberry32, type RNG } from '../sudoku/rng';
import type { AlgorithmDef, Outcome, OptionDef, SolverRun, TraceOptions } from './run';
import { EV, REMOVAL, type Trace, TraceRecorder } from './trace';
import type { OptionValue, SolverConfig } from './types';

export const CSP_VERSION = 'csp-1';

/** aux1 of a `contradiction` event: why the tried digit failed. */
export const CONTRADICTION = { conflict: 0, wipeout: 1, rootWipeout: 2 } as const;

type Propagation = 'none' | 'fc' | 'mac';

const ROOT = 0;
const SELECT = 1;
const NEXT = 2;
const DONE = 3;

/** Options shared by every CSP preset (each preset only changes the defaults). */
export function cspOptions(d: { varOrder: string; valueOrder: string; propagation: string }): OptionDef[] {
  return [
    {
      key: 'varOrder',
      label: 'Variable order',
      kind: 'choice',
      choices: [
        { value: 'row-major', label: 'Row-major (first empty cell)' },
        { value: 'mrv', label: 'MRV (fewest remaining values)' },
      ],
      default: d.varOrder,
    },
    {
      key: 'valueOrder',
      label: 'Value order',
      kind: 'choice',
      choices: [
        { value: 'ascending', label: 'Ascending digits' },
        { value: 'lcv', label: 'LCV (least constraining first)' },
      ],
      default: d.valueOrder,
    },
    {
      key: 'propagation',
      label: 'Propagation',
      kind: 'choice',
      choices: [
        { value: 'none', label: 'None (check on trial)' },
        { value: 'fc', label: 'Forward checking' },
        { value: 'mac', label: 'MAC (AC-3 on ≠ arcs)' },
      ],
      default: d.propagation,
    },
    {
      key: 'tieBreak',
      label: 'Ties',
      kind: 'choice',
      choices: [
        { value: 'stable', label: 'Stable (cell and digit order)' },
        { value: 'random', label: 'Seeded random' },
      ],
      default: 'stable',
      help: 'How MRV and LCV break ties. Random draws come from the run seed.',
    },
    { key: 'stopAfter', label: 'Stop after solutions', kind: 'number', min: 1, max: 2, default: 1, help: '2 keeps searching to prove the solution unique.' },
  ];
}

export function cspInvalidReason(o: Record<string, OptionValue>): string | null {
  if (o.tieBreak === 'random' && o.varOrder === 'row-major' && o.valueOrder === 'ascending')
    return 'Random tie-breaking needs MRV or LCV: row-major order with ascending digits has no ties to break.';
  return null;
}

/** Start a search from an existing state (hybrid: after logic) and record into an existing trace. */
export interface CspHandover {
  values: Uint8Array;
  domains: Uint16Array;
  recorder: TraceRecorder | null;
}

export class CspRun implements SolverRun {
  readonly values = new Uint8Array(CELLS);
  readonly domains = new Uint16Array(CELLS);
  private readonly used = new Int32Array(27);
  // Search frames (one per decided cell).
  private readonly fCell = new Int16Array(CELLS + 1);
  private readonly fOrder = new Uint8Array((CELLS + 1) * 9);
  private readonly fLen = new Uint8Array(CELLS + 1);
  private readonly fIdx = new Uint8Array(CELLS + 1);
  private readonly fMark = new Int32Array(CELLS + 1);
  private readonly fAssigned = new Uint8Array(CELLS + 1);
  // Trail of single-digit domain removals (each cell/digit is removed at most once per path).
  private readonly trailCell = new Int16Array(CELLS * 9);
  private readonly trailBit = new Uint16Array(CELLS * 9);
  private trailLen = 0;
  // AC-3 queue of cells whose domain became a single digit.
  private readonly queue = new Int16Array(CELLS);
  private readonly queued = new Uint8Array(CELLS);
  private qHead = 0;
  private qTail = 0;

  depth = 0;
  work = 0;
  solutionsFound = 0;
  private phase: number;
  private status: Outcome['status'] = 'unsatisfiable';
  private message = '';
  private solution: number[] | undefined;
  private readonly rng: RNG;
  private readonly rec: TraceRecorder | null;
  private readonly initialValues: Uint8Array;
  private readonly initialDomains: Uint16Array;
  private finished: Trace | undefined;
  private readonly prop: Propagation;
  private readonly mrv: boolean;
  private readonly lcv: boolean;
  private readonly random: boolean;
  private readonly stopAfter: number;
  private readonly m = { nodes: 0, valueTrials: 0, consistencyChecks: 0, backtracks: 0, contradictions: 0, maxDepth: 0, candidateRemovals: 0, candidateRestorations: 0, arcRevisions: 0 };

  constructor(givens: Board, config: SolverConfig, trace: TraceOptions | null, handover?: CspHandover) {
    const o = config.options;
    this.prop = o.propagation as Propagation;
    this.mrv = o.varOrder === 'mrv';
    this.lcv = o.valueOrder === 'lcv';
    this.random = o.tieBreak === 'random';
    this.stopAfter = o.stopAfter as number;
    this.rng = mulberry32(config.seed);
    for (let i = 0; i < CELLS; i++) {
      const v = givens[i];
      this.values[i] = v;
      if (v) for (const u of CELL_UNITS[i]) this.used[u] |= 1 << (v - 1);
    }
    for (let i = 0; i < CELLS; i++) this.domains[i] = this.values[i] ? 0 : this.legal(i);
    if (handover) {
      // Values from logic are consistent; domains may be narrower than local legality.
      this.values.set(handover.values);
      this.used.fill(0);
      for (let i = 0; i < CELLS; i++) if (this.values[i]) for (const u of CELL_UNITS[i]) this.used[u] |= 1 << (this.values[i] - 1);
      this.domains.set(handover.domains);
    }
    this.initialValues = this.values.slice();
    this.initialDomains = this.domains.slice();
    const snap = () => ({ values: this.values, domains: this.domains });
    if (handover?.recorder) handover.recorder.snapshot = snap;
    this.rec = handover ? handover.recorder : trace ? new TraceRecorder(trace.maxEvents, snap) : null;
    this.phase = this.prop === 'mac' ? ROOT : SELECT;
  }

  private legal(i: number): number {
    const [r, c, b] = CELL_UNITS[i];
    return ~(this.used[r] | this.used[c] | this.used[b]) & FULL_MASK;
  }

  /** Remaining options for an empty cell: the maintained domain, or local legal digits without propagation. */
  private options(i: number): number {
    return this.prop === 'none' ? this.legal(i) : this.domains[i];
  }

  advance(steps: number): boolean {
    for (let n = 0; n < steps && this.phase !== DONE; n++) {
      if (this.phase === NEXT) this.next();
      else if (this.phase === SELECT) this.select();
      else this.root();
    }
    return this.phase === DONE;
  }

  private finish(status: Outcome['status'], message: string): void {
    this.status = status;
    this.message = message;
    this.phase = DONE;
    this.rec?.emit(EV.stop, this.depth, -1, status === 'solved' ? 0 : 1);
  }

  /** MAC only: make the initial network arc consistent before any decision. */
  private root(): void {
    for (let i = 0; i < CELLS; i++) {
      if (this.values[i]) continue;
      if (this.domains[i] === 0) {
        this.m.contradictions++;
        this.rec?.emit(EV.contradiction, 0, i, 0, CONTRADICTION.rootWipeout, -1);
        this.finish('unsatisfiable', 'A cell has no legal digit, so no solution exists.');
        return;
      }
      if (popcount(this.domains[i]) === 1) this.enqueue(i);
    }
    const wiped = this.ac3();
    if (wiped >= 0) {
      this.m.contradictions++;
      this.rec?.emit(EV.contradiction, 0, wiped, 0, CONTRADICTION.rootWipeout, -1);
      this.finish('unsatisfiable', 'Arc consistency at the root left a cell with no digit, so no solution exists.');
      return;
    }
    this.phase = SELECT;
  }

  private pickCell(): number {
    if (!this.mrv) {
      for (let i = 0; i < CELLS; i++) if (this.values[i] === 0) return i;
      return -1;
    }
    let best = -1;
    let bestCount = 10;
    let ties = 0;
    for (let i = 0; i < CELLS; i++) {
      if (this.values[i] !== 0) continue;
      const k = popcount(this.options(i));
      if (k === 0) return i;
      if (k < bestCount) {
        best = i;
        bestCount = k;
        ties = 1;
      } else if (k === bestCount && this.random) {
        ties++;
        if (this.rng() * ties < 1) best = i;
      }
    }
    return best;
  }

  private select(): void {
    const cell = this.pickCell();
    if (cell < 0) {
      this.solutionsFound++;
      if (this.solutionsFound === 1) this.solution = Array.from(this.values);
      this.rec?.emit(EV.solution, this.depth, -1, this.solutionsFound);
      if (this.solutionsFound >= this.stopAfter)
        this.finish('solved', this.stopAfter > 1 ? 'Found a second solution: the puzzle is not unique.' : 'Found a solution (search stopped at the first one).');
      else this.phase = NEXT;
      return;
    }
    const d = this.depth++;
    if (this.depth > this.m.maxDepth) this.m.maxDepth = this.depth;
    this.fCell[d] = cell;
    this.fIdx[d] = 0;
    this.fAssigned[d] = 0;
    this.fillOrder(d, cell);
    this.rec?.emit(EV.selectVariable, this.depth, cell, this.options(cell), popcount(this.options(cell)));
    this.phase = NEXT;
  }

  private fillOrder(d: number, cell: number): void {
    const base = d * 9;
    // Without propagation every digit is tried (and checked); with it, only the domain.
    const mask = this.prop === 'none' ? FULL_MASK : this.domains[cell];
    let len = 0;
    for (let v = 1; v <= 9; v++) if (mask & (1 << (v - 1))) this.fOrder[base + len++] = v;
    this.fLen[d] = len;
    if (!this.lcv || len < 2) return;
    const legal = this.options(cell);
    const rank = new Uint8Array(10);
    if (this.random) {
      const perm = [1, 2, 3, 4, 5, 6, 7, 8, 9];
      for (let i = 8; i > 0; i--) {
        const j = Math.floor(this.rng() * (i + 1));
        const t = perm[i];
        perm[i] = perm[j];
        perm[j] = t;
      }
      for (let i = 0; i < 9; i++) rank[perm[i]] = i;
    } else for (let v = 1; v <= 9; v++) rank[v] = v;
    const key = new Int32Array(10);
    for (let k = 0; k < len; k++) {
      const v = this.fOrder[base + k];
      const bit = 1 << (v - 1);
      let count = 0;
      if (legal & bit) {
        for (const p of PEERS[cell]) if (this.values[p] === 0 && this.options(p) & bit) count++;
      } else count = 100; // illegal digits (no propagation) are tried last and rejected
      key[v] = count * 16 + rank[v];
    }
    for (let i = 1; i < len; i++) {
      const v = this.fOrder[base + i];
      let j = i - 1;
      while (j >= 0 && key[this.fOrder[base + j]] > key[v]) {
        this.fOrder[base + j + 1] = this.fOrder[base + j];
        j--;
      }
      this.fOrder[base + j + 1] = v;
    }
  }

  private next(): void {
    if (this.depth === 0) {
      if (this.solutionsFound > 0) this.finish('solved', 'Search exhausted every branch: the solution is unique.');
      else this.finish('unsatisfiable', 'Search exhausted every branch: no solution exists.');
      return;
    }
    const d = this.depth - 1;
    const cell = this.fCell[d];
    if (this.fAssigned[d]) this.unassign(d);
    if (this.fIdx[d] >= this.fLen[d]) {
      this.depth--;
      this.m.backtracks++;
      this.rec?.emit(EV.backtrack, this.depth, cell, 0);
      return;
    }
    const v = this.fOrder[d * 9 + this.fIdx[d]++];
    this.work++;
    this.m.valueTrials++;
    this.rec?.emit(EV.tryValue, this.depth, cell, v);
    if (this.prop === 'none') {
      this.m.consistencyChecks++;
      if (!(this.legal(cell) & (1 << (v - 1)))) {
        this.m.contradictions++;
        if (this.rec) this.rec.emit(EV.contradiction, this.depth, cell, v, CONTRADICTION.conflict, this.peerWith(cell, v));
        return;
      }
    }
    this.assign(d, cell, v);
    if (this.prop !== 'none') {
      let wiped = this.forwardCheck(cell, v);
      if (wiped < 0 && this.prop === 'mac') wiped = this.ac3();
      if (wiped >= 0) {
        this.m.contradictions++;
        this.rec?.emit(EV.contradiction, this.depth, wiped, v, CONTRADICTION.wipeout, cell);
        return;
      }
    }
    this.phase = SELECT;
  }

  private peerWith(cell: number, v: number): number {
    for (const p of PEERS[cell]) if (this.values[p] === v) return p;
    return -1;
  }

  private assign(d: number, cell: number, v: number): void {
    this.values[cell] = v;
    for (const u of CELL_UNITS[cell]) this.used[u] |= 1 << (v - 1);
    this.m.nodes++;
    this.fAssigned[d] = 1;
    this.fMark[d] = this.trailLen;
    this.rec?.emit(EV.assign, this.depth, cell, v);
  }

  private unassign(d: number): void {
    const cell = this.fCell[d];
    const v = this.values[cell];
    const mark = this.fMark[d];
    while (this.trailLen > mark) {
      const t = --this.trailLen;
      const p = this.trailCell[t];
      this.domains[p] |= this.trailBit[t];
      this.m.candidateRestorations++;
      this.rec?.emit(EV.restoreCandidate, this.depth, p, this.trailBit[t]);
    }
    this.qHead = this.qTail = 0;
    this.queued.fill(0);
    this.values[cell] = 0;
    for (const u of CELL_UNITS[cell]) this.used[u] &= ~(1 << (v - 1));
    this.fAssigned[d] = 0;
    this.rec?.emit(EV.unassign, this.depth, cell, v);
  }

  private remove(p: number, bit: number, reason: number, because: number): void {
    this.domains[p] &= ~bit;
    this.trailCell[this.trailLen] = p;
    this.trailBit[this.trailLen++] = bit;
    this.m.candidateRemovals++;
    this.rec?.emit(EV.removeCandidate, this.depth, p, bit, reason, because);
  }

  private enqueue(p: number): void {
    if (this.queued[p]) return;
    this.queued[p] = 1;
    this.queue[this.qTail++ % CELLS] = p;
  }

  /** Remove `v` from unassigned peers; returns a wiped-out cell or -1. */
  private forwardCheck(cell: number, v: number): number {
    const bit = 1 << (v - 1);
    for (const p of PEERS[cell]) {
      if (this.values[p] !== 0 || !(this.domains[p] & bit)) continue;
      this.remove(p, bit, REMOVAL.forwardCheck, cell);
      if (this.domains[p] === 0) return p;
      if (this.prop === 'mac' && popcount(this.domains[p]) === 1) this.enqueue(p);
    }
    return -1;
  }

  /**
   * AC-3 over ≠ arcs. revise(r, p) removes from r the digits with no support
   * in p, which for ≠ happens only when p's domain is a single digit, so only
   * cells that became singletons are queued. Returns a wiped-out cell or -1.
   */
  private ac3(): number {
    while (this.qHead < this.qTail) {
      const p = this.queue[this.qHead++ % CELLS];
      this.queued[p] = 0;
      if (this.values[p] !== 0) continue;
      const dm = this.domains[p];
      for (const r of PEERS[p]) {
        if (this.values[r] !== 0) continue;
        this.m.arcRevisions++;
        if (!(this.domains[r] & dm)) continue;
        this.remove(r, dm, REMOVAL.arcConsistency, p);
        if (this.domains[r] === 0) {
          this.qHead = this.qTail = 0;
          this.queued.fill(0);
          return r;
        }
        if (popcount(this.domains[r]) === 1) this.enqueue(r);
      }
    }
    this.qHead = this.qTail = 0;
    return -1;
  }

  outcome(): Outcome {
    return { status: this.status, message: this.message, solution: this.solution, solutionsFound: this.solutionsFound };
  }

  metrics(): Partial<Record<string, number>> {
    const m = this.m;
    const out: Partial<Record<string, number>> = {
      nodes: m.nodes,
      valueTrials: m.valueTrials,
      backtracks: m.backtracks,
      contradictions: m.contradictions,
      maxDepth: m.maxDepth,
      solutionsFound: this.solutionsFound,
    };
    if (this.prop === 'none') out.consistencyChecks = m.consistencyChecks;
    else {
      out.candidateRemovals = m.candidateRemovals;
      out.candidateRestorations = m.candidateRestorations;
    }
    if (this.prop === 'mac') out.arcRevisions = m.arcRevisions;
    return out;
  }

  trace(): Trace | undefined {
    if (!this.rec) return undefined;
    this.finished ??= this.rec.finish(this.prop === 'none' ? 'derived' : 'maintained', this.initialValues, this.initialDomains);
    return this.finished;
  }
}

function preset(
  id: string,
  name: string,
  summary: string,
  d: { varOrder: string; valueOrder: string; propagation: string },
): AlgorithmDef {
  return {
    id,
    name,
    family: 'csp',
    version: CSP_VERSION,
    summary,
    complete: true,
    options: cspOptions(d),
    invalidReason: cspInvalidReason,
    create: (givens, config, trace) => new CspRun(givens, config, trace),
  };
}

export const NAIVE = preset('naive', 'Naive backtracking', 'Fills the first empty cell with digits 1–9 in order, checking each against its peers, and backs up when none fit.', {
  varOrder: 'row-major',
  valueOrder: 'ascending',
  propagation: 'none',
});
export const MRV = preset('mrv', 'MRV backtracking', 'Chooses the empty cell with the fewest legal digits next (minimum remaining values).', {
  varOrder: 'mrv',
  valueOrder: 'ascending',
  propagation: 'none',
});
export const MRV_LCV = preset('mrv-lcv', 'MRV + LCV', 'MRV cell choice, trying first the digits that rule out the fewest options for neighbouring cells.', {
  varOrder: 'mrv',
  valueOrder: 'lcv',
  propagation: 'none',
});
export const FORWARD_CHECKING = preset('fc', 'Forward checking', 'MRV search that removes each placed digit from its peers’ domains, rejects a digit that empties a domain, and restores removals on backtrack.', {
  varOrder: 'mrv',
  valueOrder: 'ascending',
  propagation: 'fc',
});
export const MAC = preset('mac', 'MAC (AC-3)', 'Forward checking plus arc consistency on the pairwise ≠ constraints after every placement and at the root.', {
  varOrder: 'mrv',
  valueOrder: 'ascending',
  propagation: 'mac',
});
