/**
 * Turn an event draft into a full event for a given state. Kept separate from
 * the reducer so live play, migration and tests stamp events identically.
 */

import { EVENT_SCHEMA_VERSION, type EventDraft, type SolveEvent } from './events';
import type { GameState } from './reducer';

export function stampEvent(state: GameState, draft: EventDraft, elapsedActiveMs: number, wallTimeIso?: string): SolveEvent {
  return {
    ...draft,
    schemaVersion: EVENT_SCHEMA_VERSION,
    sessionId: state.sessionId,
    seq: state.lastSeq + 1,
    elapsedActiveMs: Math.max(state.elapsedActiveMs, Math.floor(elapsedActiveMs)),
    ...(wallTimeIso ? { wallTimeIso } : {}),
  } as SolveEvent;
}
