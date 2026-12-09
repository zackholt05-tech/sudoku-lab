/**
 * Deterministic session reducer and pure command builders.
 *
 * `applyEvent` is the only way game state changes. Commands inspect a state
 * and return an `EventDraft` (or null for a no-op); the session layer stamps
 * the draft with sequence and time and feeds it back through `applyEvent`.
 * Replay uses exactly the same reducer, so live play and Review agree.
 */

import { CELLS, PEERS, type Board, decodeBoard, digitBit, encodeBoard, isFilled, isValidSolution } from '../sudoku/core';
import { hashSeed } from '../sudoku/rng';
import type {
  CellChange,
  DeductionRef,
  ErrorMode,
  EventDraft,
  InterpretationSettings,
  SettingKey,
  SolveEvent,
} from './events';
import { isBoardAction } from './events';

export type SessionStatus = 'active' | 'completed' | 'abandoned';

export interface Assistance {
  hintRequests: number;
  hintsApplied: number;
  reveals: number;
  /** Auto-candidate overlay was enabled at any point. */
  autoCandidatesUsed: boolean;
  /** Every live error mode the session ran under. */
  errorModes: ErrorMode[];
}

export interface GameState {
  sessionId: string;
  puzzleId: string;
  givens: readonly number[];
  solution: readonly number[] | null;
  values: number[];
  notes: number[];
  status: SessionStatus;
  paused: false | 'manual' | 'visibility';
  settings: InterpretationSettings;
  lastSeq: number;
  elapsedActiveMs: number;
  undoStack: number[];
  redoStack: number[];
  /**
   * Board-action changes by seq. Append-only and shared between successive
   * states (entries are never modified), so copying states stays O(81).
   */
  actions: Map<number, CellChange[]>;
  assistance: Assistance;
}

export class ReplayError extends Error {}

export interface InitialStateInput {
  sessionId: string;
  puzzleId: string;
  givens: Board;
  solution: Board | null;
}

/** State before `session_started` is applied. */
export function initialState(input: InitialStateInput): GameState {
  return {
    sessionId: input.sessionId,
    puzzleId: input.puzzleId,
    givens: input.givens.slice(),
    solution: input.solution ? input.solution.slice() : null,
    values: input.givens.slice(),
    notes: new Array<number>(CELLS).fill(0),
    status: 'active',
    paused: false,
    settings: { errorMode: 'conflicts', autoCandidates: false, noteCleanup: true, autoPause: true },
    lastSeq: -1,
    elapsedActiveMs: 0,
    undoStack: [],
    redoStack: [],
    actions: new Map(),
    assistance: { hintRequests: 0, hintsApplied: 0, reveals: 0, autoCandidatesUsed: false, errorModes: [] },
  };
}

function withMode(a: Assistance, s: InterpretationSettings): Assistance {
  const errorModes = a.errorModes.includes(s.errorMode) ? a.errorModes : [...a.errorModes, s.errorMode];
  return { ...a, errorModes, autoCandidatesUsed: a.autoCandidatesUsed || s.autoCandidates };
}

function applyChanges(state: GameState, changes: readonly CellChange[], direction: 'forward' | 'backward'): void {
  const list = direction === 'forward' ? changes : [...changes].reverse();
  for (const ch of list) {
    if (state.givens[ch.cell] !== 0) throw new ReplayError(`Event modifies given cell ${ch.cell}.`);
    const [vFrom, vTo, nFrom, nTo] =
      direction === 'forward'
        ? [ch.valueBefore, ch.valueAfter, ch.notesBefore, ch.notesAfter]
        : [ch.valueAfter, ch.valueBefore, ch.notesAfter, ch.notesBefore];
    if (state.values[ch.cell] !== vFrom || state.notes[ch.cell] !== nFrom) {
      throw new ReplayError(`Cell ${ch.cell} does not match the recorded state at this event.`);
    }
    state.values[ch.cell] = vTo;
    state.notes[ch.cell] = nTo;
  }
}

