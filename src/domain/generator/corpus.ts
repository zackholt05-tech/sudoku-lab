/**
 * Research corpus, format `corpus-1`: seeded, verified-unique puzzles for
 * training and evaluating the neural models, with grouped, stratified splits.
 *
 * Generation (a pure function of the config):
 * 1. Main stream: for each index, a seeded complete grid is dug (gen-2's
 *    uniqueness-preserving dig) down to a per-record clue floor drawn from
 *    [floorMin, floorMax], then rated with rating-1. No target filter, so the
 *    corpus keeps the generator's natural difficulty mix.
 * 2. Every record's group is its solution grid's canonical key, so puzzles
 *    from equivalent grids share a group and never straddle splits.
 * 3. Logic-solvable main puzzles are split train/val/test, stratified by
 *    (rating label, clue band) and ordered by a seeded hash of the group.
 * 4. Puzzles rating-1 cannot finish ("requires search") are never trained
 *    on; up to `oodSearchCap` of them form the difficulty-shift cohort.
 * 5. A second, independently seeded stream supplies the seed-shift cohort
 *    (logic-solvable only), skipping any group already used.
 *
 * Canonical key limits: grids are compared under transposition, band and
 * stack permutations, and digit relabeling (72 geometric variants). Row
 * permutations within a band and column permutations within a stack are not
 * covered, so this is not full isomorphism detection. Independent random
 * grids collide with negligible probability; the key exists to make the
 * grouping rule explicit and to catch duplicates, not to prove their absence.
 */

import { type Board, CELLS, decodeBoard, encodeBoard, isValidSolution } from '../sudoku/core';
import { hashSeed, mulberry32, randInt, shuffle } from '../sudoku/rng';
import { randomCompleteGrid, uniqueness } from '../sudoku/solve';
import { sha256Hex } from '../sudoku/sha256';
import { type DifficultyLabel, puzzleIdOf } from '../sudoku/puzzle';
import { RATING_VERSION, ratePuzzle } from '../deductions/rating';
import { GENERATOR_VERSION, digPuzzle } from './generator';

export const CORPUS_FORMAT = 'corpus-1';

export type CorpusSplit = 'train' | 'val' | 'test' | 'ood-search' | 'seed-shift';
export const CORPUS_SPLITS: readonly CorpusSplit[] = ['train', 'val', 'test', 'ood-search', 'seed-shift'];

export interface CorpusConfig {
  id: string;
  seed: number;
  main: { attempts: number; floorMin: number; floorMax: number };
  seedShift: { seed: number; count: number; maxAttempts: number };
  split: { train: number; val: number; test: number };
  oodSearchCap: number;
  /** Inclusive clue-count bands used for stratification and reporting. */
  clueBands: readonly (readonly [number, number])[];
}

/** One corpus line. Field names are snake_case for the Python loader. */
export interface CorpusRecord {
  id: string;
  givens: string;
  solution: string;
  clues: number;
  label: DifficultyLabel | null;
  requires_search: boolean;
  hardest_tier: number;
  hardest_technique: string | null;
  techniques: Record<string, number>;
  stream: 'main' | 'seed-shift';
  index: number;
  seed: number;
  floor: number;
  group: string;
  split: CorpusSplit;
}

export interface CorpusStats {
  attempts: { main: number; seedShift: number };
  duplicateGivensDropped: number;
  requiresSearchUnused: number;
  bySplit: Record<CorpusSplit, number>;
  byLabel: Record<CorpusSplit, Record<string, number>>;
  byClueBand: Record<CorpusSplit, Record<string, number>>;
  clues: Record<CorpusSplit, { min: number; max: number; mean: number } | null>;
}

const BANDS = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
] as const;
const PERMS3 = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 0, 2],
  [1, 2, 0],
  [2, 0, 1],
  [2, 1, 0],
] as const;

/** Relabel digits by order of first appearance (row-major), as a string. */
function relabeled(g: readonly number[]): string {
  const map = new Array<number>(10).fill(0);
  let next = 1;
  let out = '';
  for (let i = 0; i < CELLS; i++) {
    const d = g[i];
    if (d !== 0 && map[d] === 0) map[d] = next++;
    out += d === 0 ? '0' : String(map[d]);
  }
  return out;
}

/**
 * Canonical key of a grid under transposition, band and stack permutations
 * and digit relabeling: the lexicographically smallest relabeled variant.
 * See the module header for what this does not cover.
 */
