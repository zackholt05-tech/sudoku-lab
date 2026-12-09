/**
 * Session controller: the single owner of a live session outside React.
 *
 * It turns commands into stamped events, applies them through the pure
 * reducer, persists them in order, and handles the cross-cutting rules that
 * do not belong to any one component: active-time accounting, automatic
 * checkpoints, automatic completion, pause and visibility handling, periodic
 * heartbeats (so time without moves survives a closed tab) and read-only mode
 * when another tab owns the session. React subscribes via `subscribe` /
 * `getSnapshot` (compatible with useSyncExternalStore).
 */

import { ENGINE_VERSION } from '@/domain/deductions/engine';
import { RATING_VERSION } from '@/domain/deductions/rating';
import { ActiveClock, type MonotonicNow } from '@/domain/sessions/clock';
import { EVENT_SCHEMA_VERSION, type EventDraft, type InterpretationSettings, type SolveEvent, isBoardAction } from '@/domain/sessions/events';
import {
  type GameState,
  ReplayError,
  applyEvent,
  cmdCheckpoint,
  initialState,
  isCompleteFor,
  replayEvents,
} from '@/domain/sessions/reducer';
import { SESSION_SCHEMA_VERSION, type PuzzleSnapshot, type SessionRecord, newSessionId } from '@/domain/sessions/session';
import { stampEvent } from '@/domain/sessions/stamp';
import { CELLS, decodeBoard } from '@/domain/sudoku/core';
import type { PuzzleRecord } from '@/domain/sudoku/puzzle';
import type { Backend } from '@/storage/db';
import { SessionWriter } from '@/storage/repository';

/** Board actions between automatic checkpoints. */
export const CHECKPOINT_EVERY = 30;
/** Heartbeat interval for persisting active time while no events occur. */
export const HEARTBEAT_MS = 15_000;

export interface ControllerSnapshot {
  state: GameState;
  /** Another tab owns this session; commands are ignored. */
  readOnly: boolean;
  /** Last persistence failure, cleared on the next successful write. */
  saveError: string | null;
  /** Events not yet confirmed written. */
  unsaved: number;
}

export interface ControllerDeps {
  backend: Backend;
  now?: MonotonicNow;
  wallNow?: () => Date;
  /** Heartbeat interval in ms; 0 disables the timer (tests call heartbeat()). */
  heartbeatMs?: number;
  /** Called after every successful write (e.g. to broadcast to other tabs). */
  onPersisted?: (sessionId: string) => void;
}

type Listener = () => void;

export class SessionController {
  private stateValue: GameState;
  private readonly clock: ActiveClock;
  private readonly writer: SessionWriter;
  private readonly listeners = new Set<Listener>();
  private snapshot: ControllerSnapshot;
  private actionsSinceCheckpoint = 0;
  private visible = true;
  private timer: ReturnType<typeof setInterval> | null = null;
  private saveError: string | null = null;
  private readOnlyValue = false;
  private disposed = false;

  private constructor(
    private base: Omit<SessionRecord, 'status' | 'elapsedActiveMs' | 'lastSeq' | 'assistance' | 'filled' | 'updatedAt'>,
    state: GameState,
    accumulatedMs: number,
    private readonly deps: ControllerDeps,
    readOnly = false,
  ) {
    this.stateValue = state;
    this.readOnlyValue = readOnly;
    this.clock = new ActiveClock(accumulatedMs, deps.now);
    this.writer = new SessionWriter(deps.backend, (err) => {
      this.saveError = err instanceof Error ? err.message : 'Could not save progress.';
      this.emit();
    });
    this.snapshot = this.makeSnapshot();
    const hb = deps.heartbeatMs ?? HEARTBEAT_MS;
    if (hb > 0 && typeof setInterval !== 'undefined') this.timer = setInterval(() => void this.heartbeat(), hb);
    this.syncClock();
  }

  // ------------------------------------------------------------ construction

