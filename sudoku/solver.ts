import type { Grid } from './types';
import { CELLS, cloneGrid, candidatesMask, maskToValues, popcount } from './grid';
import type { RNG } from './rng';

// Backtracking solver with the minimum-remaining-values (MRV) heuristic. Fast
// enough for both solving and the generator's per-removal uniqueness checks.

function pickCell(g: Grid): { cell: number; mask: number } {
  let best = -1;
  let bestMask = 0;
  let bestCount = 10;
  for (let i = 0; i < CELLS; i++) {
    if (g[i] !== 0) continue;
    const m = candidatesMask(g, i);
    const c = popcount(m);
    if (c < bestCount) {
      bestCount = c;
      best = i;
      bestMask = m;
      if (c <= 1) break;
    }
  }
  return { cell: best, mask: bestMask };
}

/**
 * Solve `grid` in place. Returns true if solved. When `rng` is provided,
 * candidate values are tried in random order (used to build random solutions).
 */
export function solve(grid: Grid, rng?: RNG): boolean {
  const { cell, mask } = pickCell(grid);
  if (cell === -1) return true; // no empty cell → solved
  if (mask === 0) return false; // empty cell with no candidates → dead end
  const vals = maskToValues(mask);
  if (rng) {
    for (let i = vals.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [vals[i], vals[j]] = [vals[j], vals[i]];
    }
  }
  for (const v of vals) {
    grid[cell] = v;
    if (solve(grid, rng)) return true;
    grid[cell] = 0;
  }
  return false;
}

/** Count solutions up to `cap` (default 2, for uniqueness). Non-mutating. */
export function countSolutions(grid: Grid, cap = 2): number {
  const g = cloneGrid(grid);
  let count = 0;
  const rec = (): boolean => {
    const { cell, mask } = pickCell(g);
    if (cell === -1) {
      count++;
      return count >= cap; // stop early once cap reached
    }
    if (mask === 0) return false;
    for (const v of maskToValues(mask)) {
      g[cell] = v;
      if (rec()) {
        g[cell] = 0;
        return true;
      }
      g[cell] = 0;
    }
    return false;
  };
  rec();
  return count;
}

export function hasUniqueSolution(grid: Grid): boolean {
  return countSolutions(grid, 2) === 1;
}

/** Return the first solution as a new grid (input untouched), or null. */
export function solvedCopy(grid: Grid, rng?: RNG): Grid | null {
  const g = cloneGrid(grid);
  return solve(g, rng) ? g : null;
}
