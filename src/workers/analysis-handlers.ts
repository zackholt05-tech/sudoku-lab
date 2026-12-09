/**
 * Analysis worker handlers: Review's retrospective analysis and the
 * Information module's candidate measures. Long requests yield after every
 * state so cancellation and other requests are serviced promptly.
 */

import { type ActionAnalysis, type DecisionPoint, type StateReport, analyzeState, classifyAction, summarize } from '@/domain/analysis/retrospective';
import {
  type InformationResult,
  type Measured,
  type Validity,
  boardValidity,
  informationFor,
  interpretable,
  logicalCandidates,
  measureCandidates,
  stateMasks,
} from '@/domain/candidates/information';
import { applyDeduction, solveLogically } from '@/domain/deductions/engine';
import { stateFromBoard } from '@/domain/deductions/state';
import type { TechniqueId } from '@/domain/deductions/types';
import { decodeBoard, encodeBoard, legalMasks } from '@/domain/sudoku/core';
import { CancelledError, type HandlerContext } from './protocol';

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

// ----------------------------------------------------------- state cache

const CACHE_MAX = 2000;
const cache = new Map<string, StateReport>();

/** Reports are cached per engine/analysis version (in the report key's prefix), solution and board. */
function report(pre: string, solution: string | null): StateReport {
  const key = `${solution ?? '-'}|${pre}`;
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const r = analyzeState(decodeBoard(pre), solution ? decodeBoard(solution) : null);
  cache.set(key, r);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
  return r;
}

/** For tests: how many state reports are cached. */
export const analysisCacheSize = () => cache.size;

function analyzePoint(p: DecisionPoint, solution: string | null, stallMs: number): ActionAnalysis {
  return classifyAction(p, report(p.pre, solution), solution ? decodeBoard(solution) : null, stallMs);
}

// ----------------------------------------------------------- information

export interface InformationPayload {
  values: string;
  givens?: string;
  solution?: string | null;
}

export interface InformationResponse {
  legal: InformationResult;
  /** Proof-reduced candidates; null unless the state is valid (never computed on contradictions). */
  logical: (Measured & { masks: number[]; steps: number; solved: boolean; techniqueCounts: Partial<Record<TechniqueId, number>> }) | null;
}

export interface SeriesPoint {
  unresolved: number;
  sumK: number;
  U: number;
  validity: Validity['status'];
  reason?: string;
}

export interface SolverStep extends SeriesPoint {
  technique: TechniqueId;
  explanation: string;
  cells: number[];
  placements: { cell: number; digit: number }[];
  eliminations: { cell: number; digit: number }[];
  /** Board values after the step. */
  values: string;
  /** Candidate masks after the step (0 for placed cells). */
  masks: number[];
}

const point = (m: Measured, v: Validity): SeriesPoint => ({
  unresolved: m.totals.unresolved,
  sumK: m.totals.sumK,
  U: m.totals.U,
  validity: v.status,
  ...('reason' in v ? { reason: v.reason } : {}),
});

export const analysisHandlers = {
  /** Analyze every decision point of a session, streaming each result as a trace. */
  async reviewSession(p: { solution: string | null; points: DecisionPoint[]; stallMs: number }, ctx: HandlerContext) {
    const done: ActionAnalysis[] = [];
    for (let i = 0; i < p.points.length; i++) {
      if (ctx.cancelled()) throw new CancelledError();
      const a = analyzePoint(p.points[i], p.solution, p.stallMs);
      done.push(a);
      ctx.trace(a);
      ctx.progress({ done: i + 1, total: p.points.length, label: 'Analysing actions' });
      await tick();
    }
    return { summary: summarize(done), analyzed: done.length };
  },

  /** One decision point (used to answer the selected event first). */
  reviewPoint(p: { solution: string | null; point: DecisionPoint; stallMs: number }): ActionAnalysis {
    return analyzePoint(p.point, p.solution, p.stallMs);
  },

  /** The full ranked report for one board (all listed alternatives). */
  stateReport(p: { values: string; solution: string | null }): StateReport {
    return report(p.values, p.solution);
  },

  /** Local legal-candidate measures plus proof-reduced candidates when the state is valid. */
  information(p: InformationPayload): InformationResponse {
    const values = decodeBoard(p.values);
    const givens = p.givens ? decodeBoard(p.givens) : undefined;
    const legal = informationFor(values, { givens, solution: p.solution ? decodeBoard(p.solution) : null });
    if (legal.validity.status !== 'valid') return { legal, logical: null };
    const l = logicalCandidates(values);
    return { legal, logical: { ...measureCandidates(values, l.masks, givens), ...l } };
  },

  /** U and Σk at each board of a replay (validity from the verified solution when given). */
  async eventSeries(p: { states: string[]; solution: string | null }, ctx: HandlerContext): Promise<SeriesPoint[]> {
    const solution = p.solution ? decodeBoard(p.solution) : null;
    const out: SeriesPoint[] = [];
    for (let i = 0; i < p.states.length; i++) {
      if (ctx.cancelled()) throw new CancelledError();
      const values = decodeBoard(p.states[i]);
      out.push(point(measureCandidates(values, legalMasks(values)), boardValidity(values, solution)));
      if (i % 50 === 49) await tick();
    }
    return out;
  },

  /** The canonical logical solve from a valid board, measured after every step on the solver's candidate state. */
  solverSeries(p: { values: string; solution?: string | null; maxSteps?: number }): { start: SeriesPoint; steps: SolverStep[]; status: string } {
    const values = decodeBoard(p.values);
    const validity = boardValidity(values, p.solution ? decodeBoard(p.solution) : null);
    const st = stateFromBoard(values);
    const start = point(measureCandidates(values, stateMasks(st)), validity);
    if (!interpretable(validity) || validity.status === 'solved') return { start, steps: [], status: validity.status };
    const r = solveLogically(values, { maxSteps: p.maxSteps ?? 400 });
    const run = stateFromBoard(values);
    const steps: SolverStep[] = [];
    for (const d of r.steps) {
      applyDeduction(run, d);
      const masks = stateMasks(run);
      steps.push({
        ...point(measureCandidates(run.values, masks), { status: 'valid' }),
        technique: d.technique,
        explanation: d.explanation,
        cells: d.cells,
        placements: d.placements,
        eliminations: d.eliminations,
        values: encodeBoard(run.values),
        masks,
      });
    }
    if (steps.length && r.status === 'solved') steps[steps.length - 1].validity = 'solved';
    return { start, steps, status: r.status };
  },
};

export type AnalysisHandlers = typeof analysisHandlers;