export function canonicalGridKey(grid: Board): string {
  let best = '';
  const t = new Array<number>(CELLS);
  for (let transpose = 0; transpose < 2; transpose++) {
    for (const bp of PERMS3) {
      for (const sp of PERMS3) {
        for (let r = 0; r < 9; r++) {
          const srcR = BANDS[bp[(r / 3) | 0]][r % 3];
          for (let c = 0; c < 9; c++) {
            const srcC = BANDS[sp[(c / 3) | 0]][c % 3];
            t[r * 9 + c] = transpose ? grid[srcC * 9 + srcR] : grid[srcR * 9 + srcC];
          }
        }
        const key = relabeled(t);
        if (best === '' || key < best) best = key;
      }
    }
  }
  return best;
}

export const groupOf = (solution: Board): string => `g-${sha256Hex(canonicalGridKey(solution)).slice(0, 16)}`;

export function clueBandOf(clues: number, bands: CorpusConfig['clueBands']): string {
  for (const [lo, hi] of bands) if (clues >= lo && clues <= hi) return `${lo}-${hi}`;
  return 'other';
}

interface Draft extends Omit<CorpusRecord, 'split'> {
  split: CorpusSplit | null;
}

function dugRecord(stream: CorpusRecord['stream'], streamSeed: number, index: number, floorMin: number, floorMax: number): Draft {
  const seed = hashSeed(`${streamSeed}:${index}`);
  const rng = mulberry32(seed);
  const solution = randomCompleteGrid(rng);
  const order = shuffle(
    Array.from({ length: CELLS }, (_, i) => i),
    rng,
  );
  const floor = floorMin + randInt(rng, floorMax - floorMin + 1);
  const puzzle = digPuzzle(solution, order, floor, false);
  const rating = ratePuzzle(puzzle);
  const givens = encodeBoard(puzzle);
  return {
    id: puzzleIdOf(givens),
    givens,
    solution: encodeBoard(solution),
    clues: rating.clueCount,
    label: rating.label,
    requires_search: rating.requiresSearch,
    hardest_tier: rating.hardestTier,
    hardest_technique: rating.hardestTechnique,
    techniques: { ...rating.techniqueCounts } as Record<string, number>,
    stream,
    index,
    seed,
    floor,
    group: groupOf(solution),
    split: null,
  };
}

const rank = (seed: number, key: string) => sha256Hex(`${seed}:${key}`);

/** Generate the corpus described by `config`. Deterministic; `onProgress` only observes. */
export function generateCorpus(
  config: CorpusConfig,
  onProgress?: (stage: 'main' | 'seed-shift', done: number, total: number) => void,
): { records: CorpusRecord[]; stats: CorpusStats } {
  const { split } = config;
  if (Math.abs(split.train + split.val + split.test - 1) > 1e-9) throw new Error('Split fractions must sum to 1.');
  const seenIds = new Set<string>();
  let duplicates = 0;

  const main: Draft[] = [];
  for (let i = 0; i < config.main.attempts; i++) {
    const r = dugRecord('main', config.seed, i, config.main.floorMin, config.main.floorMax);
    if (seenIds.has(r.id)) duplicates++;
    else {
      seenIds.add(r.id);
      main.push(r);
    }
    if (onProgress && (i + 1) % 500 === 0) onProgress('main', i + 1, config.main.attempts);
  }

  // Stratified, grouped split of logic-solvable puzzles.
  const groupStratum = new Map<string, string>();
  for (const r of main) {
    if (r.requires_search || groupStratum.has(r.group)) continue;
    groupStratum.set(r.group, `${r.label}|${clueBandOf(r.clues, config.clueBands)}`);
  }
  const strata = new Map<string, string[]>();
  for (const [g, s] of groupStratum) strata.set(s, [...(strata.get(s) ?? []), g]);
  const groupSplit = new Map<string, CorpusSplit>();
  for (const groups of strata.values()) {
    const ordered = [...groups].sort((a, b) => (rank(config.seed, a) < rank(config.seed, b) ? -1 : 1));
    ordered.forEach((g, k) => {
      const frac = (k + 0.5) / ordered.length;
      groupSplit.set(g, frac < split.train ? 'train' : frac < split.train + split.val ? 'val' : 'test');
    });
  }
  for (const r of main) if (!r.requires_search) r.split = groupSplit.get(r.group) ?? null;

  // Difficulty-shift cohort: requires-search puzzles whose group is unused.
  const search = main
    .filter((r) => r.requires_search && !groupSplit.has(r.group))
    .sort((a, b) => (rank(config.seed, a.group) < rank(config.seed, b.group) ? -1 : 1));
  const oodGroups = new Set<string>();
  for (const r of search) {
    if (oodGroups.size >= config.oodSearchCap && !oodGroups.has(r.group)) continue;
    oodGroups.add(r.group);
    r.split = 'ood-search';
  }
  const requiresSearchUnused = main.filter((r) => r.requires_search && r.split === null).length;

  // Seed-shift cohort from an independent stream.
  const usedGroups = new Set(main.filter((r) => r.split !== null).map((r) => r.group));
  const shift: Draft[] = [];
  let shiftAttempts = 0;
  for (let i = 0; i < config.seedShift.maxAttempts && shift.length < config.seedShift.count; i++) {
    shiftAttempts++;
    const r = dugRecord('seed-shift', config.seedShift.seed, i, config.main.floorMin, config.main.floorMax);
    if (r.requires_search) continue;
    if (seenIds.has(r.id)) {
      duplicates++;
      continue;
    }
    if (usedGroups.has(r.group)) continue;
    seenIds.add(r.id);
    usedGroups.add(r.group);
    r.split = 'seed-shift';
    shift.push(r);
    if (onProgress && shift.length % 500 === 0) onProgress('seed-shift', shift.length, config.seedShift.count);
  }

  const records = [...main, ...shift].filter((r): r is CorpusRecord => r.split !== null);
  return { records, stats: corpusStats(records, config, shiftAttempts, duplicates, requiresSearchUnused) };
}

