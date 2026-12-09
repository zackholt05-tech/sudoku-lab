/**
 * Benchmark tab: the configured algorithms over a suite of puzzles, run
 * headless in the laboratory worker with warm-up rounds, repeats and a
 * seeded run order. Reports completion and timeouts beside censored time
 * quantiles, flags times below the timer's resolution, records the
 * environment, and exports raw records, the summary and everything as JSON
 * (results view in BenchmarkResults.tsx).
 */
'use client';

import { useRef, useState } from 'react';
import type { BenchmarkPuzzle, BenchmarkSpec } from '@/domain/solvers/benchmark';
import { GOLDEN, GOLDEN_VERSION } from '@/domain/solvers/golden';
import { DIFFICULTY_LABELS, DIFFICULTY_NAME, type DifficultyLabel } from '@/domain/sudoku/puzzle';
import { encodeBoard } from '@/domain/sudoku/core';
import { isCancelled } from '@/workers/client';
import { engine } from '@/workers/engine-client';
import { lab } from '@/workers/lab-client';
import { Button, Panel } from '@/components/ui/primitives';
import { BenchmarkResults, type Finished } from './BenchmarkResults';
import { BudgetEditor, LaneList } from './ConfigEditor';
import { type Budgets, type LaneConfig, budgetProblem, laneLabel, laneProblem, toSolverConfig } from './experiment';
import { GameOfLife } from '@/components/fx/GameOfLife';

const field = 'h-8 border border-line bg-panel px-2 text-[13px] text-fg';
const DEFAULT_SUITE = ['rated-easy', 'rated-medium', 'rated-hard', 'rated-expert', 'requires-search', 'minimal'];
const intOf = (s: string) => (/^\s*\d+\s*$/.test(s) ? Number(s) : NaN);

