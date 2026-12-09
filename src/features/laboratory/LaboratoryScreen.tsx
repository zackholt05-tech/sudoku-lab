/**
 * Laboratory module: classical solvers on any puzzle source. The Experiment
 * tab traces up to four configurations for step-by-step playback and a
 * side-by-side comparison; the Benchmark tab times configurations headless
 * over a puzzle suite. The source and tab are in the URL. Configurations
 * are shared by both tabs and survive changing the source. Storage is only
 * read: a session opened here is never changed.
 */
'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { type ReactNode, Suspense, useEffect, useMemo, useState } from 'react';
import { isCancelled } from '@/workers/client';
import { ErrorState, LoadingState, Panel, SegmentedControl } from '@/components/ui/primitives';
import { SourceError, type PuzzleSource, loadSource } from '../sources/load';
import { SourcePicker } from '../sources/SourcePicker';
import { type SourceSpec, parseSource, sourceKey, sourceParams } from '../sources/spec';
import { BenchmarkTab } from './BenchmarkTab';
import { type Budgets, DEFAULT_BUDGETS, DEFAULT_LANES, type LaneConfig } from './experiment';
import { ExperimentTab } from './ExperimentTab';

type Tab = 'experiment' | 'benchmark';
const DEFAULT_SOURCE: SourceSpec = { kind: 'golden', id: 'rated-hard' };
const BENCH_BUDGETS: Budgets = { maxMs: 2_000, maxNodes: 50_000_000, maxTraceEvents: 0 };

export function LaboratoryScreen() {
  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-4 px-4 py-5 sm:px-6">
      <div>
        <h1 className="font-display text-[22px] font-medium tracking-[-0.01em] text-fg">Laboratory</h1>
        <p className="text-[13px] text-fg-3">Classical solvers, step by step: backtracking, propagation, exact cover, SAT and logic, traced and benchmarked.</p>
      </div>
      <Suspense fallback={<LoadingState label="Loading…" />}>
        <LabBody />
      </Suspense>
    </div>
  );
}

type Load = { status: 'loading' } | { status: 'failed'; title: string; message: string } | { status: 'ready'; source: PuzzleSource };

function LabBody() {
  const params = useSearchParams();
  const router = useRouter();
  const parsed = useMemo(() => parseSource(new URLSearchParams(params.toString()), DEFAULT_SOURCE), [params]);
  const [tab, setTab] = useState<Tab>(() => (params.get('tab') === 'benchmark' ? 'benchmark' : 'experiment'));
  const [lanes, setLanes] = useState<LaneConfig[]>(DEFAULT_LANES);
  const [budgets, setBudgets] = useState<Budgets>(DEFAULT_BUDGETS);
  const [benchBudgets, setBenchBudgets] = useState<Budgets>(BENCH_BUDGETS);
  const spec = parsed.spec;
  const key = sourceKey(spec);
  const href = (s: SourceSpec, t: Tab) => {
    const q = sourceParams(s);
    if (t === 'benchmark') q.set('tab', 'benchmark');
    return `/laboratory/?${q.toString()}`;
  };
  const replayHref = spec.kind === 'session' ? `/review/?session=${encodeURIComponent(spec.session)}${spec.event !== null ? `&event=${spec.event}` : ''}` : null;
  const changeTab = (t: Tab) => {
    setTab(t);
    window.history.replaceState(null, '', href(spec, t));
  };

  return (
    <div className="space-y-4">
      <SegmentedControl
        label="Laboratory mode"
        value={tab}
        options={[
          { value: 'experiment', label: 'Experiment' },
          { value: 'benchmark', label: 'Benchmark' },
        ]}
        onChange={changeTab}
      />
      <Panel title="Source">
        <SourcePicker key={key} spec={spec} onOpen={(s) => router.push(href(s, tab))} replayHref={replayHref} suite />
        {parsed.error ? (
          <p role="alert" className="mt-2 text-[12px] text-err">
            {parsed.error} Showing a suite puzzle instead.
          </p>
        ) : null}
      </Panel>
      <SourceLoader key={key} spec={spec}>
        {(load) =>
          tab === 'experiment' ? (
            load.status === 'loading' ? (
              <LoadingState label="Opening source…" />
            ) : load.status === 'failed' ? (
              <ErrorState title={load.title}>{load.message}</ErrorState>
            ) : (
              <ExperimentSource source={load.source} replayHref={replayHref} lanes={lanes} setLanes={setLanes} budgets={budgets} setBudgets={setBudgets} />
            )
          ) : (
            <BenchmarkTab
              source={load.status === 'ready' ? { label: load.source.title, givens: load.source.givens } : null}
              lanes={lanes}
              setLanes={setLanes}
              budgets={benchBudgets}
              setBudgets={setBenchBudgets}
            />
          )
        }
      </SourceLoader>
    </div>
  );
}

