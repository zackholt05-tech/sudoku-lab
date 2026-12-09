/**
 * Benchmark results: the per-run strip chart with its table twin, the
 * summary (censored time quantiles, completion, throughput) for all puzzles
 * pooled or one puzzle, the median search counters with their
 * comparability, the environment, and the exports.
 */
'use client';

import { useState } from 'react';
import { BENCHMARK_VERSION, type BenchmarkSpec, clueCount, recordsCsv, summarize } from '@/domain/solvers/benchmark';
import { ALGORITHM_BY_ID } from '@/domain/solvers/registry';
import { METRICS } from '@/domain/solvers/types';
import type { BenchmarkResponse } from '@/workers/lab-handlers';
import { ChartCard, DataTable } from '@/components/charts/frame';
import { Button, Panel } from '@/components/ui/primitives';
import { downloadText, toCsv } from '@/lib/download';
import { BenchmarkChart, fmtTime } from './BenchmarkChart';
import { LANE_COLOR } from './ConfigEditor';
import { comparisonRows } from './experiment';

const field = 'h-8 rounded-md border border-line bg-panel px-2 text-[13px] text-fg';

export interface Finished {
  spec: BenchmarkSpec;
  labels: string[];
  response: BenchmarkResponse;
  budgetMs: number;
}

