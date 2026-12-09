/**
 * Measure how the generator and rating-1 behave under the real new-game
 * budget: per target, the share of seeds that produce a matching puzzle
 * within the budget (the rest fall back to the rated bank), the time and
 * attempts that takes, and how every dug attempt was rated, including the
 * share that requires search under rating-1.
 *
 * Usage: npx tsx scripts/rating-distribution.ts [seedsPerTarget=40] [seedStart=1] [out.json]
 * Set BUDGET_MS to approximate a slower device (default: the app's new-game budget).
 */
import { writeFileSync } from 'node:fs';
import { cpus, platform, release } from 'node:os';
import { performance } from 'node:perf_hooks';
import { GENERATOR_VERSION, generatePuzzle } from '../src/domain/generator/generator';
import { RATING_VERSION } from '../src/domain/deductions/rating';
import { TECHNIQUE_BY_ID, type TechniqueId } from '../src/domain/deductions/types';
import { DIFFICULTY_LABELS, type DifficultyLabel } from '../src/domain/sudoku/puzzle';
import { NEW_GAME_BUDGET_MS, NEW_GAME_MAX_ATTEMPTS } from '../src/workers/engine-handlers';

const N = Number(process.argv[2] ?? 40);
const START = Number(process.argv[3] ?? 1);
const OUT = process.argv[4];
const MAX_ATTEMPTS = NEW_GAME_MAX_ATTEMPTS;
const BUDGET_MS = Number(process.env.BUDGET_MS ?? NEW_GAME_BUDGET_MS);

type Outcome = DifficultyLabel | 'search';
const quantile = (xs: number[], q: number) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const i = (s.length - 1) * q;
  const lo = Math.floor(i);
  return s[lo] + (s[Math.ceil(i)] - s[lo]) * (i - lo);
};
const round = (x: number | null, d = 1) => (x === null ? null : Math.round(x * 10 ** d) / 10 ** d);

const results = DIFFICULTY_LABELS.map((target) => {
  const outcomes: Record<Outcome, number> = { easy: 0, medium: 0, hard: 0, expert: 0, search: 0 };
  // Attempts whose logical path used a tier-3 technique, by final outcome.
  const tier3: Record<Outcome, number> = { easy: 0, medium: 0, hard: 0, expert: 0, search: 0 };
  const clues: number[] = [];
  const hitMs: number[] = [];
  const hitAttempts: number[] = [];
  const allMs: number[] = [];
  let hits = 0;
  for (let seed = START; seed < START + N; seed++) {
    const t0 = performance.now();
    const r = generatePuzzle({
      target,
      seed,
      maxAttempts: MAX_ATTEMPTS,
      timeBudgetMs: BUDGET_MS,
      onAttempt: (rating) => {
        const o: Outcome = rating.requiresSearch ? 'search' : rating.label!;
        outcomes[o]++;
        if (Object.keys(rating.techniqueCounts).some((t) => TECHNIQUE_BY_ID[t as TechniqueId].tier === 3)) tier3[o]++;
        clues.push(rating.clueCount);
      },
    });
    const ms = performance.now() - t0;
    allMs.push(ms);
    if (r) {
      hits++;
      hitMs.push(ms);
      hitAttempts.push(r.attempts);
    }
  }
  const attempts = Object.values(outcomes).reduce((a, b) => a + b, 0);
  return {
    target,
    seeds: N,
    hits,
    hitRate: round(hits / N, 3),
    msToHit: { median: round(quantile(hitMs, 0.5)), p90: round(quantile(hitMs, 0.9)), max: round(hitMs.length ? Math.max(...hitMs) : null) },
    msPerSeed: { median: round(quantile(allMs, 0.5)), max: round(Math.max(...allMs)) },
    attemptsToHit: { median: quantile(hitAttempts, 0.5), max: hitAttempts.length ? Math.max(...hitAttempts) : null },
    attempts,
    attemptOutcomes: Object.fromEntries(Object.entries(outcomes).map(([k, v]) => [k, { n: v, share: round(v / attempts, 3) }])),
    requiresSearchShare: round(outcomes.search / attempts, 3),
    tier3Used: { n: tier3.hard + tier3.expert + tier3.search, hard: tier3.hard, expert: tier3.expert, search: tier3.search },
    clueCount: { min: Math.min(...clues), median: quantile(clues, 0.5), max: Math.max(...clues) },
  };
});

const report = {
  format: 'sudoku-lab-rating-distribution',
  generatorVersion: GENERATOR_VERSION,
  ratingVersion: RATING_VERSION,
  budget: { timeBudgetMs: BUDGET_MS, maxAttempts: MAX_ATTEMPTS },
  seeds: { start: START, perTarget: N },
  environment: { node: process.version, platform: `${platform()} ${release()}`, cpu: cpus()[0]?.model ?? 'unknown', cores: cpus().length },
  results,
};

console.log(`${GENERATOR_VERSION} / ${RATING_VERSION}; budget ${BUDGET_MS} ms or ${MAX_ATTEMPTS} attempts; seeds ${START}..${START + N - 1}`);
console.log(`${report.environment.node} on ${report.environment.platform}, ${report.environment.cpu}`);
console.log('| Target | Hit rate | Median ms to hit | p90 ms | Median attempts | Attempts | Easy | Medium | Hard | Expert | Requires search | Clues (min/median/max) |');
console.log('|---|---|---|---|---|---|---|---|---|---|---|---|');
for (const r of results) {
  const o = r.attemptOutcomes as unknown as Record<Outcome, { share: number }>;
  const pct = (x: number | null) => (x === null ? '–' : `${(x * 100).toFixed(1)}%`);
  console.log(
    `| ${r.target} | ${r.hits}/${r.seeds} (${pct(r.hitRate)}) | ${r.msToHit.median ?? '–'} | ${r.msToHit.p90 ?? '–'} | ${r.attemptsToHit.median ?? '–'} | ${r.attempts} | ${pct(o.easy.share)} | ${pct(o.medium.share)} | ${pct(o.hard.share)} | ${pct(o.expert.share)} | ${pct(o.search.share)} | ${r.clueCount.min}/${r.clueCount.median}/${r.clueCount.max} |`,
  );
}
console.log('\nAttempts whose logical path used a tier-3 technique, by outcome:');
console.log('| Target | Attempts | Hard | Expert | Requires search |');
console.log('|---|---|---|---|---|');
for (const r of results) {
  const t = r.tier3Used;
  const pct = (x: number) => (t.n ? `${((100 * x) / t.n).toFixed(1)}%` : '–');
  console.log(`| ${r.target} | ${t.n} | ${pct(t.hard)} | ${pct(t.expert)} | ${pct(t.search)} |`);
}
if (OUT) writeFileSync(OUT, `${JSON.stringify(report, null, 2)}\n`);
