/**
 * Replay model (Review, Information): every event's resulting state, reconstructed from
 * the initial puzzle by the same reducer the game uses (never from the live
 * game), plus the observed facts and retrospective checks for each event.
 */

import { CELLS, PEERS, decodeBoard } from '../sudoku/core';
import type { CellChange, SolveEvent } from './events';
import { type GameState, applyEvent, initialState } from './reducer';
import type { SessionRecord } from './session';

const MEANINGFUL = new Set<SolveEvent['kind']>(['place', 'erase', 'note_toggle', 'hint_applied', 'reveal_applied', 'undo', 'redo']);

export interface ReplayFrame {
  /** Position in the stream (equals the event's seq for intact streams). */
  index: number;
  event: SolveEvent;
  /** State after the event. */
  state: GameState;
  /** Active time since the previous meaningful action (or session start); null for non-actions. */
  gapMs: number | null;
}

export interface Replay {
  /** State before the first event (empty puzzle, no settings applied). */
  initial: GameState;
  frames: ReplayFrame[];
  openCells: number;
}

export function buildReplay(record: Pick<SessionRecord, 'id' | 'puzzle'>, events: readonly SolveEvent[]): Replay {
  const givens = decodeBoard(record.puzzle.givens);
  const solution = record.puzzle.solution ? decodeBoard(record.puzzle.solution) : null;
  const initial = initialState({ sessionId: record.id, puzzleId: record.puzzle.id, givens, solution });
  const frames: ReplayFrame[] = [];
  let s = initial;
  let lastAction = 0;
  events.forEach((e, index) => {
    s = applyEvent(s, e);
    let gapMs: number | null = null;
    if (MEANINGFUL.has(e.kind)) {
      gapMs = e.elapsedActiveMs - lastAction;
      lastAction = e.elapsedActiveMs;
    }
    frames.push({ index, event: e, state: s, gapMs });
  });
  return { initial, frames, openCells: givens.filter((v) => v === 0).length };
}

/** Board changes an event caused (undo reverses the target's changes; redo re-applies them). */
export function effectsOf(frame: ReplayFrame, before: GameState): CellChange[] {
  const e = frame.event;
  if ('changes' in e) return e.changes;
  if (e.kind === 'undo' || e.kind === 'redo') {
    const target = before.actions.get(e.targetSeq) ?? frame.state.actions.get(e.targetSeq) ?? [];
    return e.kind === 'redo'
      ? target
      : target.map((c) => ({ cell: c.cell, valueBefore: c.valueAfter, valueAfter: c.valueBefore, notesBefore: c.notesAfter, notesAfter: c.notesBefore }));
  }
  return [];
}

export type Correctness = 'correct' | 'incorrect' | 'unknown';

export interface Derived {
  /** For digit placements: agreement with the verified solution. */
  correctness: Correctness | null;
  /** Peers holding the same digit right after the placement. */
  conflicts: number[];
  /** Part of the gap beyond the stall threshold. */
  stallExcessMs: number;
  /** Open cells holding their solution digit after the event. */
  solved: number;
}

export function derive(frame: ReplayFrame, stallMs: number): Derived {
  const s = frame.state;
  const e = frame.event;
  let correctness: Correctness | null = null;
  let conflicts: number[] = [];
  if (e.kind === 'place' || e.kind === 'hint_applied' || e.kind === 'reveal_applied') {
    correctness = s.solution ? (s.solution[e.cell] === e.value ? 'correct' : 'incorrect') : 'unknown';
    conflicts = PEERS[e.cell].filter((p) => s.values[p] === e.value);
  }
  let solved = 0;
  if (s.solution) for (let i = 0; i < CELLS; i++) if (!s.givens[i] && s.values[i] && s.values[i] === s.solution[i]) solved++;
  return { correctness, conflicts, stallExcessMs: frame.gapMs === null ? 0 : Math.max(0, frame.gapMs - stallMs), solved };
}

export type NotableKind = 'mistake' | 'hint' | 'reveal' | 'stall' | 'pause' | 'undo' | 'end';

/** Events worth jumping to, in stream order. */
export function notableEvents(replay: Replay, stallMs: number): { index: number; kind: NotableKind }[] {
  const out: { index: number; kind: NotableKind }[] = [];
  for (const f of replay.frames) {
    const e = f.event;
    if (f.gapMs !== null && f.gapMs > stallMs) out.push({ index: f.index, kind: 'stall' });
    if (e.kind === 'place' && f.state.solution && f.state.solution[e.cell] !== e.value) out.push({ index: f.index, kind: 'mistake' });
    else if (e.kind === 'hint_applied' || e.kind === 'hint_requested') out.push({ index: f.index, kind: 'hint' });
    else if (e.kind === 'reveal_applied') out.push({ index: f.index, kind: 'reveal' });
    else if (e.kind === 'pause' || e.kind === 'visibility_pause') out.push({ index: f.index, kind: 'pause' });
    else if (e.kind === 'undo') out.push({ index: f.index, kind: 'undo' });
    else if (e.kind === 'session_completed' || e.kind === 'session_abandoned') out.push({ index: f.index, kind: 'end' });
  }
  return out;
}

/** Cells whose digit disagrees with the verified solution in a state. */
export function incorrectIn(s: GameState): Set<number> {
  const out = new Set<number>();
  if (s.solution) for (let i = 0; i < CELLS; i++) if (!s.givens[i] && s.values[i] && s.values[i] !== s.solution[i]) out.add(i);
  return out;
}
