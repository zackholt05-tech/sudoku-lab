/**
 * Session records: one attempt at one puzzle, plus summary fields that let
 * history views work without replaying every event stream.
 */

import type { DifficultyLabel, PuzzleOrigin } from '../sudoku/puzzle';
import type { PuzzleRating } from '../deductions/rating';
import type { InterpretationSettings } from './events';
import type { Assistance, SessionStatus } from './reducer';

export const SESSION_SCHEMA_VERSION = 1;

/** Frozen copy of the puzzle a session was played on. */
export interface PuzzleSnapshot {
  id: string;
  givens: string;
  solution: string | null;
  clueCount: number;
  origin: PuzzleOrigin;
  rating?: PuzzleRating;
  generator?: { version: string; seed: number; target?: DifficultyLabel };
}

export interface SessionRecord {
  schemaVersion: typeof SESSION_SCHEMA_VERSION;
  id: string;
  puzzle: PuzzleSnapshot;
  createdAt: string;
  updatedAt: string;
  status: SessionStatus;
  elapsedActiveMs: number;
  /** Seq of the last persisted event. */
  lastSeq: number;
  settingsAtStart: InterpretationSettings;
  assistance: Assistance;
  /** 1-based attempt number for this puzzle on this device. */
  attempt: number;
  /** Session this attempt restarted, if any. */
  restartOf?: string;
  /** Count of filled non-given cells at the last save (for resume lists). */
  filled: number;
  versions: { engine: string; rating: string; events: number };
  /** Present for sessions migrated from Sudoku Space storage. */
  legacy?: { source: 'sudoku-space'; note: string };
}

/** Assisted = any hint/reveal applied. Auto-candidates are tracked separately for cohorts. */
export const isAssisted = (r: Pick<SessionRecord, 'assistance'>): boolean =>
  r.assistance.hintsApplied > 0 || r.assistance.reveals > 0;

export function newSessionId(): string {
  const bytes = new Uint8Array(8);
  globalThis.crypto.getRandomValues(bytes);
  return `s-${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

/** The session Play resumes: the most recently updated active session. */
export function latestActiveSession<T extends Pick<SessionRecord, 'status' | 'updatedAt'>>(sessions: readonly T[]): T | undefined {
  return sessions.filter((s) => s.status === 'active').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
}
