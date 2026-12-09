/**
 * Regenerate the Laboratory's golden solver suite
 * (src/domain/solvers/golden-data.ts).
 *
 * Every fixture is built deterministically from fixed seeds with the engine's
 * own generator and reference solver, then verified (solution count, rating,
 * minimality). The test suite re-verifies the committed data and runs every
 * solver against it. The data is committed so the suite does not change when
 * the generator does.
 *
 * Usage: npx tsx scripts/generate-solver-fixtures.ts
 */
import { writeFileSync } from 'node:fs';
import { seededPuzzle } from '../src/domain/generator/daily';
import { GENERATOR_VERSION } from '../src/domain/generator/generator';
import { ratePuzzle } from '../src/domain/deductions/rating';
import { CELLS, type MutableBoard, decodeBoard, encodeBoard, hasConflicts, rowOf } from '../src/domain/sudoku/core';
import { mulberry32, shuffle } from '../src/domain/sudoku/rng';
import { countSolutions, randomCompleteGrid } from '../src/domain/sudoku/solve';
import { NAIVE } from '../src/domain/solvers/csp';
import { LOGIC } from '../src/domain/solvers/logic';
import { runHeadless } from '../src/domain/solvers/run';

type Expect = 'unique' | 'multiple' | 'unsatisfiable' | 'invalid';
interface Fixture {
  id: string;
  label: string;
  note: string;
  givens: string;
  expect: Expect;
  solution?: string;
  rating?: string | null;
}

const count = (b: number[]) => countSolutions(b, { cap: 2 }).count;

/** Remove clues in the given order while the puzzle stays unique. The result is minimal. */
function digUnique(solution: MutableBoard, order: number[]): MutableBoard {
  const b = solution.slice();
  for (const i of order) {
    const v = b[i];
    b[i] = 0;
    if (count(b) !== 1) b[i] = v;
  }
  return b;
}

const fixtures: Fixture[] = [];
function add(f: Omit<Fixture, 'solution' | 'rating'>): void {
  const b = decodeBoard(f.givens);
  const out: Fixture = { ...f };
  if (f.expect === 'unique') {
    const r = countSolutions(b, { cap: 2 });
    if (r.count !== 1) throw new Error(`${f.id}: expected unique, found ${r.count}`);
    out.solution = encodeBoard(r.firstSolution!);
    out.rating = ratePuzzle(b).label;
  } else if (f.expect === 'multiple' && count(b) !== 2) throw new Error(`${f.id}: expected several solutions`);
  else if (f.expect === 'unsatisfiable' && (hasConflicts(b) || count(b) !== 0)) throw new Error(`${f.id}: expected locally valid and unsatisfiable`);
  else if (f.expect === 'invalid' && !hasConflicts(b)) throw new Error(`${f.id}: expected duplicate givens`);
  fixtures.push(out);
  console.log(`${f.id.padEnd(16)} ${f.expect.padEnd(14)} clues=${b.filter(Boolean).length} rating=${out.rating ?? '-'}`);
}

// Rated puzzles from the seeded generator.
for (const [target, seed] of [
  ['easy', 101],
  ['medium', 102],
  ['hard', 103],
  ['expert', 104],
] as const) {
  add({ id: `rated-${target}`, label: `${target[0].toUpperCase()}${target.slice(1)}`, note: `Seeded ${GENERATOR_VERSION} puzzle (${target}, seed ${seed}).`, givens: seededPuzzle(target, seed).givens, expect: 'unique' });
}

// A minimal unique puzzle the logic engine cannot finish (requires search).
{
  let made = false;
  for (let seed = 1; !made; seed++) {
    const rng = mulberry32(0x60_1d_00 + seed);
    const sol = randomCompleteGrid(rng);
    const b = digUnique(sol, shuffle([...Array(CELLS).keys()], rng));
    if (ratePuzzle(b).requiresSearch) {
      add({ id: 'requires-search', label: 'Requires search', note: `Minimal unique puzzle (dig seed ${seed}); the logic engine stalls on it.`, givens: encodeBoard(b), expect: 'unique' });
      made = true;
    }
  }
}

// A minimal unique puzzle that logic can solve (every given is necessary).
{
  let made = false;
  for (let seed = 1; !made; seed++) {
    const rng = mulberry32(0x31_17_00 + seed);
    const b = digUnique(randomCompleteGrid(rng), shuffle([...Array(CELLS).keys()], rng));
    if (!ratePuzzle(b).requiresSearch) {
      add({ id: 'minimal', label: 'Minimal', note: `Minimal unique puzzle (dig seed ${seed}): removing any given leaves several solutions.`, givens: encodeBoard(b), expect: 'unique' });
      made = true;
    }
  }
}

