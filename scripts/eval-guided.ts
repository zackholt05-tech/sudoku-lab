/**
 * Neural-guided search evaluation (guided-1) over a seeded sample of the
 * local launch corpus, run with the browser's own runtime (onnxruntime-web,
 * WebAssembly, one thread) under Node.
 *
 * For each sampled puzzle and cohort: MRV + forward checking with ascending,
 * LCV and model value order for every released supervised model (same search
 * engine, only the value order changes; see src/ml/search.ts). Every
 * solution is compared with the corpus's verified solution. (Whole-cohort
 * agreement of the browser decode with Python is scripts/eval-parity.ts.)
 *
 * The corpus file is git-ignored; its SHA-256 must match the manifest.
 * Times are from this machine under Node, not a browser.
 *
 * Usage: npx tsx scripts/eval-guided.ts [--per-cohort 100] [--seed 1]
 *   [--corpus research/data/launch-1/corpus.jsonl] [--models public/models]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { mulberry32 } from '../src/domain/sudoku/rng';
import { decodeBoard } from '../src/domain/sudoku/core';
import { GUIDED_VERSION, type SearchResult, guidedSearch } from '../src/ml/search';
import { type CorpusRecord, arg, environment, loadCorpus, loadManifest, loadReleased } from './neural-node';

const PER_COHORT = Number(arg('--per-cohort', '100'));
const SEED = Number(arg('--seed', '1'));
const corpusPath = arg('--corpus', 'research/data/launch-1/corpus.jsonl');
const modelsDir = arg('--models', 'public/models');
const COHORTS = ['test', 'ood-search'] as const;
const BUDGET = { maxNodes: 200_000, maxMs: 20_000 };

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const n = s.length;
  return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null;
};
const quantile = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : null;
};
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** 95% percentile bootstrap interval of a mean (puzzles resampled). */
function bootMean(xs: number[], seed: number, resamples = 1000) {
  const rng = mulberry32(seed);
  const n = xs.length;
  const means: number[] = [];
  for (let r = 0; r < resamples; r++) {
    let s = 0;
    for (let k = 0; k < n; k++) s += xs[Math.floor(rng() * n)];
    means.push(s / n);
  }
  means.sort((a, b) => a - b);
  return { value: mean(xs), lo: means[Math.floor(0.025 * resamples)], hi: means[Math.floor(0.975 * resamples)], n, resamples };
}

/** Wilson 95% interval for k of n. */
function wilson(k: number, n: number) {
  if (!n) return { value: null, lo: null, hi: null, k, n };
  const z = 1.96;
  const p = k / n;
  const den = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / den;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / den;
  return { value: p, lo: c - h, hi: c + h, k, n };
}

function sample(recs: CorpusRecord[], n: number, seed: number): CorpusRecord[] {
  const rng = mulberry32(seed);
  const s = [...recs].sort((a, b) => (a.id < b.id ? -1 : 1));
  for (let i = s.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [s[i], s[j]] = [s[j], s[i]];
  }
  return s.slice(0, n);
}

