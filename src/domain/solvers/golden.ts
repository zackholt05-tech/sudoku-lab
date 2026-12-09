/**
 * The golden solver suite (`golden-1`): fixed puzzles with known outcomes,
 * shared by the solver tests, the Laboratory's puzzle picker and the
 * benchmark suite.
 */

import { GOLDEN_DATA } from './golden-data';

export const GOLDEN_VERSION = 'golden-1';

export interface GoldenFixture {
  id: string;
  label: string;
  note: string;
  givens: string;
  /** Expected outcome for exact solvers. */
  expect: 'unique' | 'multiple' | 'unsatisfiable' | 'invalid';
  /** The unique solution, when there is one. */
  solution?: string;
  /** Engine rating label (null when the puzzle requires search). */
  rating?: string | null;
  /** Recorded outcome of the logic solver at generation time. */
  logic: string;
}

export const GOLDEN: readonly GoldenFixture[] = GOLDEN_DATA;

export const goldenById = (id: string): GoldenFixture | undefined => GOLDEN.find((f) => f.id === id);
