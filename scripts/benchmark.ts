/**
 * Benchmark the Laboratory's classical solvers in Node with the same
 * protocol as the in-browser Benchmark tab (`bench-1`): warm-up rounds,
 * measured rounds in a seeded shuffled order, censored timeouts, type-7
 * quantiles. Writes the raw records, the summary and the environment as
 * JSON, plus a Markdown summary, to benchmarks/results/.
 *
 * Results describe one machine and one runtime; the files say which.
 *
 * Usage: npx tsx scripts/benchmark.ts [--warmups 3] [--repeats 10] [--seed 1]
 *        [--batch 1] [--max-ms 5000] [--algorithms fc,dlx,...] [--puzzles rated-hard,...]
 *        [--out benchmarks/results] [--label name]
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { arch, cpus, platform, release, totalmem } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import {
  BENCHMARK_VERSION,
  clueCount,
  type BenchmarkEnvironment,
  type BenchmarkRecord,
  type BenchmarkSpec,
  type SummaryRow,
  benchmarkPlan,
  measure,
  recordsCsv,
  summarize,
  timerResolution,
  toRecord,
} from '../src/domain/solvers/benchmark';
import { GOLDEN, GOLDEN_VERSION } from '../src/domain/solvers/golden';
import { ALGORITHMS, ALGORITHM_BY_ID, defaultOptions } from '../src/domain/solvers/registry';
import { METRICS } from '../src/domain/solvers/types';
import { decodeBoard } from '../src/domain/sudoku/core';

const DEFAULT_PUZZLES = ['rated-easy', 'rated-medium', 'rated-hard', 'rated-expert', 'requires-search', 'minimal', 'anti-naive', 'unsatisfiable'];

function args(): Record<string, string> {
  const out: Record<string, string> = {};
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) throw new Error(`Unexpected argument "${a}".`);
    const v = argv[i + 1];
    if (v === undefined || v.startsWith('--')) throw new Error(`Missing value for ${a}.`);
    out[a.slice(2)] = v;
    i++;
  }
  return out;
}

function int(v: string | undefined, fallback: number, min: number, max: number, name: string): number {
  if (v === undefined) return fallback;
  if (!/^\d+$/.test(v) || Number(v) < min || Number(v) > max) throw new Error(`--${name} must be a whole number from ${min} to ${max}.`);
  return Number(v);
}

function gitState(): string {
  try {
    const git = (...argv: string[]) => execFileSync('git', argv, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    const head = git('rev-parse', '--short', 'HEAD');
    const dirty = git('status', '--porcelain', '--untracked-files=no') !== '';
    return dirty ? `${head} with uncommitted changes` : head;
  } catch {
    return 'unknown';
  }
}

const fmt = (ms: number | null) => (ms === null ? '—' : ms < 1 ? ms.toFixed(3) : ms < 100 ? ms.toFixed(2) : ms.toFixed(1));

function markdown(spec: BenchmarkSpec, env: BenchmarkEnvironment & Record<string, unknown>, rows: SummaryRow[], labels: string[], records: BenchmarkRecord[]): string {
  const pooled = rows.filter((r) => r.puzzleId === null);
  const lines = [
    `# Solver benchmark, ${env.startedAt.slice(0, 10)}`,
    '',
    `Protocol ${BENCHMARK_VERSION}: ${spec.warmups} warm-up and ${spec.repeats} measured rounds, ${spec.batch ?? 1} run(s) per measurement, order seed ${spec.seed}, time budget ${spec.configs[0].budget.maxMs} ms per run. Headless runs (no tracing). Times are solver compute time in milliseconds; quantiles use finished runs only (timeouts are censored).`,
    '',
    '## Environment',
    '',
    `- Software: ${env.software}`,
    `- Backend: ${env.backend}`,
    `- Runtime: ${env.runtime}`,
    `- Platform: ${env.platform}`,
    `- CPU: ${String(env.cpu)} (${env.hardwareConcurrency} logical cores)`,
    `- Memory: ${String(env.memory)}`,
    `- Timer resolution (measured): ${env.timerResolutionMs < 0.001 ? `${Math.round(env.timerResolutionMs * 1e6)} ns` : `${fmt(env.timerResolutionMs)} ms`}`,
    `- Source revision: ${String(env.revision)}`,
    `- Puzzles: suite ${GOLDEN_VERSION}`,
    `- Records: ${records.length} (${records.filter((r) => !r.warmup).length} measured), one row per run in the CSV beside this file`,
    '',
    '## All puzzles pooled',
    '',
    '| Configuration | Runs | Finished | Budget reached | Median ms | IQR ms | p90 ms | Puzzles/s | Notes |',
    '|---|--:|--:|--:|--:|--:|--:|--:|---|',
    ...pooled.map(
      (r) =>
        `| ${labels[r.configIndex]} | ${r.n} | ${r.completed} | ${r.timeouts} | ${fmt(r.medianMs)} | ${r.q1Ms === null ? '—' : `${fmt(r.q1Ms)}–${fmt(r.q3Ms)}`} | ${fmt(r.p90Ms)} | ${r.throughputPerS === null ? '—' : Math.round(r.throughputPerS).toLocaleString('en-US')} | ${[r.belowResolution ? 'below timer resolution' : '', r.statuses.stalled ? `${r.statuses.stalled} stalled` : '', r.errors ? `${r.errors} errors` : ''].filter(Boolean).join('; ')} |`,
    ),
    '',
    '## Median ms by puzzle',
    '',
    `| Configuration | ${spec.puzzles.map((p) => `${p.label} (${clueCount(p.givens)} clues)`).join(' | ')} |`,
    `|---|${spec.puzzles.map(() => '--:').join('|')}|`,
    ...labels.map((label, c) => {
      const cells = spec.puzzles.map((p) => {
        const row = rows.find((r) => r.configIndex === c && r.puzzleId === p.id);
        if (!row) return '—';
        if (!row.completed) return `budget (${row.timeouts}/${row.n})`;
        return `${fmt(row.medianMs)}${row.timeouts ? ` (${row.timeouts} budget)` : ''}${row.statuses.stalled ? ' (stalled)' : ''}`;
      });
      return `| ${label} | ${cells.join(' | ')} |`;
    }),
    '',
    'Pooled medians mix puzzles of very different difficulty; compare configurations puzzle by puzzle. "Stalled": the logical solver finished without a solution (it never guesses). Single-machine results: rerun `npx tsx scripts/benchmark.ts` to compare on another machine.',
    '',
  ];
  return lines.join('\n');
}

function main() {
  const a = args();
  const warmups = int(a.warmups, 3, 0, 20, 'warmups');
  const repeats = int(a.repeats, 10, 1, 200, 'repeats');
  const seed = int(a.seed, 1, 0, 0xffffffff, 'seed');
  const batch = int(a.batch, 1, 1, 1000, 'batch');
  const maxMs = int(a['max-ms'], 5000, 10, 600_000, 'max-ms');
  const algorithmIds = a.algorithms ? a.algorithms.split(',') : ALGORITHMS.map((x) => x.id);
  const puzzleIds = a.puzzles ? a.puzzles.split(',') : DEFAULT_PUZZLES;
  for (const id of algorithmIds) if (!ALGORITHM_BY_ID[id]) throw new Error(`Unknown algorithm "${id}". Known: ${ALGORITHMS.map((x) => x.id).join(', ')}.`);
  const puzzles = puzzleIds.map((id) => {
    const f = GOLDEN.find((g) => g.id === id);
    if (!f) throw new Error(`Unknown suite puzzle "${id}". Known: ${GOLDEN.map((g) => g.id).join(', ')}.`);
    return { id: f.id, label: f.label, givens: f.givens, rating: f.rating ?? null, source: `suite ${GOLDEN_VERSION}` };
  });
  const spec: BenchmarkSpec = {
    puzzles,
    configs: algorithmIds.map((id) => ({ algorithmId: id, options: defaultOptions(ALGORITHM_BY_ID[id]), seed: 1, budget: { maxMs } })),
    warmups,
    repeats,
    seed,
    batch,
  };
  const labels = algorithmIds.map((id) => ALGORITHM_BY_ID[id].name);
  const now = () => performance.now();
  const cpu = cpus();
  const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
  const env = {
    software: `Sudoku Lab ${version}`,
    backend: 'TypeScript in Node',
    runtime: `Node ${process.version}`,
    platform: `${platform()} ${release()} ${arch()}`,
    hardwareConcurrency: cpu.length,
    timerResolutionMs: timerResolution(now),
    crossOriginIsolated: null,
    startedAt: new Date().toISOString(),
    cpu: cpu[0]?.model ?? 'unknown',
    memory: `${Math.round(totalmem() / 2 ** 30)} GiB`,
    revision: gitState(),
  };

  const plan = benchmarkPlan(spec);
  const boards = puzzles.map((p) => decodeBoard(p.givens));
  const records: BenchmarkRecord[] = [];
  const t0 = now();
  for (let i = 0; i < plan.length; i++) {
    const item = plan[i];
    const config = spec.configs[item.configIndex];
    const m = measure(ALGORITHM_BY_ID[config.algorithmId], boards[item.puzzleIndex], config, batch, now);
    records.push(toRecord(item, i, puzzles[item.puzzleIndex], m.result, m.batch));
    if ((i + 1) % 100 === 0 || i + 1 === plan.length) process.stdout.write(`\r${i + 1}/${plan.length} runs`);
  }
  process.stdout.write(`\n${((now() - t0) / 1000).toFixed(1)} s\n`);

  const summary = summarize(records, spec, env.timerResolutionMs);
  const outDir = a.out ?? join('benchmarks', 'results');
  mkdirSync(outDir, { recursive: true });
  if (a.label !== undefined && !/^[a-z0-9][a-z0-9-]{0,40}$/.test(a.label)) throw new Error('--label: lowercase letters, digits and hyphens only.');
  const stamp = `${env.startedAt.slice(0, 10)}-${a.label ?? `node-${process.version.slice(1).split('.')[0]}-${platform()}-${arch()}`}`;
  // Raw records go to the CSV (one row per run); the JSON holds everything needed to read them.
  writeFileSync(
    join(outDir, `${stamp}.json`),
    JSON.stringify({ kind: 'sudoku-lab-benchmark', version: BENCHMARK_VERSION, environment: env, spec, configurationLabels: labels, recordsFile: `${stamp}.csv`, summary }, null, 2) + '\n',
  );
  writeFileSync(
    join(outDir, `${stamp}.csv`),
    recordsCsv(
      records,
      METRICS.map((m) => m.key),
    ),
  );
  writeFileSync(join(outDir, `${stamp}.md`), markdown(spec, env, summary, labels, records));
  console.log(`Wrote ${join(outDir, stamp)}.{json,csv,md}`);
}

main();
