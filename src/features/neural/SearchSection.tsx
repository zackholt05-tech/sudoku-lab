/**
 * Search, with and without a model, on the workbench's board. Three exact
 * searches share one engine (MRV with forward checking) and differ only in
 * the order digits are tried: ascending, least constraining value, or the
 * selected model's probabilities. Greedy decoding (no search, no
 * backtracking) runs alongside for contrast. All four run in the neural
 * worker; times are measured here. The published sample results follow.
 */
'use client';

import { useEffect, useRef, useState } from 'react';
import { type Board, encodeBoard } from '@/domain/sudoku/core';
import { checkInput, type GreedyResult } from '@/ml/decode';
import type { ModelEntry } from '@/ml/manifest';
import type { SearchResult } from '@/ml/search';
import { Button, cx } from '@/components/ui/primitives';
import { isCancelled } from '@/workers/client';
import { neural } from '@/workers/neural-client';
import { fmtInt } from './data';
import { GuidedChart } from './GuidedChart';
import { allowDownloads, ensureModel } from './models';
import { SectionHead } from './NeuralScreen';

const BUDGET = { maxNodes: 200_000, maxMs: 10_000 };

type Lane = { id: string; label: string; detail: string; result: SearchResult | GreedyResult | null; error?: string };

export function SearchSection({ input, solution, models, entry }: { input: Board; solution: Board | null; models: ModelEntry[]; entry: ModelEntry }) {
  const [lanes, setLanes] = useState<Lane[] | null>(null);
  const [running, setRunning] = useState(false);
  const ctrl = useRef<AbortController | null>(null);
  const ok = checkInput(input).ok;
  useEffect(() => () => ctrl.current?.abort(), []);
  useEffect(() => setLanes(null), [entry.id]);

  const run = async () => {
    allowDownloads();
    ctrl.current?.abort();
    const c = new AbortController();
    ctrl.current = c;
    const givens = encodeBoard(input);
    const plan: Lane[] = [
      { id: 'ascending', label: 'Ascending digits', detail: 'MRV + forward checking, digits 1 to 9', result: null },
      { id: 'lcv', label: 'Least constraining value', detail: 'MRV + forward checking, fewest peers ruled out first', result: null },
      { id: 'model', label: `${entry.title} order`, detail: 'MRV + forward checking, most probable digit first', result: null },
      { id: 'greedy', label: `${entry.title}, greedy`, detail: 'No search: place the most confident digit, run again', result: null },
    ];
    setLanes(plan);
    setRunning(true);
    try {
      await ensureModel(entry);
      for (const lane of plan) {
        if (c.signal.aborted) return;
        try {
          lane.result =
            lane.id === 'greedy'
              ? await neural().request('greedy', { id: entry.id, givens }, { signal: c.signal })
              : await neural().request('search', { id: lane.id === 'model' ? entry.id : null, givens, order: lane.id as 'ascending' | 'lcv' | 'model', budget: BUDGET }, { signal: c.signal });
        } catch (err) {
          if (isCancelled(err)) return;
          lane.error = err instanceof Error ? err.message : String(err);
        }
        setLanes([...plan]);
      }
    } catch (err) {
      if (!isCancelled(err)) setLanes(plan.map((l) => ({ ...l, error: err instanceof Error ? err.message : String(err) })));
    } finally {
      if (ctrl.current === c) setRunning(false);
    }
  };

  const exact = lanes?.filter((l) => l.id !== 'greedy' && l.result && 'nodes' in l.result) ?? [];
  const maxNodes = Math.max(1, ...exact.map((l) => (l.result as SearchResult).nodes));
  const asc = lanes?.find((l) => l.id === 'ascending')?.result as SearchResult | null | undefined;
  const mod = lanes?.find((l) => l.id === 'model')?.result as SearchResult | null | undefined;
  const summary =
    asc && mod
      ? `On this board the model's order searched ${fmtInt(mod.nodes)} nodes against ${fmtInt(asc.nodes)} in ascending order (${mod.nodes === asc.nodes ? 'the same' : mod.nodes < asc.nodes ? `${fmtInt(asc.nodes - mod.nodes)} fewer` : `${fmtInt(mod.nodes - asc.nodes)} more`}), and took ${mod.totalMs.toFixed(1)} ms against ${asc.totalMs.toFixed(2)} ms, ${mod.modelMs.toFixed(1)} ms of it in ${fmtInt(mod.modelCalls)} model calls.`
      : null;

  return (
    <section aria-labelledby="search" className="space-y-6 pt-14">
      <SectionHead id="search" kicker="02 · Search" title="Does the model make search shorter?">
        Exact search tries digits in some order and backtracks when it hits a contradiction. Here the same search runs three times on this board,
        changing only that order; the model can reorder digits but never skip one, so every run still finds the solution. Greedy decoding, which never
        backtracks, runs alongside for contrast.
      </SectionHead>
      <div className="border border-line bg-panel">
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
          <Button size="sm" variant="primary" onClick={run} disabled={!ok || running || !models.length}>
            {running ? 'Solving…' : 'Solve this board four ways'}
          </Button>
          <span className="text-[12px] text-fg-3">Runs in the worker with a {fmtInt(BUDGET.maxNodes)}-node, {BUDGET.maxMs / 1000} s budget per search.</span>
        </div>
        <div className="divide-y divide-line">
          {(lanes ?? []).map((l) => (
            <LaneRow key={l.id} lane={l} maxNodes={maxNodes} solution={solution} />
          ))}
          {!lanes ? <p className="px-4 py-6 text-[13px] text-fg-3">{ok ? 'Press the button to run all four on the workbench board.' : 'The workbench board cannot be searched as it is.'}</p> : null}
        </div>
        {summary ? <p className="border-t border-line px-4 py-3 text-[13px] leading-relaxed text-fg-2">{summary}</p> : null}
      </div>
      <GuidedChart />
    </section>
  );
}

