/**
 * Human-style logic (`logic-1`) and the logic-then-search hybrid
 * (`hybrid-1`).
 *
 * The logic solver applies the `deduce-1` techniques one deduction at a time
 * in their fixed order and never guesses. It ends solved, stalled (no
 * supported technique applies: an honest "cannot continue", not a failure of
 * the puzzle) or unsatisfiable (sound deductions emptied a cell or a unit's
 * placements for a digit, which proves there is no solution).
 *
 * The hybrid runs the same logic until it solves or stalls, then hands the
 * remaining candidates to MRV search with forward checking. Logic and search
 * report separate counters.
 */

import { CELLS, type Board } from '../sudoku/core';
import { type CandidateState, checkState, placeDigit, stateFromBoard } from '../deductions/state';
import { ENGINE_VERSION, nextDeduction } from '../deductions/engine';
import { TECHNIQUES, type TechniqueId } from '../deductions/types';
import { CspRun } from './csp';
import type { AlgorithmDef, Outcome, OptionDef, SolverRun, TraceOptions } from './run';
import { EV, REMOVAL, type Trace, TraceRecorder } from './trace';
import type { SolverConfig } from './types';

export const LOGIC_VERSION = `logic-1+${ENGINE_VERSION}`;
export const HYBRID_VERSION = `hybrid-1+${ENGINE_VERSION}`;

const tierOption: OptionDef = {
  key: 'maxTier',
  label: 'Techniques up to tier',
  kind: 'number',
  min: 1,
  max: 4,
  default: 4,
  help: '1: singles. 2: + pointing, claiming, pairs. 3: + triples, X-Wing. 4: + Swordfish, XY-Wing.',
};

/** The `deduce-1` techniques the solver may use at a tier limit, in their fixed order. */
export const techniquesUpTo = (tier: number): TechniqueId[] => TECHNIQUES.filter((t) => t.tier <= tier).map((t) => t.id);

/** Applies deductions one per step and records every board change. */
class LogicPhase {
  readonly st: CandidateState;
  readonly values = new Uint8Array(CELLS);
  readonly domains = new Uint16Array(CELLS);
  deductions = 0;
  eliminations = 0;
  placements = 0;
  readonly byTechnique: Partial<Record<TechniqueId, number>> = {};
  ended: 'solved' | 'stalled' | 'contradiction' | null = null;
  reason = '';
  private readonly techniques: TechniqueId[];

  constructor(
    givens: Board,
    maxTier: number,
    private readonly rec: TraceRecorder | null,
  ) {
    this.st = stateFromBoard(givens);
    this.techniques = techniquesUpTo(maxTier);
    this.sync();
  }

  private sync(): void {
    for (let i = 0; i < CELLS; i++) {
      this.values[i] = this.st.values[i];
      this.domains[i] = this.st.masks[i];
    }
  }

  /** One deduction (or the end check). */
  step(): void {
    const check = checkState(this.st);
    if (check.status !== 'valid') {
      this.ended = check.status;
      this.reason = check.reason ?? '';
      if (check.status === 'contradiction') this.rec?.emit(EV.contradiction, 0, check.cells?.[0] ?? -1, 0, 0, 0);
      return;
    }
    const d = nextDeduction(this.st, { techniques: this.techniques, skipHash: true });
    if (!d) {
      this.ended = 'stalled';
      return;
    }
    this.deductions++;
    this.byTechnique[d.technique] = (this.byTechnique[d.technique] ?? 0) + 1;
    this.placements += d.placements.length;
    this.eliminations += d.eliminations.length;
    if (this.rec)
      this.rec.emit(EV.logicalDeduction, 0, d.placements[0]?.cell ?? d.eliminations[0]?.cell ?? -1, d.placements[0]?.digit ?? d.eliminations[0]?.digit ?? 0, this.rec.word(d.technique), this.rec.word(d.explanation));
    for (const p of d.placements) placeDigit(this.st, p.cell, p.digit);
    for (const e of d.eliminations) this.st.masks[e.cell] &= ~(1 << (e.digit - 1));
    this.emitDiff();
  }

  /** Emit one event per changed cell value or removed candidate, then adopt the new state. */
  private emitDiff(): void {
    for (let i = 0; i < CELLS; i++) {
      const v = this.st.values[i];
      const m = this.st.masks[i];
      if (v !== this.values[i]) {
        this.values[i] = v;
        this.rec?.emit(EV.assign, 0, i, v);
      }
      if (m !== this.domains[i]) {
        const removed = this.domains[i] & ~m;
        this.domains[i] = m;
        if (removed) this.rec?.emit(EV.removeCandidate, 0, i, removed, REMOVAL.logic, -1);
      }
    }
  }
}

class LogicRun implements SolverRun {
  readonly depth = 0;
  private readonly phase: LogicPhase;
  private readonly rec: TraceRecorder | null;
  private readonly initialValues: Uint8Array;
  private readonly initialDomains: Uint16Array;
  private finished: Trace | undefined;
  private stopped = false;

  constructor(givens: Board, config: SolverConfig, trace: TraceOptions | null) {
    let phase: LogicPhase | null = null;
    this.rec = trace ? new TraceRecorder(trace.maxEvents, () => ({ values: phase!.values, domains: phase!.domains })) : null;
    phase = new LogicPhase(givens, config.options.maxTier as number, this.rec);
    this.phase = phase;
    this.initialValues = phase.values.slice();
    this.initialDomains = phase.domains.slice();
  }

  get work(): number {
    return this.phase.deductions;
  }
  get solutionsFound(): number {
    return this.phase.ended === 'solved' ? 1 : 0;
  }

