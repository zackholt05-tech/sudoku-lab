/**
 * The measured view of one selected state: values, the candidate basis the
 * measures use, local legal candidates, validity, and (for valid states)
 * proof-reduced candidates from the worker. Pure, so exports and tests share it.
 */

import { INFORMATION_VERSION, type InfoTotals, type Measured, type Validity, measureCandidates } from '@/domain/candidates/information';
import { ENGINE_VERSION } from '@/domain/deductions/engine';
import { type Board, CELLS, boxOf, cellLabel, colOf, legalMasks, maskDigits, rowOf } from '@/domain/sudoku/core';
import type { SeriesPoint } from '@/workers/analysis-handlers';
import type { InfoStep, LoadedSource, Timeline } from './sources';

export interface LogicalLayer {
  masks: number[];
  totals: InfoTotals;
  /** Deductions applied to reach the fixpoint. */
  steps: number;
  solved: boolean;
}

export interface InfoView {
  values: Board;
  givens: Board;
  notes: readonly number[] | null;
  legal: number[];
  basis: number[];
  basisLabel: string;
  measured: Measured;
  validity: { status: Validity['status']; reason?: string };
  logical: LogicalLayer | null;
}

export function buildView(source: LoadedSource, step: InfoStep, point: SeriesPoint | undefined, basisLabel: string, logical: LogicalLayer | null): InfoView {
  const legal = legalMasks(step.values);
  const basis = step.masks ? step.masks.slice() : legal;
  return {
    values: step.values,
    givens: source.givens,
    notes: step.notes,
    legal,
    basis,
    basisLabel,
    measured: measureCandidates(step.values, basis, source.givens),
    validity: point ? { status: point.validity, reason: point.reason } : { status: 'unverified', reason: 'Not computed yet.' },
    logical,
  };
}

const digitsOf = (mask: number) => maskDigits(mask).join('');

export function informationJson(source: LoadedSource, timeline: Timeline, stepIndex: number, view: InfoView) {
  return {
    format: 'sudoku-lab-information',
    formatVersion: 1,
    informationVersion: INFORMATION_VERSION,
    engineVersion: ENGINE_VERSION,
    exportedAt: new Date().toISOString(),
    source: { ...source.spec, title: source.title, description: source.description, uniqueness: source.uniqueness },
    convention:
      'h = log2 k over local candidates (resolved cells 0; contradictions undefined). U = sum of h over unresolved cells: a marginal candidate-uncertainty proxy, not the entropy of the solution. U and mean h are null for states without a valid interpretation.',
    state: {
      step: stepIndex,
      label: timeline.steps[stepIndex].label,
      basis: view.basisLabel,
      values: view.values.join(''),
      givens: view.givens.join(''),
      validity: view.validity,
      totals: reportsU(view.validity.status) ? view.measured.totals : { ...view.measured.totals, U: null, meanH: null },
      logical: view.logical ? { totals: view.logical.totals, deductions: view.logical.steps, solvedByLogic: view.logical.solved } : null,
      units: view.measured.units.map((u) => ({ kind: u.unit.kind, index: u.unit.index + 1, unresolved: u.unresolved, sumK: u.sumK, U: reportsU(view.validity.status) ? u.U : null })),
      cells: view.measured.cells.map((c) => ({
        cell: cellLabel(c.cell),
        status: c.status,
        value: c.value || null,
        legal: c.value ? '' : digitsOf(view.legal[c.cell]),
        basis: c.value ? '' : digitsOf(view.basis[c.cell]),
        logical: view.logical && !c.value ? digitsOf(view.logical.masks[c.cell]) : null,
        notes: view.notes && !c.value ? digitsOf(view.notes[c.cell]) : null,
        k: c.k,
        h: c.h,
      })),
    },
    timeline: {
      mode: timeline.mode,
      basis: timeline.basis,
      points: timeline.series.map((p, i) => ({ step: i, label: timeline.steps[i].label, ...p, U: reportsU(p.validity) ? p.U : null })),
    },
  };
}

const csvCell = (v: string | number | null) => {
  const s = v === null ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csv = (rows: (string | number | null)[][]) => rows.map((r) => r.map(csvCell).join(',')).join('\n') + '\n';

/** U and mean h (board or unit) are reported only for states with a valid interpretation. */
export const reportsU = (status: Validity['status']): boolean => status === 'valid' || status === 'solved';

export function stateCsv(view: InfoView): string {
  const rows: (string | number | null)[][] = [['cell', 'row', 'col', 'box', 'status', 'value', 'given', 'legal', 'basis', 'logical', 'notes', 'k', 'h_bits']];
  for (let i = 0; i < CELLS; i++) {
    const c = view.measured.cells[i];
    rows.push([
      cellLabel(i),
      rowOf(i) + 1,
      colOf(i) + 1,
      boxOf(i) + 1,
      c.status,
      c.value || null,
      view.givens[i] ? 1 : 0,
      c.value ? '' : digitsOf(view.legal[i]),
      c.value ? '' : digitsOf(view.basis[i]),
      view.logical && !c.value ? digitsOf(view.logical.masks[i]) : null,
      view.notes && !c.value ? digitsOf(view.notes[i]) : null,
      c.k,
      c.h === null ? null : Number(c.h.toFixed(6)),
    ]);
  }
  return csv(rows);
}

export function timelineCsv(timeline: Timeline): string {
  const rows: (string | number | null)[][] = [['step', 'label', 'unresolved', 'sum_k', 'u_bits', 'validity']];
  timeline.series.forEach((p, i) => rows.push([i, timeline.steps[i].label, p.unresolved, p.sumK, reportsU(p.validity) ? Number(p.U.toFixed(6)) : null, p.validity]));
  return csv(rows);
}
