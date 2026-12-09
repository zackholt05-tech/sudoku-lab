/**
 * Deterministic solve-history fixtures for tests: sessions are produced by
 * driving the real reducer with seeded moves on bank puzzles, then packaged as
 * a Sudoku Lab export bundle (the format the app's Import accepts and verifies).
 */

import { bankPick } from '@/domain/generator/bank';
import type { InterpretationSettings, SolveEvent } from '@/domain/sessions/events';
import { type GameState, applyEvent, cmdErase, cmdPlace, cmdToggleNote, cmdUndo, initialState } from '@/domain/sessions/reducer';
import { SESSION_SCHEMA_VERSION, type SessionRecord } from '@/domain/sessions/session';
import { stampEvent } from '@/domain/sessions/stamp';
import { decodeBoard } from '@/domain/sudoku/core';
import type { DifficultyLabel } from '@/domain/sudoku/puzzle';
import { mulberry32, randInt, shuffle } from '@/domain/sudoku/rng';

export interface FixtureSpec {
  id: string;
  label: DifficultyLabel;
  /** Bank pick seed (same seed + label = same puzzle). */
  puzzleSeed: number;
  /** Move-timing seed. */
  seed: number;
  /** ISO date-time the session starts. */
  start: string;
  /** Typical active ms between moves. */
  tempoMs: number;
  mistakes: number;
  notes: boolean;
  /** Abandon after this fraction of the empty cells (default: finish). */
  abandonAt?: number;
  attempt?: number;
}

const SETTINGS: InterpretationSettings = { errorMode: 'none', autoCandidates: false, noteCleanup: true, autoPause: true };

export function buildSession(spec: FixtureSpec): { record: SessionRecord; events: SolveEvent[] } {
  const puzzle = bankPick(spec.label, spec.puzzleSeed);
  const givens = decodeBoard(puzzle.givens);
  const solution = decodeBoard(puzzle.solution!);
  const rng = mulberry32(spec.seed);
  const startMs = Date.parse(spec.start);
  let s: GameState = initialState({ sessionId: spec.id, puzzleId: puzzle.id, givens, solution });
  const events: SolveEvent[] = [];
  let t = 0;
  const push = (draft: Parameters<typeof stampEvent>[1] | null) => {
    if (!draft) throw new Error(`fixture ${spec.id}: command rejected at t=${t}`);
    const e = stampEvent(s, draft, t, new Date(startMs + t).toISOString());
    s = applyEvent(s, e);
    events.push(e);
  };
  const tick = (scale = 1) => {
    t += Math.round(spec.tempoMs * scale * (0.35 + rng() * 1.3));
    if (rng() < 0.05) t += 18_000 + randInt(rng, 30_000); // an occasional long gap
  };

  push({ kind: 'session_started', puzzleId: puzzle.id, settings: SETTINGS });
  const empties = shuffle(
    givens.flatMap((v, i) => (v ? [] : [i])),
    rng,
  );
  const stopAfter = spec.abandonAt === undefined ? empties.length : Math.floor(empties.length * spec.abandonAt);
  let mistakesLeft = spec.mistakes;
  empties.slice(0, stopAfter).forEach((cell, k) => {
    const sol = solution[cell];
    if (spec.notes && rng() < 0.3) {
      const other = ((sol + randInt(rng, 8)) % 9) + 1;
      tick(0.3);
      push(cmdToggleNote(s, cell, sol));
      if (other !== sol) {
        tick(0.3);
        push(cmdToggleNote(s, cell, other));
        tick(0.3);
        push(cmdToggleNote(s, cell, other));
      }
    }
    if (mistakesLeft > 0 && rng() < (spec.mistakes * 2.5) / empties.length) {
      mistakesLeft--;
      tick();
      push(cmdPlace(s, cell, (sol % 9) + 1));
      tick(0.4);
      push(k % 2 ? cmdUndo(s) : cmdErase(s, cell));
    }
    tick();
    push(cmdPlace(s, cell, sol));
  });
  if (spec.abandonAt === undefined) {
    push({ kind: 'session_completed' });
  } else {
    tick();
    push({ kind: 'session_abandoned', reason: 'manual' });
  }

  const record: SessionRecord = {
    schemaVersion: SESSION_SCHEMA_VERSION,
    id: spec.id,
    puzzle: {
      id: puzzle.id,
      givens: puzzle.givens,
      solution: puzzle.solution,
      clueCount: puzzle.clueCount,
      origin: puzzle.origin,
      rating: puzzle.rating,
      generator: puzzle.generator,
    },
    createdAt: new Date(startMs).toISOString(),
    updatedAt: new Date(startMs + t).toISOString(),
    status: s.status,
    elapsedActiveMs: s.elapsedActiveMs,
    lastSeq: s.lastSeq,
    settingsAtStart: SETTINGS,
    assistance: s.assistance,
    attempt: spec.attempt ?? 1,
    filled: s.values.filter((v, i) => v && !givens[i]).length,
    versions: { engine: 'deduce-1', rating: 'rating-1', events: 1 },
  };
  return { record, events };
}

const hex = (n: number) => `s-${n.toString(16).padStart(16, '0')}`;

/** A small, varied history: improving Easy times, Medium and Hard results, an abandoned game and a repeat attempt. */
export function standardHistory(): FixtureSpec[] {
  const specs: FixtureSpec[] = [];
  let n = 1;
  const day = (d: number, h = 18) => `2026-11-${String(d).padStart(2, '0')}T${String(h).padStart(2, '0')}:00:00.000Z`;
  for (let i = 0; i < 8; i++)
    specs.push({ id: hex(n++), label: 'easy', puzzleSeed: i, seed: 100 + i, start: day(2 + i * 3), tempoMs: 9000 - i * 600, mistakes: i % 3 === 0 ? 1 : 0, notes: i % 2 === 0 });
  for (let i = 0; i < 5; i++)
    specs.push({ id: hex(n++), label: 'medium', puzzleSeed: i, seed: 200 + i, start: day(4 + i * 4, 20), tempoMs: 12_000 - i * 500, mistakes: 1 + (i % 2), notes: true });
  for (let i = 0; i < 2; i++)
    specs.push({ id: hex(n++), label: 'hard', puzzleSeed: i, seed: 300 + i, start: day(10 + i * 9, 21), tempoMs: 15_000, mistakes: 2, notes: true });
  specs.push({ id: hex(n++), label: 'medium', puzzleSeed: 7, seed: 400, start: day(25, 19), tempoMs: 11_000, mistakes: 1, notes: true, abandonAt: 0.4 });
  specs.push({ id: hex(n++), label: 'easy', puzzleSeed: 0, seed: 500, start: day(27, 19), tempoMs: 5000, mistakes: 0, notes: false, attempt: 2 });
  return specs;
}

export function historyBundle(specs: FixtureSpec[] = standardHistory()) {
  return {
    format: 'sudoku-lab-export' as const,
    version: 1 as const,
    exportedAt: '2026-12-01T00:00:00.000Z',
    sessions: specs.map(buildSession),
  };
}
