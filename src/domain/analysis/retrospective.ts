/**
 * Retrospective analysis of recorded actions (`review-1`).
 *
 * For the board immediately before a meaningful action, the deduction engine
 * enumerates every supported deduction available from local legal candidates
 * (the player's own notes are not used) and runs the canonical logical solve
 * to a fixpoint. The action is then classified against that evidence:
 *
 * - placements: incorrect (differs from the verified solution), placed by a
 *   single available deduction, proven within N steps of the canonical solve,
 *   or correct but not proven by the supported techniques at that state;
 * - note removals: excluded by a placed peer, proven by a single deduction,
 *   proven within N steps, consistent with the solution but unproven, or the
 *   cell's solution digit;
 * - other actions are observed only.
 *
 * Alternatives are ranked by: technique tier, canonical technique order,
 * candidate reduction (descending), then the lowest affected cell. Candidate
 * reduction = eliminations + for each placement, the cell's other candidates
 * plus the empty peers that still had the digit. The largest reduction is not
 * necessarily the best human move. Nothing here describes how the player
 * actually reasoned. States that are contradictory or have no completion get
 * no deductions at all.
 */

import { ENGINE_VERSION, applyDeduction, enumerateDeductions, nextDeduction } from '../deductions/engine';
import { type CandidateState, checkState, cloneState, stateFromBoard, stateHash } from '../deductions/state';
import { TECHNIQUES, TECHNIQUE_BY_ID, type Deduction, type TechniqueId } from '../deductions/types';
import { type Board, CELLS, PEERS, conflictCells, decodeBoard, digitBit, popcount } from '../sudoku/core';
import { type Validity, boardValidity } from '../candidates/information';

export const ANALYSIS_VERSION = 'review-1';
const ORDER: Record<TechniqueId, number> = Object.fromEntries(TECHNIQUES.map((t, i) => [t.id, i])) as Record<TechniqueId, number>;
/** Most alternatives kept per state (the total is always reported). */
export const MAX_LISTED = 200;
const MAX_ENUMERATED = 500;

export interface RankedDeduction extends Deduction {
  /** Candidates removed if this deduction were applied. */
  reduction: number;
}

export interface StateReport {
  /** Cache key: engine, analysis version and state hash. */
  key: string;
  validity: Validity;
  /** Ranked available deductions (at most MAX_LISTED). */
  deductions: RankedDeduction[];
  total: number;
  /** True when enumeration stopped at its cap. */
  truncated: boolean;
  /** Fixpoint of the canonical solve: step (1-based) at which a cell was placed, 0 = never. */
  placedStep: number[];
  /** Step at which digit d left cell c (index c * 9 + d - 1), 0 = never. */
  elimStep: number[];
  /** Techniques of the canonical solve path, in order. */
  path: TechniqueId[];
  /** Whether the canonical solve resolved every cell. */
  solvedByLogic: boolean;
}

function reductionOf(st: CandidateState, d: Deduction): number {
  let r = d.eliminations.length;
  for (const p of d.placements) {
    r += popcount(st.masks[p.cell]) - 1;
    const bit = digitBit(p.digit);
    for (const q of PEERS[p.cell]) if (!st.values[q] && st.masks[q] & bit) r++;
  }
  return r;
}

const firstCell = (d: Deduction) => Math.min(...d.placements.map((p) => p.cell), ...d.eliminations.map((e) => e.cell));

/** Deterministic ranking: simplest technique, then strongest reduction, then coordinate order. */
export function rankDeductions(st: CandidateState, ds: readonly Deduction[]): RankedDeduction[] {
  return ds
    .map((d) => ({ ...d, reduction: reductionOf(st, d) }))
    .sort(
      (a, b) =>
        TECHNIQUE_BY_ID[a.technique].tier - TECHNIQUE_BY_ID[b.technique].tier ||
        ORDER[a.technique] - ORDER[b.technique] ||
        b.reduction - a.reduction ||
        firstCell(a) - firstCell(b),
    );
}