  /** Start a brand-new session on a puzzle. */
  static async start(
    puzzle: PuzzleRecord,
    settings: InterpretationSettings,
    deps: ControllerDeps,
    opts: { attempt?: number; restartOf?: string; sessionId?: string } = {},
  ): Promise<SessionController> {
    if (!puzzle.solution) throw new Error('Only puzzles with a verified unique solution can be played.');
    const id = opts.sessionId ?? newSessionId();
    const nowIso = (deps.wallNow?.() ?? new Date()).toISOString();
    const snapshot: PuzzleSnapshot = {
      id: puzzle.id,
      givens: puzzle.givens,
      solution: puzzle.solution,
      clueCount: puzzle.clueCount,
      origin: puzzle.origin,
      ...(puzzle.rating ? { rating: puzzle.rating } : {}),
      ...(puzzle.generator ? { generator: puzzle.generator } : {}),
    };
    const base = {
      schemaVersion: SESSION_SCHEMA_VERSION,
      id,
      puzzle: snapshot,
      createdAt: nowIso,
      settingsAtStart: { ...settings },
      attempt: opts.attempt ?? 1,
      ...(opts.restartOf ? { restartOf: opts.restartOf } : {}),
      versions: { engine: ENGINE_VERSION, rating: RATING_VERSION, events: EVENT_SCHEMA_VERSION },
    } as const;
    const state = initialState({ sessionId: id, puzzleId: puzzle.id, givens: decodeBoard(puzzle.givens), solution: decodeBoard(puzzle.solution) });
    const c = new SessionController(base, state, 0, deps);
    c.dispatch({ kind: 'session_started', puzzleId: puzzle.id, settings: { ...settings } });
    await c.writer.flush();
    return c;
  }

  /** Reopen a stored session by replaying its events. */
  static async open(
    backend: Backend,
    sessionId: string,
    deps: Omit<ControllerDeps, 'backend'>,
    /** Open without write access; callers enable writes once they own the session lock. */
    opts: { readOnly?: boolean } = {},
  ): Promise<{ ok: true; controller: SessionController } | { ok: false; reason: string }> {
    const stored = await backend.readSession(sessionId);
    if (!stored) return { ok: false, reason: 'This session no longer exists on this device.' };
    if ('unreadable' in stored) return { ok: false, reason: stored.unreadable };
    const { record, events } = stored;
    let state: GameState;
    try {
      state = replayEvents(
        {
          sessionId: record.id,
          puzzleId: record.puzzle.id,
          givens: decodeBoard(record.puzzle.givens),
          solution: record.puzzle.solution ? decodeBoard(record.puzzle.solution) : null,
        },
        events,
      );
    } catch (err) {
      if (err instanceof ReplayError) return { ok: false, reason: `The saved history could not be replayed: ${err.message}` };
      throw err;
    }
    const base = {
      schemaVersion: record.schemaVersion,
      id: record.id,
      puzzle: record.puzzle,
      createdAt: record.createdAt,
      settingsAtStart: record.settingsAtStart,
      attempt: record.attempt,
      versions: record.versions,
      ...(record.restartOf ? { restartOf: record.restartOf } : {}),
      ...(record.legacy ? { legacy: record.legacy } : {}),
    };
    const c = new SessionController(base, state, Math.max(record.elapsedActiveMs, state.elapsedActiveMs), { ...deps, backend }, opts.readOnly ?? false);
    // Count actions since the last checkpoint so the cadence survives reloads.
    for (let i = events.length - 1; i >= 0 && events[i].kind !== 'checkpoint'; i--) {
      if (isBoardAction(events[i])) c.actionsSinceCheckpoint++;
    }
    return { ok: true, controller: c };
  }

  // ------------------------------------------------------------ store API

  readonly subscribe = (l: Listener): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  readonly getSnapshot = (): ControllerSnapshot => this.snapshot;

  get state(): GameState {
    return this.stateValue;
  }

  get sessionId(): string {
    return this.stateValue.sessionId;
  }

  /** Frozen puzzle snapshot this session plays. */
  get puzzle(): PuzzleSnapshot {
    return this.base.puzzle;
  }

  get attempt(): number {
    return this.base.attempt;
  }

  /** Live active time in ms (read on every display tick). */
  elapsed(): number {
    return this.clock.elapsed();
  }

  // ------------------------------------------------------------ commands

  /**
   * Apply a command result. Returns the stamped event, or null when the draft
   * was a no-op or the controller cannot edit.
   */
  dispatch(draft: EventDraft | null): SolveEvent | null {
    if (!draft || this.disposed || this.readOnlyValue) return null;
    const events: SolveEvent[] = [];
    const push = (d: EventDraft) => {
      const e = stampEvent(this.stateValue, d, this.clock.elapsed(), (this.deps.wallNow?.() ?? new Date()).toISOString());
      this.stateValue = applyEvent(this.stateValue, e);
      events.push(e);
      return e;
    };
    const first = push(draft);

    if (isBoardAction(first)) {
      this.actionsSinceCheckpoint++;
      if (this.stateValue.status === 'active' && isCompleteFor(this.stateValue)) {
        this.clock.stop();
        push({ kind: 'session_completed' });
        push(cmdCheckpoint(this.stateValue));
        this.actionsSinceCheckpoint = 0;
      } else if (this.actionsSinceCheckpoint >= CHECKPOINT_EVERY) {
        push(cmdCheckpoint(this.stateValue));
        this.actionsSinceCheckpoint = 0;
      }
    }
    this.syncClock();
    this.persist(events);
    this.emit();
    return first;
  }

