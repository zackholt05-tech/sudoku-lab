import { describe, expect, it } from 'vitest';
import { buildReplay } from '@/domain/sessions/replay';
import { TECHNIQUE_BY_ID } from '@/domain/deductions/types';
import { applyDeduction } from '@/domain/deductions/engine';
import { stateFromBoard } from '@/domain/deductions/state';
import { decodeBoard, digitBit } from '@/domain/sudoku/core';
import { buildSession, standardHistory } from '../../../tests/fixtures/history';
import { decisionPoints } from './points';
import { type ActionAnalysis, analyzeState, classifyAction, summarize } from './retrospective';

const STALL = 15_000;

function analyzeFixture(i: number) {
  const { record, events } = buildSession(standardHistory()[i]);
  const solution = decodeBoard(record.puzzle.solution!);
  const points = decisionPoints(buildReplay(record, events));
  const analyses: ActionAnalysis[] = [];
  const reports = new Map<string, ReturnType<typeof analyzeState>>();
  for (const p of points) {
    const report = reports.get(p.pre) ?? analyzeState(decodeBoard(p.pre), solution);
    reports.set(p.pre, report);
    analyses.push(classifyAction(p, report, solution, STALL));
  }
  return { solution, points, analyses, reports };
}

describe('retrospective analysis (review-1)', () => {
  it('every listed deduction is sound against the verified solution, for every pre-action state of every fixture', () => {
    let checked = 0;
    for (let i = 0; i < standardHistory().length; i++) {
      const { solution, reports } = analyzeFixture(i);
      for (const r of reports.values()) {
        for (const d of r.deductions) {
          for (const e of d.eliminations) expect(solution[e.cell], `${d.technique} removed the solution digit`).not.toBe(e.digit);
          for (const p of d.placements) expect(p.digit).toBe(solution[p.cell]);
          checked++;
        }
        // The fixpoint never removes a solution digit either.
        for (let c = 0; c < 81; c++) if (solution[c]) expect(r.elimStep[c * 9 + solution[c] - 1]).toBe(0);
      }
    }
    expect(checked).toBeGreaterThan(1000);
  });

  it('ranks deterministically: tiers never decrease and repeated analysis is identical', () => {
    const { reports } = analyzeFixture(3);
    for (const [pre, r] of reports) {
      const tiers = r.deductions.map((d) => TECHNIQUE_BY_ID[d.technique].tier);
      expect(tiers).toEqual([...tiers].sort((a, b) => a - b));
      expect(analyzeState(decodeBoard(pre), null)).toEqual(analyzeState(decodeBoard(pre), null));
    }
  });

  it('classifies fixture actions: incorrect placements, proven placements, and note removals', () => {
    const all = standardHistory().flatMap((_, i) => analyzeFixture(i).analyses);
    const places = all.filter((a) => a.kind === 'place');
    expect(places.some((a) => a.verdict.kind === 'incorrect')).toBe(true);
    expect(places.some((a) => a.verdict.kind === 'supported' && a.verdict.proof.level === 'single')).toBe(true);
    const removals = all.filter((a) => a.kind === 'note-remove');
    expect(removals.length).toBeGreaterThan(0);
    const s = summarize(all);
    expect(Object.values(s.placements).reduce((a, b) => a + b, 0)).toBe(places.length);
    expect(Object.values(s.simplestBeforePlacement).reduce((a, b) => a + (b ?? 0), 0)).toBe(places.length);
  });

  it('a single-deduction match really places the played digit in the played cell', () => {
    for (let i = 0; i < standardHistory().length; i++) {
      const { analyses, points } = analyzeFixture(i);
      for (const a of analyses) {
        if (a.kind !== 'place' || a.verdict.kind !== 'supported' || a.verdict.proof.level !== 'single') continue;
        const p = points.find((x) => x.index === a.index)!;
        expect(a.verdict.proof.deduction.placements).toContainEqual({ cell: p.cell, digit: p.digit });
      }
    }
  });

  it('suppresses all deductions on states without a completion', () => {
    const { analyses } = (() => {
      for (let i = 0; i < standardHistory().length; i++) {
        const r = analyzeFixture(i);
        if (r.analyses.some((a) => a.validity === 'no-completion')) return r;
      }
      throw new Error('no fixture reaches an invalid state');
    })();
    const invalid = analyses.filter((a) => a.validity === 'no-completion');
    expect(invalid.length).toBeGreaterThan(0);
    for (const a of invalid) {
      expect(a.alternatives).toEqual([]);
      expect(a.available).toBe(0);
      if (a.kind === 'place' && a.verdict.kind !== 'incorrect') expect(a.verdict.kind).toBe('invalid-state');
    }
  });

  it('proof levels for note removals are sound: a proven removal never removes the solution digit', () => {
    const { analyses, points, solution } = analyzeFixture(0);
    for (const a of analyses) {
      if (a.kind !== 'note-remove' || a.verdict.kind !== 'supported') continue;
      const p = points.find((x) => x.index === a.index)!;
      expect(solution[p.cell!]).not.toBe(p.digit);
      if (a.verdict.proof.level === 'single') {
        // Applying the matched deduction removes that digit from that cell.
        const st = stateFromBoard(decodeBoard(p.pre));
        applyDeduction(st, a.verdict.proof.deduction);
        expect(st.values[p.cell!] !== 0 || (st.masks[p.cell!] & digitBit(p.digit!)) === 0).toBe(true);
        if (st.values[p.cell!]) expect(st.values[p.cell!]).not.toBe(p.digit);
      }
    }
  });

  it('measures analysis cost on the longest fixture', () => {
    const specs = standardHistory();
    const longest = specs.reduce((best, _, i) => (buildSession(specs[i]).events.length > buildSession(specs[best]).events.length ? i : best), 0);
    const t = performance.now();
    const { reports } = analyzeFixture(longest);
    const ms = performance.now() - t;
    console.info(`analysis: ${reports.size} states in ${ms.toFixed(0)} ms (${(ms / Math.max(1, reports.size)).toFixed(1)} ms/state)`);
    expect(ms / Math.max(1, reports.size)).toBeLessThan(100);
  });
});