/** Analyze one board state (values only; candidates are local legal candidates). */
export function analyzeState(values: Board, solution: Board | null): StateReport {
  const st = stateFromBoard(values);
  const key = `${ENGINE_VERSION}/${ANALYSIS_VERSION}/${stateHash(st)}`;
  const validity = boardValidity(values, solution);
  const placedStep = new Array<number>(CELLS).fill(0);
  const elimStep = new Array<number>(CELLS * 9).fill(0);
  if (validity.status !== 'valid') {
    return { key, validity, deductions: [], total: 0, truncated: false, placedStep, elimStep, path: [], solvedByLogic: validity.status === 'solved' };
  }
  const all = enumerateDeductions(st, { maxTotal: MAX_ENUMERATED });
  const ranked = rankDeductions(st, all);

  // Canonical solve to a fixpoint, recording when each digit leaves each cell.
  const run = cloneState(st);
  const path: TechniqueId[] = [];
  for (let step = 1; step <= 2000; step++) {
    if (checkState(run).status !== 'valid') break;
    const d = nextDeduction(run, { skipHash: true });
    if (!d) break;
    const before = run.masks.slice();
    const beforeValues = run.values.slice();
    applyDeduction(run, d);
    path.push(d.technique);
    for (let c = 0; c < CELLS; c++) {
      if (beforeValues[c]) continue;
      let gone = before[c] & ~run.masks[c];
      if (run.values[c]) {
        placedStep[c] = step;
        gone = before[c] & ~digitBit(run.values[c]);
      }
      for (let k = 0; k < 9; k++) if (gone & (1 << k) && !elimStep[c * 9 + k]) elimStep[c * 9 + k] = step;
    }
  }
  return {
    key,
    validity,
    deductions: ranked.slice(0, MAX_LISTED),
    total: all.length,
    truncated: all.length >= MAX_ENUMERATED,
    placedStep,
    elimStep,
    path,
    solvedByLogic: checkState(run).status === 'solved',
  };
}

/** A meaningful action and the board just before it, prepared on the main thread. */
export interface DecisionPoint {
  /** Position in the event stream. */
  index: number;
  seq: number;
  kind: 'place' | 'note-remove' | 'note-add' | 'erase' | 'undo' | 'redo' | 'hint' | 'reveal';
  cell?: number;
  digit?: number;
  /** Board values before the action (81 characters). */
  pre: string;
  /** Active time since the previous meaningful action (or start). */
  gapMs: number;
  /** A pause began inside that interval (paused time is not active time). */
  pausedDuring: boolean;
}

export type Proof =
  | { level: 'constraint' }
  | { level: 'single'; deduction: RankedDeduction }
  | { level: 'chain'; steps: number; techniques: TechniqueId[] }
  | { level: 'unproven' };

export type Verdict =
  | { kind: 'observed' }
  | { kind: 'note-added'; legal: boolean }
  | { kind: 'assisted' }
  | { kind: 'invalid-state'; reason: string }
  | { kind: 'incorrect'; conflicts: number[] }
  | { kind: 'removed-solution-digit' }
  | { kind: 'supported'; proof: Proof };

export interface ActionAnalysis {
  index: number;
  seq: number;
  kind: DecisionPoint['kind'];
  version: typeof ANALYSIS_VERSION;
  stateKey: string;
  validity: Validity['status'];
  verdict: Verdict;
  /** Ranked deductions available before the action, excluding the one matched (top 5). */
  alternatives: RankedDeduction[];
  available: number;
  truncated: boolean;
  simplest: TechniqueId | null;
  stall: { gapMs: number; excessMs: number; pausedDuring: boolean } | null;
}

const placesAt = (d: Deduction, c: number, digit: number) => d.placements.some((p) => p.cell === c && p.digit === digit);
const removes = (d: Deduction, c: number, digit: number) =>
  d.eliminations.some((e) => e.cell === c && e.digit === digit) ||
  d.placements.some((p) => (p.cell === c && p.digit !== digit) || (p.digit === digit && PEERS[c].includes(p.cell)));

