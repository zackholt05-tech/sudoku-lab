/**
 * Puzzle sources shared by Information and the Laboratory, encoded in the URL
 * so any state can be linked: the current game (last saved state), a stored
 * session at an event, a seeded puzzle, a named reference board, a golden
 * solver fixture, or a pasted puzzle.
 */

import { DIFFICULTY_LABELS, type DifficultyLabel } from '@/domain/sudoku/puzzle';
import { GOLDEN } from '@/domain/solvers/golden';
import { FIXTURE_NAMES, type FixtureName } from './fixtures';

export type SourceSpec =
  | { kind: 'current' }
  | { kind: 'session'; session: string; event: number | null }
  | { kind: 'seed'; seed: number; target: DifficultyLabel }
  | { kind: 'fixture'; name: FixtureName }
  | { kind: 'golden'; id: string }
  | { kind: 'import'; puzzle: string };

/** Parse URL search parameters into a source; unknown or malformed values fall back with an error. */
export function parseSource(params: URLSearchParams, fallback: SourceSpec): { spec: SourceSpec; error?: string } {
  const kind = params.get('source');
  switch (kind) {
    case null:
      return { spec: fallback };
    case 'current':
      return { spec: { kind: 'current' } };
    case 'session': {
      const session = params.get('session');
      if (!session) return { spec: fallback, error: 'The link names no session.' };
      const ev = params.get('event');
      const event = ev !== null && /^\d+$/.test(ev) ? Number(ev) : null;
      return { spec: { kind: 'session', session, event } };
    }
    case 'seed': {
      const seed = Number(params.get('seed'));
      const target = params.get('difficulty') as DifficultyLabel;
      if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) return { spec: fallback, error: 'The seed must be a whole number from 0 to 4294967295.' };
      if (!DIFFICULTY_LABELS.includes(target)) return { spec: fallback, error: 'Unknown difficulty in the link.' };
      return { spec: { kind: 'seed', seed, target } };
    }
    case 'fixture': {
      const name = params.get('fixture') as FixtureName;
      return FIXTURE_NAMES.includes(name) ? { spec: { kind: 'fixture', name } } : { spec: fallback, error: 'Unknown fixture in the link.' };
    }
    case 'golden': {
      const id = params.get('id') ?? '';
      return GOLDEN.some((f) => f.id === id) ? { spec: { kind: 'golden', id } } : { spec: fallback, error: 'Unknown suite puzzle in the link.' };
    }
    case 'import': {
      const p = params.get('p') ?? '';
      return /^[0-9]{81}$/.test(p) ? { spec: { kind: 'import', puzzle: p } } : { spec: fallback, error: 'The pasted puzzle in the link is not 81 digits.' };
    }
    default:
      return { spec: fallback, error: `Unknown source “${kind}”.` };
  }
}

/** Query parameters for a source, e.g. `source=seed&seed=4&difficulty=hard`. */
export function sourceParams(spec: SourceSpec): URLSearchParams {
  const q = new URLSearchParams({ source: spec.kind });
  if (spec.kind === 'session') {
    q.set('session', spec.session);
    if (spec.event !== null) q.set('event', String(spec.event));
  } else if (spec.kind === 'seed') {
    q.set('seed', String(spec.seed));
    q.set('difficulty', spec.target);
  } else if (spec.kind === 'fixture') q.set('fixture', spec.name);
  else if (spec.kind === 'golden') q.set('id', spec.id);
  else if (spec.kind === 'import') q.set('p', spec.puzzle);
  return q;
}

export const sourceQuery = (spec: SourceSpec): string => `?${sourceParams(spec).toString()}`;

/** Identity of a source ignoring the session event (changing the event does not reload). */
export const sourceKey = (s: SourceSpec): string => JSON.stringify(s.kind === 'session' ? { ...s, event: null } : s);
