/**
 * The Laboratory's algorithm registry: every solver, its family, version,
 * options and the rule for which option combinations are valid.
 */

import { FORWARD_CHECKING, MAC, MRV, MRV_LCV, NAIVE } from './csp';
import { ALGORITHM_X, DLX } from './exact-cover';
import { HYBRID, LOGIC } from './logic';
import type { AlgorithmDef } from './run';
import { SAT } from './sat';

export const ALGORITHMS: readonly AlgorithmDef[] = [NAIVE, MRV, MRV_LCV, FORWARD_CHECKING, MAC, ALGORITHM_X, DLX, SAT, LOGIC, HYBRID];

export const ALGORITHM_BY_ID: Readonly<Record<string, AlgorithmDef>> = Object.fromEntries(ALGORITHMS.map((a) => [a.id, a]));

export function algorithm(id: string): AlgorithmDef {
  const a = ALGORITHM_BY_ID[id];
  if (!a) throw new Error(`Unknown algorithm "${id}".`);
  return a;
}

/** Default option values for an algorithm. */
export function defaultOptions(a: AlgorithmDef): Record<string, boolean | number | string> {
  return Object.fromEntries(a.options.map((o) => [o.key, o.default]));
}