function LaneRow({ lane, maxNodes, solution }: { lane: Lane; maxNodes: number; solution: Board | null }) {
  const r = lane.result;
  const search = r && 'nodes' in r ? r : null;
  const greedy = r && !('nodes' in r) ? r : null;
  const status = lane.error
    ? 'Failed'
    : search
      ? search.status === 'solved'
        ? search.fallback
          ? 'Solved (model failed; ascending used)'
          : 'Solved'
        : search.status === 'budget'
          ? 'Budget reached'
          : search.status === 'unsatisfiable'
            ? 'No solution'
            : 'Stopped'
      : greedy
        ? greedy.status === 'solved'
          ? solution && greedy.board.some((v, i) => v !== solution[i])
            ? 'Completed, but wrong'
            : 'Solved'
          : greedy.status === 'dead-end'
            ? 'Dead end'
            : greedy.status === 'invalid'
              ? 'Invalid board'
              : 'Stopped'
        : 'Waiting';
  const good = status === 'Solved' || status.startsWith('Solved');
  return (
    <div className="grid gap-x-6 gap-y-2 px-4 py-3 md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)_minmax(0,16rem)] md:items-center">
      <div>
        <div className="text-[14px] text-fg">{lane.label}</div>
        <div className="text-[12px] text-fg-3">{lane.detail}</div>
      </div>
      <div className="min-w-0">
        {search ? (
          <div className="flex items-center gap-3">
            <span className="relative h-3 flex-1 bg-elevated" aria-hidden>
              <span className="absolute inset-y-0 left-0 bg-accent transition-[width] duration-500" style={{ width: `${(100 * search.nodes) / maxNodes}%` }} />
            </span>
            <span className="w-28 shrink-0 text-right font-mono text-[12px] text-fg-2 num-tabular">{fmtInt(search.nodes)} nodes</span>
          </div>
        ) : greedy ? (
          <span className="font-mono text-[12px] text-fg-2 num-tabular">{greedy.steps.length} placements, no backtracking</span>
        ) : lane.error ? (
          <span className="text-[12px] text-err">{lane.error}</span>
        ) : (
          <span className="text-[12px] text-fg-3">…</span>
        )}
      </div>
      <div className="flex items-center justify-between gap-3 text-[12px] md:justify-end">
        <span className={cx('font-medium', lane.error || status === 'Dead end' || status.includes('wrong') ? 'text-warn' : good ? 'text-ok' : 'text-fg-3')}>{status}</span>
        <span className="font-mono text-fg-3 num-tabular">
          {search ? `${fmtInt(search.backtracks)} back · ${search.totalMs.toFixed(search.totalMs < 1 ? 2 : 1)} ms` : greedy ? `${greedy.modelCalls} calls · ${greedy.totalMs.toFixed(0)} ms` : ''}
        </span>
      </div>
    </div>
  );
}