async function main(): Promise<void> {
  const manifest = loadManifest(modelsDir);
  const { records: all, sha256: corpusSha } = loadCorpus(corpusPath, manifest);
  const models = await loadReleased(manifest, modelsDir);
  const logitsOf = new Map(models.map((m) => [m.entry.id, m.logits]));

  const orders = [
    { id: 'mrv-ascending', label: 'MRV + FC, ascending digits', model: null as string | null, order: 'ascending' as const },
    { id: 'mrv-lcv', label: 'MRV + FC, LCV', model: null, order: 'lcv' as const },
    ...models.map(({ entry: m }) => ({ id: `mrv-${m.id}`, label: `MRV + FC, ${m.title} order`, model: m.id, order: 'model' as const })),
  ];

  const csv: string[] = ['cohort,puzzle_id,clues,label,order,status,verified,nodes,value_trials,backtracks,branching_decisions,model_calls,model_ms,total_ms'];
  const cohorts: Record<string, unknown> = {};
  const t0 = performance.now();
  for (const [ci, cohort] of COHORTS.entries()) {
    const pool = all.filter((r) => r.split === cohort);
    const picked = sample(pool, PER_COHORT, SEED + ci);
    const runs = new Map<string, SearchResult[]>(orders.map((o) => [o.id, []]));
    const verified = new Map<string, number>(orders.map((o) => [o.id, 0]));
    for (const [k, rec] of picked.entries()) {
      const givens = decodeBoard(rec.givens);
      const solution = decodeBoard(rec.solution);
      for (const o of orders) {
        const r = await guidedSearch(givens, o.order, { budget: BUDGET, scorer: o.model ? logitsOf.get(o.model) : undefined });
        const ok = r.status === 'solved' && r.solution !== null && r.solution.every((v, i) => v === solution[i]);
        if (ok) verified.set(o.id, verified.get(o.id)! + 1);
        runs.get(o.id)!.push(r);
        csv.push(
          [cohort, rec.id, rec.clues, rec.label, o.id, r.status, ok, r.nodes, r.valueTrials, r.backtracks, r.branchingDecisions, r.modelCalls, r.modelMs.toFixed(3), r.totalMs.toFixed(3)].join(','),
        );
      }
      if ((k + 1) % 25 === 0) console.log(`${cohort}: ${k + 1}/${picked.length} (${((performance.now() - t0) / 1000).toFixed(0)} s)`);
    }
    const base = runs.get('mrv-ascending')!;
    cohorts[cohort] = {
      puzzles: picked.length,
      poolSize: pool.length,
      orders: orders.map((o, oi) => {
        const rs = runs.get(o.id)!;
        const nodes = rs.map((r) => r.nodes);
        const bts = rs.map((r) => r.backtracks);
        return {
          id: o.id,
          label: o.label,
          model: o.model,
          solvedVerified: wilson(verified.get(o.id)!, rs.length),
          budgetReached: rs.filter((r) => r.status === 'budget').length,
          fallbacks: rs.filter((r) => r.fallback).length,
          nodes: { mean: mean(nodes), median: median(nodes), p90: quantile(nodes, 0.9), max: Math.max(...nodes) },
          backtracks: { mean: bootMean(bts, SEED * 100 + oi), median: median(bts), p90: quantile(bts, 0.9), zeroShare: bts.filter((b) => b === 0).length / bts.length },
          modelCalls: { mean: mean(rs.map((r) => r.modelCalls)), median: median(rs.map((r) => r.modelCalls)) },
          modelMs: { median: median(rs.map((r) => r.modelMs)), mean: mean(rs.map((r) => r.modelMs)) },
          totalMs: { median: median(rs.map((r) => r.totalMs)), mean: mean(rs.map((r) => r.totalMs)), p90: quantile(rs.map((r) => r.totalMs), 0.9) },
          vsAscending: {
            fewerNodes: rs.filter((r, i) => r.nodes < base[i].nodes).length / rs.length,
            sameNodes: rs.filter((r, i) => r.nodes === base[i].nodes).length / rs.length,
            moreNodes: rs.filter((r, i) => r.nodes > base[i].nodes).length / rs.length,
            meanNodeDifference: bootMean(
              rs.map((r, i) => r.nodes - base[i].nodes),
              SEED * 1000 + oi,
            ),
          },
        };
      }),
    };
  }

  const out = {
    format: 'guided-results-1',
    plan: manifest.plan,
    search: {
      version: GUIDED_VERSION,
      engine: 'Depth-first search, MRV variable order (first cell on ties), forward checking; the value order is the only difference between rows.',
      modelOrder: "The model runs on the current board at every decision with two or more legal digits; those digits are tried in order of its score, ties by digit. No digit is ever skipped, and solutions are checked against the corpus's verified solution.",
      budget: BUDGET,
    },
    corpus: { id: manifest.models[0].datasetVersion, sha256: corpusSha, sampleSeed: SEED, perCohort: PER_COHORT },
    environment: { ...environment(['src/ml', 'scripts']), note: 'Times are from this machine under Node, not a browser; node and backtrack counts do not depend on the machine.' },
    cohorts,
  };
  const file = join(modelsDir, 'results', `guided-${manifest.plan}.json`);
  writeFileSync(file, `${JSON.stringify(out, null, 1)}\n`);
  const rawDir = join('research', 'results', manifest.plan);
  mkdirSync(rawDir, { recursive: true });
  writeFileSync(join(rawDir, 'guided-records.csv'), `${csv.join('\n')}\n`);
  console.log(`wrote ${file} and ${join(rawDir, 'guided-records.csv')} in ${((performance.now() - t0) / 1000).toFixed(0)} s`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