export function BenchmarkResults({ result }: { result: Finished }) {
  const { spec, labels, response, budgetMs } = result;
  const env = response.environment;
  const summary = summarize(response.records, spec, env.timerResolutionMs);
  const [puzzle, setPuzzle] = useState<string>('pooled');
  const pooled = summary.filter((row) => row.puzzleId === null);
  const rows = summary.filter((row) => (puzzle === 'pooled' ? row.puzzleId === null : row.puzzleId === puzzle));
  const metricKeys = METRICS.map((m) => m.key);
  const families = spec.configs.map((c) => ALGORITHM_BY_ID[c.algorithmId]?.family ?? 'csp');
  const counterRows = comparisonRows(
    labels.map((_, c) => {
      const row = summary.find((x) => x.configIndex === c && (puzzle === 'pooled' ? x.puzzleId === null : x.puzzleId === puzzle));
      return row ? { metrics: row.medianMetrics } : null;
    }),
    families,
  );
  const base = `sudoku-lab-benchmark-${env.startedAt.slice(0, 19).replace(/[:T]/g, '-')}`;
  const summaryRows = summary.map((row) => ({
    configuration: labels[row.configIndex],
    algorithm_id: row.algorithmId,
    puzzle: row.puzzleId ?? 'all',
    clues: row.puzzleId ? clueCount(spec.puzzles.find((p) => p.id === row.puzzleId)?.givens ?? '') : '',
    rating: row.puzzleId ? (spec.puzzles.find((p) => p.id === row.puzzleId)?.rating ?? '') : '',
    n: row.n,
    completed: row.completed,
    timeouts: row.timeouts,
    errors: row.errors,
    completion_rate: row.completionRate,
    median_ms: row.medianMs,
    q1_ms: row.q1Ms,
    q3_ms: row.q3Ms,
    iqr_ms: row.iqrMs,
    p90_ms: row.p90Ms,
    throughput_per_s: row.throughputPerS,
    below_timer_resolution: row.belowResolution,
    ...Object.fromEntries(metricKeys.map((k) => [`median_${k}`, row.medianMetrics[k] ?? null])),
  }));

  return (
    <>
      <ChartCard
        title="Compute time per run"
        meta={`${response.records.filter((x) => !x.warmup).length} measured runs${response.stopped ? ' · stopped early' : ''}`}
        table={
          <DataTable
            caption="Measured runs"
            rowKey={(x) => String(x.sequence)}
            rows={response.records.filter((x) => !x.warmup)}
            columns={[
              { key: 'c', header: 'Configuration', cell: (x) => labels[x.configIndex] },
              { key: 'p', header: 'Puzzle', cell: (x) => x.puzzleLabel },
              { key: 'r', header: 'Round', cell: (x) => x.round + 1, numeric: true },
              { key: 's', header: 'Outcome', cell: (x) => x.status },
              { key: 't', header: 'Time (ms)', cell: (x) => fmtTime(x.elapsedComputeMs), numeric: true },
            ]}
          />
        }
      >
        <BenchmarkChart records={response.records} pooled={pooled} labels={labels} budgetMs={budgetMs} resolutionMs={env.timerResolutionMs / (spec.batch ?? 1)} />
      </ChartCard>

      <Panel
        title="Summary"
        actions={
          <label className="flex items-center gap-2 text-[12px] text-fg-3">
            Puzzle
            <select className={field} value={puzzle} onChange={(e) => setPuzzle(e.target.value)}>
              <option value="pooled">All puzzles (pooled)</option>
              {spec.puzzles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
        }
      >
        <div className="space-y-2">
          <DataTable
            caption="Benchmark summary"
            rowKey={(x) => `${x.configIndex}-${x.puzzleId ?? 'all'}`}
            rows={rows}
            columns={[
              {
                key: 'c',
                header: 'Configuration',
                cell: (x) => (
                  <span className="flex items-center gap-1.5">
                    <span aria-hidden className="inline-block h-2 w-2 rounded-full" style={{ background: LANE_COLOR[x.configIndex] }} />
                    {labels[x.configIndex]}
                  </span>
                ),
              },
              { key: 'n', header: 'Runs', cell: (x) => x.n, numeric: true },
              { key: 'f', header: 'Finished', cell: (x) => `${x.completed} (${Math.round(x.completionRate * 100)}%)`, numeric: true },
              { key: 'to', header: 'Budget reached', cell: (x) => x.timeouts, numeric: true },
              { key: 'med', header: 'Median ms', cell: (x) => fmtTime(x.medianMs), numeric: true },
              { key: 'iqr', header: 'IQR ms', cell: (x) => (x.q1Ms === null ? '—' : `${fmtTime(x.q1Ms)}–${fmtTime(x.q3Ms)}`), numeric: true },
              { key: 'p90', header: 'p90 ms', cell: (x) => fmtTime(x.p90Ms), numeric: true },
              { key: 'tp', header: 'Puzzles/s', cell: (x) => (x.throughputPerS === null ? '—' : Math.round(x.throughputPerS).toLocaleString('en-US')), numeric: true },
              {
                key: 'note',
                header: 'Notes',
                cell: (x) =>
                  [x.belowResolution ? 'below timer resolution' : '', x.errors ? `${x.errors} error${x.errors === 1 ? '' : 's'}` : '', x.statuses.stalled ? `${x.statuses.stalled} stalled` : ''].filter(Boolean).join('; ') || '—',
              },
            ]}
          />
          <p className="text-[11px] leading-relaxed text-fg-3">
            Quantiles are over finished runs only (type 7). “Below timer resolution”: the median measurement spans under two timer steps ({fmtTime(env.timerResolutionMs)} ms here), so differences at that scale are not measurable;
            raise the runs per measurement. {spec.batch && spec.batch > 1 ? `Each measurement is the mean of ${spec.batch} identical runs. ` : ''}Puzzles/s: finished runs per second of compute
            spent on them. Stalled logical runs finished without a solution.
          </p>
        </div>
      </Panel>

      <Panel title="Search counters">
        <div className="space-y-2">
          {counterRows.length ? (
            <DataTable
              caption={`Median counters over finished runs, ${puzzle === 'pooled' ? 'all puzzles pooled' : (spec.puzzles.find((p) => p.id === puzzle)?.label ?? puzzle)}`}
              rowKey={(x) => x.key}
              rows={counterRows}
              columns={[
                { key: 'm', header: 'Counter', cell: (x) => <span title={x.description}>{x.label}</span> },
                ...labels.map((label, c) => ({
                  key: `c${c}`,
                  header: label,
                  numeric: true,
                  cell: (x: (typeof counterRows)[number]) => {
                    const cell = x.cells[c];
                    if (cell.value === null) return <span className="text-fg-3">N/A</span>;
                    return (
                      <>
                        {Number.isInteger(cell.value) ? cell.value.toLocaleString('en-US') : cell.value.toFixed(1)}
                        {cell.comparable ? null : (
                          <span className="text-fg-3" aria-label="not comparable across these families">
                            {' '}
                            †
                          </span>
                        )}
                      </>
                    );
                  },
                })),
              ]}
            />
          ) : (
            <p className="text-[13px] text-fg-3">No finished runs to count.</p>
          )}
          <p className="text-[11px] leading-relaxed text-fg-3">
            For one puzzle, counters are the same on every run of a configuration and seed, so the median is that value; pooled, it is the median across puzzles. Choose a puzzle above to read one. N/A: the
            counter does not apply to the algorithm. †: the counter means something different in this algorithm’s family; compare it only within the family.
          </p>
        </div>
      </Panel>

      <Panel title="Environment and exports">
        <div className="space-y-3">
          <dl className="grid gap-x-6 gap-y-1 text-[12px] sm:grid-cols-2">
            {[
              ['Software', env.software ?? 'unknown'],
              ['Backend', env.backend ?? 'unknown'],
              ['Runtime', env.runtime],
              ['Platform', env.platform],
              ['Logical cores', env.hardwareConcurrency ?? 'unknown'],
              ['Timer resolution', `${fmtTime(env.timerResolutionMs)} ms (measured)`],
              ['Cross-origin isolated', env.crossOriginIsolated === null ? 'unknown' : env.crossOriginIsolated ? 'yes' : 'no'],
              ['Started', env.startedAt],
              ['Puzzles', [...new Set(spec.puzzles.map((p) => p.source ?? 'unknown'))].join('; ')],
              ['Protocol', `${BENCHMARK_VERSION}; ${spec.warmups} warm-up, ${spec.repeats} measured rounds; ${spec.batch ?? 1} run${(spec.batch ?? 1) === 1 ? '' : 's'} per measurement; order seed ${spec.seed}`],
            ].map(([k, v]) => (
              <div key={k as string} className="flex min-w-0 gap-2">
                <dt className="shrink-0 text-fg-3">{k}</dt>
                <dd className="min-w-0 truncate text-fg-2" title={String(v)}>
                  {v}
                </dd>
              </div>
            ))}
          </dl>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" onClick={() => downloadText(recordsCsv(response.records, metricKeys), `${base}-records.csv`, 'text/csv')}>
              Raw records (CSV)
            </Button>
            <Button size="sm" variant="ghost" onClick={() => downloadText(toCsv(summaryRows), `${base}-summary.csv`, 'text/csv')}>
              Summary (CSV)
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                downloadText(
                  JSON.stringify(
                    {
                      kind: 'sudoku-lab-benchmark',
                      version: BENCHMARK_VERSION,
                      environment: env,
                      spec,
                      configurationLabels: labels,
                      stopped: response.stopped,
                      plannedRuns: response.plannedRuns,
                      summary,
                      records: response.records,
                    },
                    null,
                    2,
                  ),
                  `${base}.json`,
                  'application/json',
                )
              }
            >
              Everything (JSON)
            </Button>
          </div>
        </div>
      </Panel>
    </>
  );
}