  pause(): void {
    if (this.stateValue.status === 'active' && !this.stateValue.paused) this.dispatch({ kind: 'pause' });
  }

  resume(): void {
    if (this.stateValue.status === 'active' && this.stateValue.paused) this.dispatch({ kind: 'resume' });
  }

  /** Page visibility changed (visibilitychange / pagehide / pageshow). */
  setVisible(visible: boolean): void {
    if (this.visible === visible) return;
    this.visible = visible;
    const s = this.stateValue;
    if (s.status === 'active' && !this.readOnlyValue) {
      if (!visible && !s.paused) this.dispatch({ kind: 'visibility_pause' });
      else if (visible && s.paused === 'visibility' && !s.settings.autoPause) this.dispatch({ kind: 'visibility_resume' });
    }
    this.syncClock();
    if (!visible) void this.heartbeat();
    this.emit();
  }

  abandon(reason: 'replaced' | 'restarted' | 'manual'): void {
    if (this.stateValue.status === 'active') {
      this.clock.stop();
      this.dispatch({ kind: 'session_abandoned', reason });
    }
  }

  /** Enter or leave read-only mode (another tab owns the session). */
  setReadOnly(readOnly: boolean): void {
    if (this.readOnlyValue === readOnly) return;
    this.readOnlyValue = readOnly;
    this.syncClock();
    this.emit();
  }

  get readOnly(): boolean {
    return this.readOnlyValue;
  }

  /** Persist the record (with current active time) without new events. */
  async heartbeat(): Promise<void> {
    if (this.disposed || this.readOnlyValue) return;
    this.persist([]);
    await this.writer.flush();
  }

  /** Resolve once all queued writes have been attempted. */
  flush(): Promise<void> {
    return this.writer.flush();
  }

  /**
   * Stop for good without saving again (the session is being deleted).
   * Resolves once writes already in flight have finished, so storage can be
   * cleared afterwards without this controller writing the session back.
   */
  async discard(): Promise<void> {
    if (this.disposed) return;
    if (this.timer) clearInterval(this.timer);
    this.clock.stop();
    this.disposed = true;
    await this.writer.flush();
    this.listeners.clear();
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    if (this.timer) clearInterval(this.timer);
    this.clock.stop();
    if (!this.readOnlyValue) this.persist([]);
    this.disposed = true;
    await this.writer.flush();
    this.listeners.clear();
  }

  // ------------------------------------------------------------ internals

  /** Run the clock exactly when the session is active, unpaused, visible and owned. */
  private syncClock(): void {
    const s = this.stateValue;
    const shouldRun = s.status === 'active' && !s.paused && this.visible && !this.readOnlyValue && !this.disposed;
    if (shouldRun) this.clock.start();
    else this.clock.stop();
  }

  private buildRecord(): SessionRecord {
    const s = this.stateValue;
    let filled = 0;
    for (let i = 0; i < CELLS; i++) if (s.givens[i] === 0 && s.values[i] !== 0) filled++;
    return {
      ...this.base,
      status: s.status,
      elapsedActiveMs: s.status === 'active' ? Math.max(this.clock.elapsed(), s.elapsedActiveMs) : s.elapsedActiveMs,
      lastSeq: s.lastSeq,
      assistance: s.assistance,
      filled,
      updatedAt: (this.deps.wallNow?.() ?? new Date()).toISOString(),
    };
  }

  private persist(events: SolveEvent[]): void {
    if (this.readOnlyValue) return;
    void this.writer.enqueue(this.buildRecord(), events).then(() => {
      if (this.writer.unsavedCount === 0) {
        if (this.saveError) {
          this.saveError = null;
          this.emit();
        }
        this.deps.onPersisted?.(this.sessionId);
      }
    });
  }

  private makeSnapshot(): ControllerSnapshot {
    return { state: this.stateValue, readOnly: this.readOnlyValue, saveError: this.saveError, unsaved: this.writer.unsavedCount };
  }

  private emit(): void {
    this.snapshot = this.makeSnapshot();
    for (const l of this.listeners) l();
  }
}

/** Next attempt number for a puzzle on this device. */
export async function nextAttempt(backend: Backend, puzzleId: string): Promise<number> {
  const { sessions } = await backend.listSessions();
  return sessions.filter((s) => s.puzzle.id === puzzleId).reduce((m, s) => Math.max(m, s.attempt), 0) + 1;
}