function corpusStats(records: readonly CorpusRecord[], config: CorpusConfig, shiftAttempts: number, duplicates: number, unused: number): CorpusStats {
  const empty = <T>(f: () => T) => Object.fromEntries(CORPUS_SPLITS.map((s) => [s, f()])) as Record<CorpusSplit, T>;
  const bySplit = empty(() => 0);
  const byLabel = empty<Record<string, number>>(() => ({}));
  const byClueBand = empty<Record<string, number>>(() => ({}));
  const clueLists = empty<number[]>(() => []);
  for (const r of records) {
    bySplit[r.split]++;
    const label = r.label ?? 'requires-search';
    byLabel[r.split][label] = (byLabel[r.split][label] ?? 0) + 1;
    const band = clueBandOf(r.clues, config.clueBands);
    byClueBand[r.split][band] = (byClueBand[r.split][band] ?? 0) + 1;
    clueLists[r.split].push(r.clues);
  }
  const clues = empty<CorpusStats['clues'][CorpusSplit]>(() => null);
  for (const s of CORPUS_SPLITS) {
    const xs = clueLists[s];
    if (xs.length) clues[s] = { min: Math.min(...xs), max: Math.max(...xs), mean: Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 100) / 100 };
  }
  return {
    attempts: { main: config.main.attempts, seedShift: shiftAttempts },
    duplicateGivensDropped: duplicates,
    requiresSearchUnused: unused,
    bySplit,
    byLabel,
    byClueBand,
    clues,
  };
}

/** Lines `id<TAB>split`, sorted by id: the split manifest that `splitHash` covers. */
export function splitLines(records: readonly CorpusRecord[]): string {
  return [...records]
    .map((r) => `${r.id}\t${r.split}`)
    .sort()
    .join('\n');
}

/** Re-check one record: ID, uniqueness, and that the solution extends the givens. */
export function verifyCorpusRecord(r: CorpusRecord): string | null {
  if (puzzleIdOf(r.givens) !== r.id) return 'id does not match givens';
  const givens = decodeBoard(r.givens);
  const solution = decodeBoard(r.solution);
  if (!isValidSolution(solution, givens)) return 'solution is not a valid completion of the givens';
  if (uniqueness(givens) !== 'unique') return 'givens do not have a unique solution';
  if (groupOf(solution) !== r.group) return 'group does not match solution';
  return null;
}

export const CORPUS_VERSIONS = { format: CORPUS_FORMAT, generator: `${GENERATOR_VERSION} dig`, rating: RATING_VERSION } as const;