export function BenchmarkTab({
  source,
  lanes,
  setLanes,
  budgets,
  setBudgets,
}: {
  source: { label: string; givens: readonly number[] } | null;
  lanes: LaneConfig[];
  setLanes: (l: LaneConfig[]) => void;
  budgets: Budgets;
  setBudgets: (b: Budgets) => void;
}) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set(DEFAULT_SUITE));
  const [withSource, setWithSource] = useState(false);
  const [extra, setExtra] = useState<BenchmarkPuzzle[]>([]);
  const [gen, setGen] = useState({ target: 'hard' as DifficultyLabel, first: '1', count: '5' });
  const [genBusy, setGenBusy] = useState(false);
  const [warmups, setWarmups] = useState('3');
  const [repeats, setRepeats] = useState('10');
  const [seed, setSeed] = useState('1');
  const [batch, setBatch] = useState('1');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number; label: string } | null>(null);
  const [result, setResult] = useState<Finished | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const ctl = useRef<{ cancel: AbortController; stop: AbortController } | null>(null);

  const puzzles: BenchmarkPuzzle[] = [
    ...GOLDEN.filter((f) => picked.has(f.id)).map((f) => ({ id: f.id, label: f.label, givens: f.givens, rating: f.rating ?? null, source: `suite ${GOLDEN_VERSION}` })),
    ...(withSource && source ? [{ id: 'open-puzzle', label: source.label, givens: encodeBoard(source.givens), rating: null, source: 'the open puzzle' }] : []),
    ...extra,
  ];
  const w = intOf(warmups);
  const r = intOf(repeats);
  const s = intOf(seed);
  const bt = intOf(batch);
  const runs = puzzles.length * lanes.length * ((Number.isNaN(w) ? 0 : w) + (Number.isNaN(r) ? 0 : r));
  const problem =
    lanes.map(laneProblem).find(Boolean) ??
    budgetProblem(budgets) ??
    (!puzzles.length
      ? 'Choose at least one puzzle.'
      : puzzles.length > 200
        ? 'At most 200 puzzles.'
        : Number.isNaN(w) || w > 20
          ? 'Warm-up rounds: a whole number from 0 to 20.'
          : Number.isNaN(r) || r < 1 || r > 200
            ? 'Repeats: a whole number from 1 to 200.'
            : Number.isNaN(s) || s > 0xffffffff
              ? 'Order seed: a whole number from 0 to 4294967295.'
              : Number.isNaN(bt) || bt < 1 || bt > 1000
                ? 'Runs per measurement: a whole number from 1 to 1000.'
                : null);

  async function addSeeded() {
    const first = intOf(gen.first);
    const count = intOf(gen.count);
    if (Number.isNaN(first) || Number.isNaN(count) || count < 1 || count > 50 || first + count - 1 > 0xffffffff) {
      setMessage('Seeds: a first seed from 0 and a count from 1 to 50.');
      return;
    }
    setGenBusy(true);
    setMessage(null);
    try {
      const out: BenchmarkPuzzle[] = [];
      for (let k = 0; k < count; k++) {
        const seedK = first + k;
        const p = await engine().request('seeded', { target: gen.target, seed: seedK });
        out.push({
          id: `seed-${gen.target}-${seedK}`,
          label: `Seed ${seedK} (${DIFFICULTY_NAME[gen.target]} target)`,
          givens: p.givens,
          rating: p.rating?.label ?? (p.rating?.requiresSearch ? 'requires search' : null),
          source: `generator ${p.generator?.version ?? '?'} seed ${seedK}`,
        });
      }
      setExtra((e) => [...e.filter((x) => !out.some((o) => o.id === x.id)), ...out]);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setGenBusy(false);
    }
  }

  async function run() {
    const spec: BenchmarkSpec = { puzzles, configs: lanes.map((l) => toSolverConfig(l, budgets, false)), warmups: w, repeats: r, seed: s, batch: bt };
    const labels = lanes.map(laneLabel);
    const cancel = new AbortController();
    const stop = new AbortController();
    ctl.current = { cancel, stop };
    setBusy(true);
    setMessage(null);
    setResult(null);
    setProgress({ done: 0, total: runs, label: 'Starting…' });
    try {
      const response = await lab().request('benchmark', spec, {
        signal: cancel.signal,
        stopSignal: stop.signal,
        hardStopMs: budgets.maxMs + 3000,
        onProgress: (p) => setProgress({ done: p.done, total: p.total ?? runs, label: p.label ?? '' }),
      });
      setResult({ spec, labels, response, budgetMs: budgets.maxMs });
      if (response.stopped) setMessage(`Stopped after ${response.records.length} of ${response.plannedRuns} runs; the summary covers the runs that happened.`);
    } catch (err) {
      setMessage(isCancelled(err) ? 'Cancelled. No results were kept.' : `The benchmark failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      ctl.current = null;
      setBusy(false);
      setProgress(null);
    }
  }

  return (
    <div className="space-y-4">
      <Panel title="Configurations">
        <div className="space-y-3">
          <LaneList lanes={lanes} setLanes={setLanes} disabled={busy} noun="configuration" />
          <BudgetEditor budgets={budgets} onChange={setBudgets} traced={false} disabled={busy} />
        </div>
      </Panel>

      <Panel title="Puzzles">
        <fieldset className="space-y-3" disabled={busy}>
          <legend className="sr-only">Puzzles in the suite</legend>
          <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
            {GOLDEN.map((f) => (
              <label key={f.id} className="flex items-start gap-2 text-[13px] text-fg-2" title={f.note}>
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={picked.has(f.id)}
                  onChange={(e) => {
                    const next = new Set(picked);
                    if (e.target.checked) next.add(f.id);
                    else next.delete(f.id);
                    setPicked(next);
                  }}
                />
                <span>
                  {f.label} <span className="text-fg-3">· {f.expect}</span>
                </span>
              </label>
            ))}
            {source ? (
              <label className="flex items-start gap-2 text-[13px] text-fg-2">
                <input type="checkbox" className="mt-1" checked={withSource} onChange={(e) => setWithSource(e.target.checked)} />
                <span>
                  The open puzzle <span className="text-fg-3">· {source.label}</span>
                </span>
              </label>
            ) : null}
          </div>
          <div className="flex flex-wrap items-end gap-2 border-t border-line pt-3">
            <label className="block text-[12px] text-fg-3">
              Generated puzzles: target
              <select className={`${field} mt-0.5 block`} value={gen.target} onChange={(e) => setGen({ ...gen, target: e.target.value as DifficultyLabel })}>
                {DIFFICULTY_LABELS.map((d) => (
                  <option key={d} value={d}>
                    {DIFFICULTY_NAME[d]}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-[12px] text-fg-3">
              First seed
              <input className={`${field} mt-0.5 block w-24 font-mono`} inputMode="numeric" value={gen.first} onChange={(e) => setGen({ ...gen, first: e.target.value })} />
            </label>
            <label className="block text-[12px] text-fg-3">
              Count
              <input className={`${field} mt-0.5 block w-16 font-mono`} inputMode="numeric" value={gen.count} onChange={(e) => setGen({ ...gen, count: e.target.value })} />
            </label>
            <Button size="sm" onClick={() => void addSeeded()} disabled={genBusy}>
              {genBusy ? 'Generating…' : 'Add'}
            </Button>
            {extra.length ? (
              <Button size="sm" variant="ghost" onClick={() => setExtra([])}>
                Remove {extra.length} generated
              </Button>
            ) : null}
          </div>
        </fieldset>
      </Panel>

      <Panel title="Run">
        <div className="space-y-3">
          <fieldset className="flex flex-wrap items-end gap-3" disabled={busy}>
            <legend className="sr-only">Protocol</legend>
            <label className="block text-[12px] text-fg-3">
              Warm-up rounds
              <input className={`${field} mt-0.5 block w-20 font-mono`} inputMode="numeric" value={warmups} onChange={(e) => setWarmups(e.target.value)} />
            </label>
            <label className="block text-[12px] text-fg-3">
              Measured repeats
              <input className={`${field} mt-0.5 block w-20 font-mono`} inputMode="numeric" value={repeats} onChange={(e) => setRepeats(e.target.value)} />
            </label>
            <label className="block text-[12px] text-fg-3" title="Seeds the shuffled run order of every round.">
              Order seed
              <input className={`${field} mt-0.5 block w-28 font-mono`} inputMode="numeric" value={seed} onChange={(e) => setSeed(e.target.value)} />
            </label>
            <label className="block text-[12px] text-fg-3" title="Identical runs timed together; the measurement is their mean. Raise it when results are below the timer's resolution.">
              Runs per measurement
              <input className={`${field} mt-0.5 block w-20 font-mono`} inputMode="numeric" value={batch} onChange={(e) => setBatch(e.target.value)} />
            </label>
            <p className="text-[12px] text-fg-3">
              {puzzles.length} puzzle{puzzles.length === 1 ? '' : 's'} × {lanes.length} configuration{lanes.length === 1 ? '' : 's'} × {Number.isNaN(w + r) ? '?' : w + r} rounds = {runs.toLocaleString('en-US')} measurements{bt > 1 ? ` of ${bt} runs each` : ''}
            </p>
          </fieldset>
          <div className="flex flex-wrap items-center gap-2">
            {busy ? (
              <>
                <Button size="sm" onClick={() => ctl.current?.stop.abort()}>
                  Stop (keep results so far)
                </Button>
                <Button size="sm" variant="danger" onClick={() => ctl.current?.cancel.abort()}>
                  Cancel
                </Button>
              </>
            ) : (
              <Button size="sm" variant="primary" disabled={problem !== null} onClick={() => void run()}>
                Run benchmark
              </Button>
            )}
            {problem && !busy ? <span className="text-[12px] text-err">{problem}</span> : null}
            {message ? (
              <span role="status" className="text-[12px] text-fg-2">
                {message}
              </span>
            ) : null}
          </div>
          {progress ? (
            <div role="status" className="relative isolate space-y-1 overflow-hidden border border-line p-3">
              <GameOfLife aria-hidden className="absolute inset-0 -z-10 text-accent" cellSize={10} gap={2} density={0.2} maxOpacity={0.16} stepInterval={360} />
              <div role="progressbar" aria-label="Benchmark progress" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done} className="h-1.5 w-full overflow-hidden bg-elevated">
                <div className="metal-brushed h-full transition-[width] duration-150" style={{ width: `${progress.total ? (100 * progress.done) / progress.total : 0}%` }} />
              </div>
              <p className="text-[12px] text-fg-3">
                {progress.done.toLocaleString('en-US')} of {progress.total.toLocaleString('en-US')} · {progress.label}
              </p>
            </div>
          ) : null}
          <p className="text-[11px] leading-relaxed text-fg-3">
            Runs are headless (no tracing) in a background worker. Warm-up rounds are discarded; every round measures each configuration on each puzzle once, in an order shuffled from the seed. A run that reaches the budget is censored:
            its time is unknown, so medians and quantiles use finished runs only. Read completion beside time.
          </p>
        </div>
      </Panel>

      {result ? <BenchmarkResults result={result} /> : null}
    </div>
  );
}
