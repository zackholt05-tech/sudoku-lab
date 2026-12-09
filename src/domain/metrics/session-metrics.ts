/**
 * Per-session measures (`metrics-1`), computed by replaying the event stream
 * through the game reducer. Definitions (also in docs/metrics.md):
 *
 * Meaningful actions: place, erase, note_toggle, hint_applied, reveal_applied,
 * undo, redo. Hint requests, pauses, settings and checkpoints are not.
 *
 * Intervals: the active timeline [0, end] (end = active time of the last
 * event) is cut at every meaningful action. The opening interval (start →
 * first action) and the closing interval (last action → end) are included,
 * so the intervals sum to the active time and stall excess can never exceed it.
 *
 * - latency of an action = the interval that ends at it; placement latency
 *   uses player `place` actions only; note and erase latencies are separate.
 * - stall excess = Σ max(0, interval − T); stall count = intervals > T.
 * - interaction-time proxy = active time − stall excess (not cognitive effort).
 * - mistake = player placement whose digit differs from the verified solution
 *   (undoing it later does not remove it). conflict placement = player
 *   placement duplicating a peer's digit at that moment (reported separately).
 * - accuracy = correct player placements / player placements (hints, reveals,
 *   givens and automatic effects excluded); null without placements.
 * - manual note removals are note_toggle removals; automatic cleanup is notes
 *   removed from other cells by a placement; notes cleared from the filled cell
 *   are counted apart. Undo/redo effects are not removals.
 * - removal consistency (retrospective indicator, not proof of a method):
 *   manual removals whose digit is not the cell's solution digit.
 * - legal candidate reduction: for each correct placement of d, empty peers
 *   whose legal candidates contained d (peer reduction), and the other legal
 *   candidates of the filled cell (filled-cell reduction).
 * - progression = non-given cells holding their solution digit / non-given
 *   cells. Each interval is attributed to the band at its start: opening
 *   (< 1/3), middle (< 2/3), end. Decreases are counted as non-monotone steps.
 */

import { CELLS, PEERS, digitBit, legalMasks, popcount } from '../sudoku/core';
import { decodeBoard } from '../sudoku/core';
import type { SolveEvent } from '../sessions/events';
import { type GameState, applyEvent, initialState } from '../sessions/reducer';
import type { SessionRecord } from '../sessions/session';
import { type Describe, describe } from './stats';

export const METRICS_VERSION = 'metrics-1';
export const DEFAULT_STALL_MS = 15_000;

const MEANINGFUL = new Set(['place', 'erase', 'note_toggle', 'hint_applied', 'reveal_applied', 'undo', 'redo']);

export type TimelineKind =
  | 'place'
  | 'mistake'
  | 'erase'
  | 'note-add'
  | 'note-remove'
  | 'hint'
  | 'reveal'
  | 'undo'
  | 'redo'
  | 'hint-request'
  | 'pause'
  | 'resume'
  | 'setting'
  | 'complete'
  | 'abandon';

export interface TimelineItem {
  seq: number;
  t: number;
  kind: TimelineKind;
  cell?: number;
  value?: number;
}

export interface StallSpan {
  /** Start of the interval (last meaningful action or session start). */
  gapStart: number;
  /** Where the excess begins (gapStart + T). */
  start: number;
  end: number;
}

export interface SessionMetrics {
  version: typeof METRICS_VERSION;
  stallThresholdMs: number;
  activeMs: number;
  counts: {
    placements: number;
    hintsApplied: number;
    reveals: number;
    erasures: number;
    noteAdds: number;
    noteRemovals: number;
    autoCleanupRemovals: number;
    filledCellNoteClears: number;
    undos: number;
    redos: number;
    hintRequests: number;
    pauses: number;
  };
  mistakes: number;
  conflictPlacements: number;
  accuracy: number | null;
  firstActionMs: number | null;
  latency: { placement: Describe | null; note: Describe | null; erase: Describe | null };
  stalls: { count: number; excessMs: number; longestGapMs: number; interactionMs: number; spans: StallSpan[] };
  candidates: {
    initialLegal: number;
    peerReduction: number;
    filledReduction: number;
    removalConsistent: number;
    removalSolutionDigit: number;
    /** removalConsistent / noteRemovals, or null without manual removals or a solution. */
    removalConsistency: number | null;
  };
  segments: { openingMs: number; middleMs: number; endMs: number; nonMonotoneSteps: number };
  cells: {
    /** True where the cell was not a given (eligible for player actions). */
    eligible: boolean[];
    placements: number[];
    erasures: number[];
    noteToggles: number[];
    mistakes: number[];
    /** 1-based order in which the cell first received a digit, or null. */
    firstOrder: (number | null)[];
    /** Player placement latencies (ms) at each cell. */
    latencies: number[][];
  };
  timeline: TimelineItem[];
  candidateSeries: { t: number; legal: number; notes: number }[];
}

