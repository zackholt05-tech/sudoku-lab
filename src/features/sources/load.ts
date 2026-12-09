/**
 * Loads a puzzle source. Session sources are rebuilt from the stored events
 * with the game's own reducer; puzzles come from the engine worker (seeded
 * generation, import assessment) or from fixed data. Storage is only read:
 * opening a source never changes a game or its history.
 */

import { buildReplay } from '@/domain/sessions/replay';
import { latestActiveSession } from '@/domain/sessions/session';
import { EVENT_TEXT } from '@/domain/sessions/event-text';
import { goldenById } from '@/domain/solvers/golden';
import { type Board, cellLabel, decodeBoard } from '@/domain/sudoku/core';
import { DIFFICULTY_NAME } from '@/domain/sudoku/puzzle';
import type { UniquenessStatus } from '@/domain/sudoku/solve';
import { useApp } from '@/state/app-store';
import { engine } from '@/workers/engine-client';
import { loadFixture } from './fixtures';
import type { SourceSpec } from './spec';

export class SourceError extends Error {
  constructor(
    readonly title: string,
    message: string,
  ) {
    super(message);
  }
}

export const UNIQUENESS_TEXT = {
  unique: 'Unique solution (verified).',
  multiple: 'More than one solution: proof-reduced candidates keep every digit that appears in some completion.',
  unsolvable: 'No solution.',
  unknown: 'Uniqueness could not be verified within the search limit.',
} as const;

/** One recorded state of a stored session. */
export interface SessionStep {
  values: Board;
  notes: readonly number[] | null;
  label: string;
  /** Cells this event changed. */
  cells: readonly number[];
  /** Event sequence number (absent for the start). */
  seq?: number;
}

export interface PuzzleSource {
  spec: SourceSpec;
  title: string;
  description: string;
  givens: Board;
  solution: Board | null;
  uniqueness: UniquenessStatus | null;
  /** Board the source opens on. */
  values: Board;
  /** For session sources: every recorded state and the one to open at. */
  session?: { sessionId: string; steps: SessionStep[]; initialStep: number; solution: string | null };
}

async function loadSession(id: string | null, event: number | null): Promise<PuzzleSource> {
  const backend = await useApp.getState().initStorage();
  let sessionId = id;
  if (sessionId === null) {
    const { sessions } = await backend.listSessions();
    sessionId = latestActiveSession(sessions)?.id ?? null;
    if (!sessionId) throw new SourceError('No game in progress', 'There is no active game on this device. Start one in Play, or choose another source.');
  }
  const stored = await backend.readSession(sessionId);
  if (!stored) throw new SourceError('Session not found', 'No session with this ID is stored on this device.');
  if ('unreadable' in stored) throw new SourceError('This session could not be read', stored.unreadable);
  const { record } = stored;
  const replay = buildReplay(record, stored.events);
  const steps: SessionStep[] = [
    { values: replay.initial.values, notes: replay.initial.notes, label: 'Start', cells: [] },
    ...replay.frames.map((f) => {
      const e = f.event;
      const at = 'cell' in e ? ` at ${cellLabel(e.cell)}` : '';
      const before = f.index > 0 ? replay.frames[f.index - 1].state : replay.initial;
      const changed = f.state.values.flatMap((v, i) => (v !== before.values[i] || f.state.notes[i] !== before.notes[i] ? [i] : []));
      return { values: f.state.values, notes: f.state.notes, label: `#${e.seq} ${EVENT_TEXT[e.kind]}${at}`, cells: changed, seq: e.seq };
    }),
  ];
  const at = event === null ? -1 : steps.findIndex((s) => s.seq === event);
  const initialStep = at >= 0 ? at : steps.length - 1;
  const label = record.puzzle.rating?.label;
  const current = id === null;
  return {
    spec: current ? { kind: 'current' } : { kind: 'session', session: sessionId, event },
    title: current ? 'Current game · last saved state' : `Session ${sessionId}`,
    description: `${label ? DIFFICULTY_NAME[label] : 'Unrated'} puzzle, ${record.status === 'active' ? 'in progress' : record.status}. Read-only: opening it here never changes the game or its history.`,
    givens: decodeBoard(record.puzzle.givens),
    solution: record.puzzle.solution ? decodeBoard(record.puzzle.solution) : null,
    uniqueness: record.puzzle.solution ? 'unique' : null,
    values: steps[initialStep].values,
    session: { sessionId, steps, initialStep, solution: record.puzzle.solution ?? null },
  };
}

export async function loadSource(spec: SourceSpec, signal: AbortSignal): Promise<PuzzleSource> {
  switch (spec.kind) {
    case 'current':
      return loadSession(null, null);
    case 'session':
      return loadSession(spec.session, spec.event);
    case 'seed': {
      const r = await engine().request('seeded', { target: spec.target, seed: spec.seed }, { signal });
      const givens = decodeBoard(r.givens);
      return {
        spec,
        title: `Seed ${spec.seed} · ${DIFFICULTY_NAME[spec.target]} target`,
        description: `Generated deterministically (${r.generator?.version ?? 'generator'}); rated ${r.rating?.label ? DIFFICULTY_NAME[r.rating.label] : 'unrated'}, ${r.clueCount} clues. ${UNIQUENESS_TEXT[r.uniqueness]}`,
        givens,
        solution: r.solution ? decodeBoard(r.solution) : null,
        uniqueness: r.uniqueness,
        values: givens,
      };
    }
    case 'fixture': {
      const f = loadFixture(spec.name);
      return { spec, title: f.title, description: `${f.description} ${UNIQUENESS_TEXT[f.uniqueness]}`, givens: f.givens, solution: f.solution, uniqueness: f.uniqueness, values: f.values };
    }
    case 'golden': {
      const f = goldenById(spec.id);
      if (!f) throw new SourceError('Unknown suite puzzle', `No puzzle “${spec.id}” in the solver suite.`);
      const givens = decodeBoard(f.givens);
      const uniqueness: UniquenessStatus = f.expect === 'unique' ? 'unique' : f.expect === 'multiple' ? 'multiple' : 'unsolvable';
      const expectText = { unique: UNIQUENESS_TEXT.unique, multiple: 'More than one solution.', unsatisfiable: 'No solution, though no given repeats.', invalid: 'The givens repeat a digit.' }[f.expect];
      return { spec, title: `Suite · ${f.label}`, description: `${f.note} ${expectText}`, givens, solution: f.solution ? decodeBoard(f.solution) : null, uniqueness, values: givens };
    }
    case 'import': {
      const a = await engine().request('assess', { text: spec.puzzle }, { signal });
      if (!a.ok) throw new SourceError('This puzzle could not be read', a.error);
      const givens = decodeBoard(a.record.givens);
      return {
        spec,
        title: 'Pasted puzzle',
        description: `${a.record.clueCount} clues. ${a.conflicts.length ? `Givens conflict at ${a.conflicts.map(cellLabel).join(', ')}.` : UNIQUENESS_TEXT[a.record.uniqueness]}`,
        givens,
        solution: a.record.solution ? decodeBoard(a.record.solution) : null,
        uniqueness: a.record.uniqueness,
        values: givens,
      };
    }
  }
}