/** Classify one action against the report for its pre-action state. */
export function classifyAction(p: DecisionPoint, report: StateReport, solution: Board | null, stallMs: number): ActionAnalysis {
  const pre = decodeBoard(p.pre);
  const valid = report.validity.status === 'valid';
  let verdict: Verdict = { kind: 'observed' };
  let matched: RankedDeduction | null = null;
  const c = p.cell ?? -1;
  const d = p.digit ?? 0;
  const proofFromPath = (step: number): Proof => ({ level: 'chain', steps: step, techniques: [...new Set(report.path.slice(0, step))] });

  if (p.kind === 'hint' || p.kind === 'reveal') verdict = { kind: 'assisted' };
  else if (p.kind === 'note-add') verdict = { kind: 'note-added', legal: (stateFromBoard(pre).masks[c] & digitBit(d)) !== 0 };
  else if (p.kind === 'place') {
    if (solution && solution[c] !== d) {
      const after = pre.slice();
      after[c] = d;
      const dup = conflictCells(after);
      verdict = { kind: 'incorrect', conflicts: dup.has(c) ? PEERS[c].filter((q) => after[q] === d) : [] };
    } else if (!valid) verdict = { kind: 'invalid-state', reason: 'reason' in report.validity ? report.validity.reason : 'The board had no valid analysis state.' };
    else {
      matched = report.deductions.find((x) => placesAt(x, c, d)) ?? null;
      verdict = {
        kind: 'supported',
        proof: matched ? { level: 'single', deduction: matched } : report.placedStep[c] ? proofFromPath(report.placedStep[c]) : { level: 'unproven' },
      };
    }
  } else if (p.kind === 'note-remove') {
    const legal = (stateFromBoard(pre).masks[c] & digitBit(d)) !== 0;
    if (!legal && !pre[c]) verdict = { kind: 'supported', proof: { level: 'constraint' } };
    else if (solution && solution[c] === d) verdict = { kind: 'removed-solution-digit' };
    else if (!valid) verdict = { kind: 'invalid-state', reason: 'reason' in report.validity ? report.validity.reason : 'The board had no valid analysis state.' };
    else {
      matched = report.deductions.find((x) => removes(x, c, d)) ?? null;
      const step = report.elimStep[c * 9 + d - 1];
      verdict = { kind: 'supported', proof: matched ? { level: 'single', deduction: matched } : step ? proofFromPath(step) : { level: 'unproven' } };
    }
  }

  const alternatives = valid ? report.deductions.filter((x) => x !== matched).slice(0, 5) : [];
  return {
    index: p.index,
    seq: p.seq,
    kind: p.kind,
    version: ANALYSIS_VERSION,
    stateKey: report.key,
    validity: report.validity.status,
    verdict,
    alternatives,
    available: report.total,
    truncated: report.truncated,
    simplest: report.deductions[0]?.technique ?? null,
    stall: p.gapMs > stallMs ? { gapMs: p.gapMs, excessMs: p.gapMs - stallMs, pausedDuring: p.pausedDuring } : null,
  };
}

export interface AnalysisSummary {
  version: typeof ANALYSIS_VERSION;
  analyzed: number;
  placements: Record<'single' | 'chain' | 'unproven' | 'incorrect' | 'invalid', number>;
  noteRemovals: Record<'constraint' | 'single' | 'chain' | 'unproven' | 'solution-digit' | 'invalid', number>;
  /** Simplest technique available before each placement ('none' when nothing applied, 'invalid' for invalid states). */
  simplestBeforePlacement: Partial<Record<TechniqueId | 'none' | 'invalid', number>>;
  stalls: { count: number; withSingleAvailable: number };
}

export function summarize(analyses: readonly ActionAnalysis[]): AnalysisSummary {
  const s: AnalysisSummary = {
    version: ANALYSIS_VERSION,
    analyzed: analyses.length,
    placements: { single: 0, chain: 0, unproven: 0, incorrect: 0, invalid: 0 },
    noteRemovals: { constraint: 0, single: 0, chain: 0, unproven: 0, 'solution-digit': 0, invalid: 0 },
    simplestBeforePlacement: {},
    stalls: { count: 0, withSingleAvailable: 0 },
  };
  for (const a of analyses) {
    const v = a.verdict;
    if (a.stall) {
      s.stalls.count++;
      if (a.simplest && TECHNIQUE_BY_ID[a.simplest].tier === 1) s.stalls.withSingleAvailable++;
    }
    if (a.kind === 'place') {
      const key = a.validity === 'valid' ? (a.simplest ?? 'none') : 'invalid';
      s.simplestBeforePlacement[key] = (s.simplestBeforePlacement[key] ?? 0) + 1;
      if (v.kind === 'incorrect') s.placements.incorrect++;
      else if (v.kind === 'invalid-state') s.placements.invalid++;
      else if (v.kind === 'supported' && v.proof.level !== 'constraint') s.placements[v.proof.level]++;
    } else if (a.kind === 'note-remove') {
      if (v.kind === 'removed-solution-digit') s.noteRemovals['solution-digit']++;
      else if (v.kind === 'invalid-state') s.noteRemovals.invalid++;
      else if (v.kind === 'supported') s.noteRemovals[v.proof.level]++;
    }
  }
  return s;
}