// Anti-naive: first row of the solution is 9 8 7 6 5 4 3 2 1 and the top rows are empty,
// so row-major ascending backtracking tries almost every wrong digit first.
{
  const LOW = 500_000;
  const HIGH = 4_000_000;
  let made = false;
  for (let seed = 1; seed < 400 && !made; seed++) {
    const rng = mulberry32(0xa7_11_00 + seed);
    const grid = randomCompleteGrid(rng);
    const relabel = new Array<number>(10).fill(0);
    for (let c = 0; c < 9; c++) relabel[grid[c]] = 9 - c;
    const sol = grid.map((v) => relabel[v]);
    const order = shuffle([...Array(CELLS).keys()], rng).sort((a, b) => rowOf(a) - rowOf(b));
    const b = digUnique(sol, order);
    if (b.slice(0, 9).some(Boolean)) continue;
    const r = runHeadless(NAIVE, b, { algorithmId: 'naive', options: {}, seed: 0, budget: { maxMs: 60_000 } });
    const trials = r.metrics.valueTrials ?? 0;
    console.log(`  anti-naive candidate seed ${seed}: ${r.status} ${trials} trials, ${r.elapsedComputeMs.toFixed(0)} ms`);
    if (r.status === 'solved' && trials >= LOW && trials <= HIGH) {
      add({ id: 'anti-naive', label: 'Anti-naive', note: `Solution row 1 is 987654321 and rows 1+ are dug first (seed ${seed}); naive backtracking needs ${trials.toLocaleString('en-US')} value trials.`, givens: encodeBoard(b), expect: 'unique' });
      made = true;
    }
  }
  if (!made) throw new Error('No anti-naive candidate in range.');
}

const easy = decodeBoard(fixtures[0].givens);
const easySolution = decodeBoard(fixtures[0].solution!);

// Several solutions: remove givens from the easy puzzle until it is no longer unique.
{
  const b = easy.slice();
  for (let i = 0; i < CELLS && count(b) < 2; i++) b[i] = 0;
  add({ id: 'multiple', label: 'Several solutions', note: 'The easy puzzle with its first givens removed until it has more than one solution.', givens: encodeBoard(b), expect: 'multiple' });
}

// Locally valid but unsatisfiable: one extra digit that breaks no row, column or box.
{
  const hard = decodeBoard(fixtures[2].givens);
  const sol = decodeBoard(fixtures[2].solution!);
  let made = false;
  for (let i = 0; i < CELLS && !made; i++) {
    if (hard[i]) continue;
    for (let d = 1; d <= 9 && !made; d++) {
      if (d === sol[i]) continue;
      hard[i] = d;
      if (!hasConflicts(hard) && count(hard) === 0) made = true;
      else hard[i] = 0;
    }
  }
  add({ id: 'unsatisfiable', label: 'Unsatisfiable', note: 'The hard puzzle plus one wrong digit that repeats nothing: no solution, no duplicate.', givens: encodeBoard(hard), expect: 'unsatisfiable' });
}

// Duplicate givens.
{
  const b = easy.slice();
  const firstGiven = b.findIndex(Boolean);
  const row = rowOf(firstGiven);
  const target = [...Array(9).keys()].map((c) => row * 9 + c).find((c) => !b[c])!;
  b[target] = b[firstGiven];
  add({ id: 'duplicate', label: 'Duplicate givens', note: 'The easy puzzle with a digit repeated in its row.', givens: encodeBoard(b), expect: 'invalid' });
}

add({ id: 'empty', label: 'Empty grid', note: 'No givens: every complete grid is a solution.', givens: '0'.repeat(81), expect: 'multiple' });
add({ id: 'complete', label: 'Complete grid', note: 'The easy puzzle’s solution: nothing left to search.', givens: encodeBoard(easySolution), expect: 'unique' });

// Logic outcomes are recorded for regression (logic may stall; it must never claim a wrong solve).
const withLogic = fixtures.map((f) => {
  const r = runHeadless(LOGIC, decodeBoard(f.givens), { algorithmId: 'logic', options: {}, seed: 0, budget: { maxMs: 60_000 } });
  return { ...f, logic: r.status };
});

const body = `/**
 * Golden solver suite (generated by scripts/generate-solver-fixtures.ts; do not edit).
 *
 * Generator ${GENERATOR_VERSION}. Each fixture states the expected outcome for
 * exact solvers (unique, multiple, unsatisfiable or invalid) and the recorded
 * outcome of the logic solver.
 */
import type { GoldenFixture } from './golden';

export const GOLDEN_DATA: readonly GoldenFixture[] = ${JSON.stringify(withLogic, null, 2)};
`;
writeFileSync(new URL('../src/domain/solvers/golden-data.ts', import.meta.url), body);
console.log(`wrote ${withLogic.length} fixtures`);