  advance(steps: number): boolean {
    for (let n = 0; n < steps && !this.phase.ended; n++) this.phase.step();
    if (this.phase.ended && !this.stopped) {
      this.stopped = true;
      this.rec?.emit(EV.stop, 0, -1, this.phase.ended === 'solved' ? 0 : this.phase.ended === 'stalled' ? 2 : 1);
    }
    return this.phase.ended !== null;
  }

  outcome(): Outcome {
    const p = this.phase;
    if (p.ended === 'solved') return { status: 'solved', solution: Array.from(p.values), solutionsFound: 1, message: 'Solved by logic alone.' };
    if (p.ended === 'contradiction')
      return { status: 'unsatisfiable', solutionsFound: 0, message: `Sound deductions reached a contradiction, which proves there is no solution. ${p.reason}`.trim() };
    return { status: 'stalled', solutionsFound: 0, message: 'No supported technique applies. The logic solver never guesses, so it stops here.' };
  }

  metrics(): Partial<Record<string, number>> {
    return { deductions: this.phase.deductions, deductionEliminations: this.phase.eliminations, deductionPlacements: this.phase.placements };
  }

  trace(): Trace | undefined {
    if (!this.rec) return undefined;
    this.finished ??= this.rec.finish('maintained', this.initialValues, this.initialDomains);
    return this.finished;
  }
}

class HybridRun implements SolverRun {
  private readonly logic: LogicPhase;
  private search: CspRun | null = null;
  private readonly rec: TraceRecorder | null;
  private readonly initialValues: Uint8Array;
  private readonly initialDomains: Uint16Array;
  private finished: Trace | undefined;
  private ended = false;

  constructor(
    private readonly givens: Board,
    private readonly config: SolverConfig,
    trace: TraceOptions | null,
  ) {
    let phase: LogicPhase | null = null;
    this.rec = trace ? new TraceRecorder(trace.maxEvents, () => ({ values: phase!.values, domains: phase!.domains })) : null;
    phase = new LogicPhase(givens, config.options.maxTier as number, this.rec);
    this.logic = phase;
    this.initialValues = phase.values.slice();
    this.initialDomains = phase.domains.slice();
  }

  get work(): number {
    return this.logic.deductions + (this.search?.work ?? 0);
  }
  get depth(): number {
    return this.search?.depth ?? 0;
  }
  get solutionsFound(): number {
    if (this.search) return this.search.solutionsFound;
    return this.logic.ended === 'solved' ? 1 : 0;
  }

  advance(steps: number): boolean {
    let n = 0;
    while (n < steps && !this.logic.ended) {
      this.logic.step();
      n++;
    }
    if (!this.logic.ended) return false;
    if (this.logic.ended !== 'stalled') {
      if (!this.ended) this.rec?.emit(EV.stop, 0, -1, this.logic.ended === 'solved' ? 0 : 1);
      this.ended = true;
      return true;
    }
    if (!this.search) {
      const cfg: SolverConfig = { ...this.config, options: { varOrder: 'mrv', valueOrder: 'ascending', propagation: 'fc', tieBreak: 'stable', stopAfter: this.config.options.stopAfter } };
      this.search = new CspRun(this.givens, cfg, null, { values: this.logic.values, domains: this.logic.domains, recorder: this.rec });
    }
    if (n < steps) this.ended = this.search.advance(steps - n);
    return this.ended;
  }

  outcome(): Outcome {
    if (this.search) {
      const o = this.search.outcome();
      return { ...o, message: `Logic stalled after ${this.logic.deductions} deductions; search finished the rest. ${o.message ?? ''}`.trim() };
    }
    if (this.logic.ended === 'solved') return { status: 'solved', solution: Array.from(this.logic.values), solutionsFound: 1, message: 'Solved by logic alone; no search was needed.' };
    return { status: 'unsatisfiable', solutionsFound: 0, message: `Sound deductions reached a contradiction, which proves there is no solution. ${this.logic.reason}`.trim() };
  }

  metrics(): Partial<Record<string, number>> {
    const s = this.search?.metrics() ?? {};
    return {
      deductions: this.logic.deductions,
      deductionEliminations: this.logic.eliminations,
      deductionPlacements: this.logic.placements,
      nodes: s.nodes ?? 0,
      valueTrials: s.valueTrials ?? 0,
      backtracks: s.backtracks ?? 0,
      contradictions: s.contradictions ?? 0,
      maxDepth: s.maxDepth ?? 0,
      candidateRemovals: s.candidateRemovals ?? 0,
      candidateRestorations: s.candidateRestorations ?? 0,
      solutionsFound: this.solutionsFound,
    };
  }

  trace(): Trace | undefined {
    if (!this.rec) return undefined;
    this.finished ??= this.rec.finish('maintained', this.initialValues, this.initialDomains);
    return this.finished;
  }
}

export const LOGIC: AlgorithmDef = {
  id: 'logic',
  name: 'Human-style logic',
  family: 'logic',
  version: LOGIC_VERSION,
  summary: 'Applies singles, intersections, subsets and fish/wing patterns in a fixed order. Never guesses: it may stall.',
  complete: false,
  options: [tierOption],
  create: (givens, config, trace) => new LogicRun(givens, config, trace),
};

export const HYBRID: AlgorithmDef = {
  id: 'hybrid',
  name: 'Logic + search',
  family: 'hybrid',
  version: HYBRID_VERSION,
  summary: 'Human-style logic until it stalls, then MRV search with forward checking from the remaining candidates.',
  complete: true,
  options: [tierOption, { key: 'stopAfter', label: 'Stop after solutions', kind: 'number', min: 1, max: 2, default: 1, help: '2 keeps searching to prove the solution unique.' }],
  create: (givens, config, trace) => new HybridRun(givens, config, trace),
};