/** Loads one source (remounted per source) and renders its children with the load state. */
function SourceLoader({ spec, children }: { spec: SourceSpec; children: (load: Load) => ReactNode }) {
  const [initial] = useState(spec);
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  useEffect(() => {
    const ctrl = new AbortController();
    loadSource(initial, ctrl.signal)
      .then((source) => setLoad({ status: 'ready', source }))
      .catch((err: unknown) => {
        if (isCancelled(err) || ctrl.signal.aborted) return;
        if (err instanceof SourceError) setLoad({ status: 'failed', title: err.title, message: err.message });
        else setLoad({ status: 'failed', title: 'This source could not be opened', message: err instanceof Error ? err.message : String(err) });
      });
    return () => ctrl.abort();
  }, [initial]);
  return <>{children(load)}</>;
}

function ExperimentSource({
  source,
  replayHref,
  lanes,
  setLanes,
  budgets,
  setBudgets,
}: {
  source: PuzzleSource;
  replayHref: string | null;
  lanes: LaneConfig[];
  setLanes: (l: LaneConfig[]) => void;
  budgets: Budgets;
  setBudgets: (b: Budgets) => void;
}) {
  const session = source.session;
  const step = session ? session.steps[session.initialStep] : null;
  const entries = useMemo(() => (step ? step.values.flatMap((v, i) => (v && !source.givens[i] ? [i] : [])) : []), [step, source.givens]);
  const [from, setFrom] = useState<'state' | 'givens'>(entries.length ? 'state' : 'givens');
  const start = from === 'state' && step ? step.values : source.givens;
  const playerEntries = useMemo(() => new Set(from === 'state' ? entries : []), [from, entries]);
  const clues = source.givens.filter(Boolean).length;
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-[15px] text-fg">{source.title}</h2>
        <p className="text-[13px] text-fg-3">
          {source.description} {clues} clues.
        </p>
      </div>
      {session && step ? (
        <Panel title="Start from">
          <div className="space-y-2 text-[13px] text-fg-2">
            <SegmentedControl
              size="sm"
              label="Board the runs start from"
              value={from}
              options={[
                { value: 'state', label: `Board at ${step.label.split(' ')[0]}`, disabled: !entries.length },
                { value: 'givens', label: 'Givens only' },
              ]}
              onChange={setFrom}
            />
            <p className="text-[12px] text-fg-3">
              {from === 'state'
                ? `${entries.length} player entr${entries.length === 1 ? 'y is' : 'ies are'} treated as fixed (marked with a dot on the boards). If any is wrong, the solvers report no solution or invalid givens.`
                : 'Only the puzzle’s givens; the player’s entries are ignored.'}
              {replayHref ? (
                <>
                  {' '}
                  <Link href={replayHref} className="text-accent underline-offset-2 hover:underline">
                    Back to the replay
                  </Link>
                </>
              ) : null}
            </p>
          </div>
        </Panel>
      ) : null}
      <ExperimentTab key={from} start={start} playerEntries={playerEntries} lanes={lanes} setLanes={setLanes} budgets={budgets} setBudgets={setBudgets} />
    </div>
  );
}