/** Apply one event. Throws ReplayError on an inconsistent stream. */
export function applyEvent(prev: GameState, e: SolveEvent): GameState {
  if (e.seq !== prev.lastSeq + 1) throw new ReplayError(`Expected seq ${prev.lastSeq + 1}, got ${e.seq}.`);
  if (e.sessionId !== prev.sessionId) throw new ReplayError('Event belongs to another session.');
  const s: GameState = {
    ...prev,
    values: prev.values.slice(),
    notes: prev.notes.slice(),
    lastSeq: e.seq,
    elapsedActiveMs: Math.max(prev.elapsedActiveMs, e.elapsedActiveMs),
  };

  if (isBoardAction(e)) {
    if (prev.status !== 'active') throw new ReplayError('Board action after the session ended.');
    applyChanges(s, e.changes, 'forward');
    s.actions.set(e.seq, e.changes);
    s.undoStack = [...prev.undoStack, e.seq];
    s.redoStack = [];
    if (e.kind === 'hint_applied') s.assistance = { ...prev.assistance, hintsApplied: prev.assistance.hintsApplied + 1 };
    if (e.kind === 'reveal_applied') s.assistance = { ...prev.assistance, reveals: prev.assistance.reveals + 1 };
    return s;
  }

  switch (e.kind) {
    case 'session_started': {
      if (prev.lastSeq !== -1) throw new ReplayError('session_started must be the first event.');
      s.settings = { ...e.settings };
      s.assistance = withMode(prev.assistance, e.settings);
      if (e.importedState) {
        const values = decodeBoard(e.importedState.values);
        for (let i = 0; i < CELLS; i++) {
          if (prev.givens[i] !== 0 && values[i] !== prev.givens[i]) throw new ReplayError('Imported state alters givens.');
        }
        s.values = values;
        s.notes = e.importedState.notes.slice();
      }
      return s;
    }
    case 'undo': {
      const top = prev.undoStack[prev.undoStack.length - 1];
      if (top !== e.targetSeq) throw new ReplayError(`Undo target ${e.targetSeq} is not the latest action.`);
      applyChanges(s, prev.actions.get(top)!, 'backward');
      s.undoStack = prev.undoStack.slice(0, -1);
      s.redoStack = [...prev.redoStack, top];
      return s;
    }
    case 'redo': {
      const top = prev.redoStack[prev.redoStack.length - 1];
      if (top !== e.targetSeq) throw new ReplayError(`Redo target ${e.targetSeq} is not the latest undone action.`);
      applyChanges(s, prev.actions.get(top)!, 'forward');
      s.redoStack = prev.redoStack.slice(0, -1);
      s.undoStack = [...prev.undoStack, top];
      return s;
    }
    case 'hint_requested':
      s.assistance = { ...prev.assistance, hintRequests: prev.assistance.hintRequests + 1 };
      return s;
    case 'pause':
      s.paused = 'manual';
      return s;
    case 'visibility_pause':
      s.paused = prev.paused || 'visibility';
      return s;
    case 'resume':
    case 'visibility_resume':
      s.paused = false;
      return s;
    case 'setting_changed': {
      s.settings = { ...prev.settings, [e.key]: e.to } as InterpretationSettings;
      s.assistance = withMode(prev.assistance, s.settings);
      return s;
    }
    case 'checkpoint': {
      if (encodeBoard(s.values) !== e.values || boardStateHash(s.values, s.notes) !== e.stateHash) {
        throw new ReplayError(`Checkpoint at seq ${e.seq} does not match the reconstructed state.`);
      }
      return s;
    }
    case 'session_completed':
      if (!isCompleteFor(s)) throw new ReplayError('Completion recorded on an unsolved board.');
      s.status = 'completed';
      s.paused = false;
      return s;
    case 'session_abandoned':
      s.status = 'abandoned';
      s.paused = false;
      return s;
  }
}

/** Hash of values + notes used by checkpoints and analysis caches. */
export function boardStateHash(values: Board, notes: readonly number[]): string {
  let s = '';
  for (let i = 0; i < CELLS; i++) s += `${values[i]}${notes[i].toString(36).padStart(2, '0')}`;
  return hashSeed(s).toString(16).padStart(8, '0') + hashSeed(`n${s}`).toString(16).padStart(8, '0');
}

/** The board is complete and valid for this session's puzzle. */
export function isCompleteFor(s: GameState): boolean {
  if (!isFilled(s.values)) return false;
  if (s.solution) return s.values.every((v, i) => v === s.solution![i]);
  return isValidSolution(s.values, s.givens);
}

/** Replay a full stream from scratch. */
export function replayEvents(input: InitialStateInput, events: readonly SolveEvent[]): GameState {
  let s = initialState(input);
  for (const e of events) s = applyEvent(s, e);
  return s;
}

