/**
 * Solve-event schema (version 1).
 *
 * Gameplay history is event-sourced: a session is its puzzle plus an ordered
 * stream of these events, applied by the pure reducer in `reducer.ts`. Events
 * record only game-relevant facts (no key streams, pointer paths or personal
 * data). Every board-changing event lists the primary cell change plus any
 * derived automatic effects, so one player action is one atomic event.
 */

import type { TechniqueId } from '../deductions/types';

export const EVENT_SCHEMA_VERSION = 1;

/** Live error-feedback modes; recorded because they affect metric cohorts. */
export type ErrorMode = 'none' | 'conflicts' | 'correctness';

/** Settings that change how a session should be interpreted. */
export interface InterpretationSettings {
  errorMode: ErrorMode;
  autoCandidates: boolean;
  noteCleanup: boolean;
  autoPause: boolean;
}

export type SettingKey = keyof InterpretationSettings;

/** One cell's before/after state. Notes are 9-bit masks (bit 0 = digit 1). */
export interface CellChange {
  cell: number;
  valueBefore: number;
  valueAfter: number;
  notesBefore: number;
  notesAfter: number;
}

interface EventBase {
  schemaVersion: typeof EVENT_SCHEMA_VERSION;
  sessionId: string;
  /** Monotonic per-session sequence (0 = session_started). */
  seq: number;
  /** Accumulated active time at the moment of the event. */
  elapsedActiveMs: number;
  /** Local calendar context only; never used for durations. */
  wallTimeIso?: string;
}

export interface SessionStartedEvent extends EventBase {
  kind: 'session_started';
  puzzleId: string;
  settings: InterpretationSettings;
  /** Present when this session continues a migrated legacy save. */
  importedState?: { values: string; notes: number[] };
}

/** Board actions: each carries the full atomic change set. */
export interface PlaceEvent extends EventBase {
  kind: 'place';
  cell: number;
  value: number;
  previousValue: number;
  /** Primary change first, then derived note cleanup on peers. */
  changes: CellChange[];
}

export interface EraseEvent extends EventBase {
  kind: 'erase';
  cell: number;
  previousValue: number;
  changes: CellChange[];
}

export interface NoteToggleEvent extends EventBase {
  kind: 'note_toggle';
  cell: number;
  digit: number;
  noteMaskBefore: number;
  noteMaskAfter: number;
  changes: CellChange[];
}

export interface DeductionRef {
  technique: TechniqueId;
  stateHash: string;
  engineVersion: string;
  /** Number of supporting deductions before the placement. */
  chainLength: number;
}

export interface HintRequestedEvent extends EventBase {
  kind: 'hint_requested';
  outcome: 'chain' | 'stalled' | 'invalid';
  deduction?: DeductionRef;
  targetCell?: number;
}

export interface HintAppliedEvent extends EventBase {
  kind: 'hint_applied';
  cell: number;
  value: number;
  previousValue: number;
  deduction: DeductionRef;
  changes: CellChange[];
}

/** A solution digit revealed without a supported logical justification. */
export interface RevealAppliedEvent extends EventBase {
  kind: 'reveal_applied';
  cell: number;
  value: number;
  previousValue: number;
  changes: CellChange[];
}

export interface UndoEvent extends EventBase {
  kind: 'undo';
  /** Seq of the board action being reverted. */
  targetSeq: number;
}

export interface RedoEvent extends EventBase {
  kind: 'redo';
  targetSeq: number;
}

export interface PauseEvent extends EventBase {
  kind: 'pause' | 'resume' | 'visibility_pause' | 'visibility_resume';
}

export interface SettingChangedEvent extends EventBase {
  kind: 'setting_changed';
  key: SettingKey;
  from: InterpretationSettings[SettingKey];
  to: InterpretationSettings[SettingKey];
}

/** Snapshot for fast seeking; validated against reconstruction during replay. */
export interface CheckpointEvent extends EventBase {
  kind: 'checkpoint';
  values: string;
  notes: number[];
  stateHash: string;
}

export interface SessionCompletedEvent extends EventBase {
  kind: 'session_completed';
}

export interface SessionAbandonedEvent extends EventBase {
  kind: 'session_abandoned';
  reason: 'replaced' | 'restarted' | 'manual';
}

export type SolveEvent =
  | SessionStartedEvent
  | PlaceEvent
  | EraseEvent
  | NoteToggleEvent
  | HintRequestedEvent
  | HintAppliedEvent
  | RevealAppliedEvent
  | UndoEvent
  | RedoEvent
  | PauseEvent
  | SettingChangedEvent
  | CheckpointEvent
  | SessionCompletedEvent
  | SessionAbandonedEvent;

export type EventKind = SolveEvent['kind'];

/** Events that change the board and can be undone. */
export type BoardAction = PlaceEvent | EraseEvent | NoteToggleEvent | HintAppliedEvent | RevealAppliedEvent;

export const BOARD_ACTION_KINDS: ReadonlySet<EventKind> = new Set([
  'place',
  'erase',
  'note_toggle',
  'hint_applied',
  'reveal_applied',
]);

export const isBoardAction = (e: SolveEvent): e is BoardAction => BOARD_ACTION_KINDS.has(e.kind);

/** Distributive Omit so each union member keeps its own fields. */
export type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** An event before the session layer stamps it with id, seq and time. */
export type EventDraft = DistributiveOmit<SolveEvent, 'schemaVersion' | 'sessionId' | 'seq' | 'elapsedActiveMs' | 'wallTimeIso'>;