const sumBits = (masks: readonly number[]) => masks.reduce((a, m) => a + popcount(m), 0);

function progression(s: GameState, eligibleCount: number): number {
  if (!s.solution || !eligibleCount) return 0;
  let ok = 0;
  for (let i = 0; i < CELLS; i++) if (s.givens[i] === 0 && s.values[i] !== 0 && s.values[i] === s.solution[i]) ok++;
  return ok / eligibleCount;
}

const band = (p: number) => (p < 1 / 3 ? 0 : p < 2 / 3 ? 1 : 2);

export function computeSessionMetrics(
  record: Pick<SessionRecord, 'id' | 'puzzle'>,
  events: readonly SolveEvent[],
  stallThresholdMs = DEFAULT_STALL_MS,
): SessionMetrics {
  const givens = decodeBoard(record.puzzle.givens);
  const solution = record.puzzle.solution ? decodeBoard(record.puzzle.solution) : null;
  let s = initialState({ sessionId: record.id, puzzleId: record.puzzle.id, givens, solution });
  const eligible = givens.map((g) => g === 0);
  const eligibleCount = eligible.filter(Boolean).length;
  const zeros = () => new Array<number>(CELLS).fill(0);
  const cells: SessionMetrics['cells'] = {
    eligible,
    placements: zeros(),
    erasures: zeros(),
    noteToggles: zeros(),
    mistakes: zeros(),
    firstOrder: new Array<number | null>(CELLS).fill(null),
    latencies: Array.from({ length: CELLS }, () => []),
  };
  const counts: SessionMetrics['counts'] = {
    placements: 0,
    hintsApplied: 0,
    reveals: 0,
    erasures: 0,
    noteAdds: 0,
    noteRemovals: 0,
    autoCleanupRemovals: 0,
    filledCellNoteClears: 0,
    undos: 0,
    redos: 0,
    hintRequests: 0,
    pauses: 0,
  };
  let mistakes = 0;
  let conflictPlacements = 0;
  let removalConsistent = 0;
  let removalSolutionDigit = 0;
  let peerReduction = 0;
  let filledReduction = 0;
  let fillOrder = 0;
  let nonMonotoneSteps = 0;
  const latPlace: number[] = [];
  const latNote: number[] = [];
  const latErase: number[] = [];
  const gaps: { start: number; end: number }[] = [];
  const segMs = [0, 0, 0];
  const timeline: TimelineItem[] = [];
  const candidateSeries: SessionMetrics['candidateSeries'] = [];
  let lastBoundary = 0;
  let bandAtBoundary = 0;
  let firstActionMs: number | null = null;
  let initialLegal = 0;
  let t = 0;

  for (const e of events) {
    const before = s;
    s = applyEvent(s, e);
    t = Math.max(t, e.elapsedActiveMs);

    if (e.kind === 'session_started') {
      initialLegal = sumBits(legalMasks(s.values));
      bandAtBoundary = band(progression(s, eligibleCount));
      candidateSeries.push({ t: 0, legal: initialLegal, notes: sumBits(s.notes) });
      continue;
    }

    if (MEANINGFUL.has(e.kind)) {
      const gap = t - lastBoundary;
      gaps.push({ start: lastBoundary, end: t });
      segMs[bandAtBoundary] += gap;
      firstActionMs ??= t;
      if (e.kind === 'place') latPlace.push(gap);
      else if (e.kind === 'note_toggle') latNote.push(gap);
      else if (e.kind === 'erase') latErase.push(gap);
      lastBoundary = t;
      const pBefore = progression(before, eligibleCount);
      const pAfter = progression(s, eligibleCount);
      if (pAfter < pBefore) nonMonotoneSteps++;
      bandAtBoundary = band(pAfter);
      candidateSeries.push({ t, legal: sumBits(legalMasks(s.values)), notes: sumBits(s.notes) });
    }

    switch (e.kind) {
      case 'place':
      case 'hint_applied':
      case 'reveal_applied': {
        const d = e.value;
        const legal = legalMasks(before.values);
        const correct = solution ? solution[e.cell] === d : true;
        if (e.kind === 'place') {
          counts.placements++;
          cells.placements[e.cell]++;
          cells.latencies[e.cell].push(latPlace[latPlace.length - 1]);
          if (solution && !correct) {
            mistakes++;
            cells.mistakes[e.cell]++;
          }
          if (PEERS[e.cell].some((p) => before.values[p] === d)) conflictPlacements++;
        } else if (e.kind === 'hint_applied') counts.hintsApplied++;
        else counts.reveals++;
        if (cells.firstOrder[e.cell] === null) cells.firstOrder[e.cell] = ++fillOrder;
        if (correct) {
          for (const p of PEERS[e.cell]) if (before.values[p] === 0 && legal[p] & digitBit(d)) peerReduction++;
          filledReduction += popcount(legal[e.cell] & ~digitBit(d));
        }
        for (const ch of e.changes) {
          const removed = popcount(ch.notesBefore & ~ch.notesAfter);
          if (ch.cell === e.cell) counts.filledCellNoteClears += removed;
          else counts.autoCleanupRemovals += removed;
        }
        const kind: TimelineKind = e.kind === 'place' ? (correct ? 'place' : 'mistake') : e.kind === 'hint_applied' ? 'hint' : 'reveal';
        timeline.push({ seq: e.seq, t, kind, cell: e.cell, value: d });
        break;
      }
      case 'erase':
        counts.erasures++;
        cells.erasures[e.cell]++;
        timeline.push({ seq: e.seq, t, kind: 'erase', cell: e.cell });
        break;
      case 'note_toggle': {
        cells.noteToggles[e.cell]++;
        const removed = (e.noteMaskBefore & digitBit(e.digit)) !== 0 && (e.noteMaskAfter & digitBit(e.digit)) === 0;
        if (removed) {
          counts.noteRemovals++;
          if (solution) {
            if (solution[e.cell] === e.digit) removalSolutionDigit++;
            else removalConsistent++;
          }
        } else counts.noteAdds++;
        timeline.push({ seq: e.seq, t, kind: removed ? 'note-remove' : 'note-add', cell: e.cell, value: e.digit });
        break;
      }
      case 'undo':
      case 'redo':
        counts[e.kind === 'undo' ? 'undos' : 'redos']++;
        timeline.push({ seq: e.seq, t, kind: e.kind });
        break;
      case 'hint_requested':
        counts.hintRequests++;
        timeline.push({ seq: e.seq, t, kind: 'hint-request', ...(e.targetCell !== undefined ? { cell: e.targetCell } : {}) });
        break;
      case 'pause':
      case 'visibility_pause':
        counts.pauses++;
        timeline.push({ seq: e.seq, t, kind: 'pause' });
        break;
      case 'resume':
      case 'visibility_resume':
        timeline.push({ seq: e.seq, t, kind: 'resume' });
        break;
      case 'setting_changed':
        timeline.push({ seq: e.seq, t, kind: 'setting' });
        break;
      case 'session_completed':
        timeline.push({ seq: e.seq, t, kind: 'complete' });
        break;
      case 'session_abandoned':
        timeline.push({ seq: e.seq, t, kind: 'abandon' });
        break;
      default:
        break;
    }
  }

  // Closing interval (last action → end of active time).
  if (t > lastBoundary || !gaps.length) {
    gaps.push({ start: lastBoundary, end: t });
    segMs[bandAtBoundary] += t - lastBoundary;
  }
  const spans: StallSpan[] = [];
  let excessMs = 0;
  let longestGapMs = 0;
  for (const g of gaps) {
    const len = g.end - g.start;
    longestGapMs = Math.max(longestGapMs, len);
    if (len > stallThresholdMs) {
      excessMs += len - stallThresholdMs;
      spans.push({ gapStart: g.start, start: g.start + stallThresholdMs, end: g.end });
    }
  }
  const correctPlacements = counts.placements - mistakes;

  return {
    version: METRICS_VERSION,
    stallThresholdMs,
    activeMs: t,
    counts,
    mistakes,
    conflictPlacements,
    accuracy: solution && counts.placements ? correctPlacements / counts.placements : null,
    firstActionMs,
    latency: { placement: describe(latPlace), note: describe(latNote), erase: describe(latErase) },
    stalls: { count: spans.length, excessMs, longestGapMs, interactionMs: t - excessMs, spans },
    candidates: {
      initialLegal,
      peerReduction,
      filledReduction,
      removalConsistent,
      removalSolutionDigit,
      removalConsistency: solution && counts.noteRemovals ? removalConsistent / counts.noteRemovals : null,
    },
    segments: { openingMs: segMs[0], middleMs: segMs[1], endMs: segMs[2], nonMonotoneSteps },
    cells,
    timeline,
    candidateSeries,
  };
}