// ---------------------------------------------------------------- commands

const canEdit = (s: GameState, cell: number): boolean =>
  s.status === 'active' && !s.paused && cell >= 0 && cell < CELLS && s.givens[cell] === 0;

function placementChanges(s: GameState, cell: number, value: number): CellChange[] {
  const changes: CellChange[] = [
    { cell, valueBefore: s.values[cell], valueAfter: value, notesBefore: s.notes[cell], notesAfter: 0 },
  ];
  if (s.settings.noteCleanup) {
    const bit = digitBit(value);
    for (const p of PEERS[cell]) {
      if (s.values[p] === 0 && s.notes[p] & bit) {
        changes.push({ cell: p, valueBefore: 0, valueAfter: 0, notesBefore: s.notes[p], notesAfter: s.notes[p] & ~bit });
      }
    }
  }
  return changes;
}

export function cmdPlace(s: GameState, cell: number, value: number): EventDraft | null {
  if (!canEdit(s, cell) || value < 1 || value > 9 || s.values[cell] === value) return null;
  return { kind: 'place', cell, value, previousValue: s.values[cell], changes: placementChanges(s, cell, value) };
}

export function cmdToggleNote(s: GameState, cell: number, digit: number): EventDraft | null {
  if (!canEdit(s, cell) || digit < 1 || digit > 9 || s.values[cell] !== 0) return null;
  const before = s.notes[cell];
  const after = before ^ digitBit(digit);
  return {
    kind: 'note_toggle',
    cell,
    digit,
    noteMaskBefore: before,
    noteMaskAfter: after,
    changes: [{ cell, valueBefore: 0, valueAfter: 0, notesBefore: before, notesAfter: after }],
  };
}

export function cmdErase(s: GameState, cell: number): EventDraft | null {
  if (!canEdit(s, cell)) return null;
  const v = s.values[cell];
  const n = s.notes[cell];
  if (v === 0 && n === 0) return null;
  const change: CellChange =
    v !== 0
      ? { cell, valueBefore: v, valueAfter: 0, notesBefore: n, notesAfter: n }
      : { cell, valueBefore: 0, valueAfter: 0, notesBefore: n, notesAfter: 0 };
  return { kind: 'erase', cell, previousValue: v, changes: [change] };
}

export function cmdApplyHint(s: GameState, cell: number, value: number, deduction: DeductionRef): EventDraft | null {
  if (!canEdit(s, cell) || s.values[cell] === value) return null;
  return {
    kind: 'hint_applied',
    cell,
    value,
    previousValue: s.values[cell],
    deduction,
    changes: placementChanges(s, cell, value),
  };
}

export function cmdReveal(s: GameState, cell: number): EventDraft | null {
  if (!s.solution || !canEdit(s, cell)) return null;
  const value = s.solution[cell];
  if (s.values[cell] === value) return null;
  return { kind: 'reveal_applied', cell, value, previousValue: s.values[cell], changes: placementChanges(s, cell, value) };
}

export function cmdUndo(s: GameState): EventDraft | null {
  if (s.status !== 'active' || s.paused || !s.undoStack.length) return null;
  return { kind: 'undo', targetSeq: s.undoStack[s.undoStack.length - 1] };
}

export function cmdRedo(s: GameState): EventDraft | null {
  if (s.status !== 'active' || s.paused || !s.redoStack.length) return null;
  return { kind: 'redo', targetSeq: s.redoStack[s.redoStack.length - 1] };
}

export function cmdSetting<K extends SettingKey>(s: GameState, key: K, to: InterpretationSettings[K]): EventDraft | null {
  if (s.status !== 'active' || s.settings[key] === to) return null;
  return { kind: 'setting_changed', key, from: s.settings[key], to };
}

export function cmdCheckpoint(s: GameState): EventDraft {
  return { kind: 'checkpoint', values: encodeBoard(s.values), notes: s.notes.slice(), stateHash: boardStateHash(s.values, s.notes) };
}

/** Cells whose current value differs from the verified solution. */
export function incorrectCells(s: GameState): number[] {
  if (!s.solution) return [];
  const out: number[] = [];
  for (let i = 0; i < CELLS; i++) if (s.values[i] !== 0 && s.givens[i] === 0 && s.values[i] !== s.solution[i]) out.push(i);
  return out;
}
