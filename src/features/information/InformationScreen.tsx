/**
 * Information module: candidate information for any state, from the current
 * game (read-only), a stored session at an event, a seeded or pasted puzzle,
 * or a named fixture. Board layers, metrics, a cell inspector, the U / Σk
 * timeline, unit summaries, the constraint graph and exports. Never writes
 * storage and never changes Play.
 */
'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { encodeBoard } from '@/domain/sudoku/core';
import { ErrorState, LoadingState, Panel, SegmentedControl } from '@/components/ui/primitives';
import { ChartCard } from '@/components/charts/frame';
import { analysis } from '@/workers/analysis-client';
import { isCancelled } from '@/workers/client';
import { ConstraintGraph } from './ConstraintGraph';
import { CellInspector } from './CellInspector';
import { InfoBoard, LAYER_TEXT, type Layer } from './InfoBoard';
import { InfoMetrics, LayerLegend } from './InfoMetrics';
import { InfoTimeline } from './InfoTimeline';
import { InfoExports } from './InfoExports';
import { SourceError, loadSource, solverTimeline } from './load';
import { SourcePicker } from '../sources/SourcePicker';
import { sourceKey } from '../sources/spec';
import { type LoadedSource, type SourceSpec, type Timeline, parseSource, sourceQuery } from './sources';
import { UnitSummary } from './UnitSummary';
import { type LogicalLayer, buildView } from './view';

export function InformationScreen() {
  return (
    <div className="mx-auto w-full max-w-[1400px] space-y-4 px-4 py-5 sm:px-6">
      <div>
        <h1 className="font-display text-[22px] font-medium tracking-[-0.01em] text-fg">Information</h1>
        <p className="text-[13px] text-fg-3">Candidates and local uncertainty for any board state.</p>
      </div>
      <Suspense fallback={<LoadingState label="Loading…" />}>
        <InformationBody />
      </Suspense>
    </div>
  );
}

type Load = { status: 'loading' } | { status: 'failed'; title: string; message: string } | { status: 'ready'; source: LoadedSource };

/** Identity of a source without the event (moving along a session's events does not reload it). */

function InformationBody() {
  const params = useSearchParams();
  const router = useRouter();
  const parsed = useMemo(() => parseSource(new URLSearchParams(params.toString())), [params]);
  const key = sourceKey(parsed.spec);
  const open = (s: SourceSpec) => router.push(`/information/${sourceQuery(s)}`);
  const spec = parsed.spec;
  const replayHref = spec.kind === 'session' ? `/review/?session=${encodeURIComponent(spec.session)}${spec.event !== null ? `&event=${spec.event}` : ''}` : null;

  return (
    <div className="space-y-4">
      <Panel title="Source">
        <SourcePicker key={key} spec={spec} onOpen={open} replayHref={replayHref} />
        {parsed.error ? (
          <p role="alert" className="mt-2 text-[12px] text-err">
            {parsed.error} Showing the classic puzzle instead.
          </p>
        ) : null}
      </Panel>
      <SourceView key={key} spec={spec} />
    </div>
  );
}

/** Loads one source (remounted per source, so a session's event changes do not reload it). */
function SourceView({ spec }: { spec: SourceSpec }) {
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
  if (load.status === 'loading') return <LoadingState label="Opening source…" />;
  if (load.status === 'failed') return <ErrorState title={load.title}>{load.message}</ErrorState>;
  return <Workbench source={load.source} />;
}

type SolverState = { status: 'ready'; from: string; timeline: Timeline } | { status: 'failed'; from: string; message: string } | null;

function Workbench({ source }: { source: LoadedSource }) {
  const events = source.events;
  const [mode, setMode] = useState<'events' | 'solver'>(events ? 'events' : 'solver');
  const [eventIndex, setEventIndex] = useState(events?.initialStep ?? 0);
  const [solverPos, setSolverPos] = useState({ from: '', index: 0 });
  const [solver, setSolver] = useState<SolverState>(null);
  const [selected, setSelected] = useState(() => Math.max(0, source.values.findIndex((v) => v === 0)));
  const [layer, setLayer] = useState<Layer>('uncertainty');
  const [logical, setLogical] = useState<{ key: string; layer: LogicalLayer | null } | null>(null);

  // The logical solve starts from the source board, or from the selected event of a session.
  const solverFrom = encodeBoard(events ? events.timeline.steps[eventIndex].values : source.values);
  useEffect(() => {
    if (mode !== 'solver') return;
    const ctrl = new AbortController();
    const from = solverFrom;
    solverTimeline(Array.from(from, Number), source.solution, ctrl.signal)
      .then((timeline) => setSolver({ status: 'ready', from, timeline }))
      .catch((err: unknown) => {
        if (!ctrl.signal.aborted && !isCancelled(err)) setSolver({ status: 'failed', from, message: err instanceof Error ? err.message : String(err) });
      });
    return () => ctrl.abort();
  }, [mode, solverFrom, source.solution]);

  const solverReady = solver?.status === 'ready' && solver.from === solverFrom ? solver.timeline : null;
  const solverFailed = solver?.status === 'failed' && solver.from === solverFrom ? solver.message : null;
  const timeline: Timeline | null = mode === 'events' ? events!.timeline : solverReady;
  const solverIndex = solverPos.from === solverFrom ? solverPos.index : 0;
  const setSolverIndex = (i: number) => setSolverPos({ from: solverFrom, index: i });
  const index = mode === 'events' ? eventIndex : solverIndex;
  const fallback = useMemo(() => ({ values: source.values, notes: null, masks: null, label: 'Start', cells: [] as number[] }), [source.values]);
  const step = timeline?.steps[index] ?? fallback;
  const point = timeline?.series[index];
  const valuesKey = encodeBoard(step.values);
  const valid = point?.validity === 'valid';

  // Proof-reduced candidates for the selected values (valid states only), from the worker.
  useEffect(() => {
    if (!valid) return;
    let live = true;
    const t = setTimeout(() => {
      analysis()
        .request('information', { values: valuesKey, givens: encodeBoard(source.givens), solution: source.solution ? encodeBoard(source.solution) : null })
        .then((r) => {
          if (!live) return;
          setLogical({ key: valuesKey, layer: r.logical ? { masks: r.logical.masks, totals: r.logical.totals, steps: r.logical.steps, solved: r.logical.solved } : null });
        })
        .catch(() => live && setLogical({ key: valuesKey, layer: null }));
    }, 60);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [valid, valuesKey, source.givens, source.solution]);

  // Keep a session's event position in the URL so the view can be linked.
  useEffect(() => {
    if (source.spec.kind !== 'session' || mode !== 'events') return;
    const seq = events!.timeline.steps[eventIndex].seq;
    const url = `/information/${sourceQuery({ ...source.spec, event: seq ?? null })}`;
    window.history.replaceState(null, '', url);
  }, [source.spec, mode, events, eventIndex]);

  const logicalLayer = valid && logical?.key === valuesKey ? logical.layer : null;
  const view = useMemo(
    () => buildView(source, step, point, timeline?.basis ?? 'Local legal candidates', logicalLayer),
    [source, step, point, timeline, logicalLayer],
  );
  const highlight = useMemo(() => new Set(step.cells), [step.cells]);
  const layers: Layer[] = ['uncertainty', 'count', 'logical', 'reductions', ...(events ? (['notes'] as Layer[]) : []), 'values'];

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-[15px] text-fg">{source.title}</h2>
        <p className="text-[13px] text-fg-3">{source.description}</p>
      </div>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,min(560px,calc(100dvh-240px)))_minmax(0,1fr)]">
        <div className="min-w-0 space-y-3">
          <label className="flex items-center gap-2 text-[13px] text-fg-2">
            Layer
            <select className="h-8 border border-line bg-panel px-2 text-[13px] text-fg" value={layer} onChange={(e) => setLayer(e.target.value as Layer)}>
              {layers.map((l) => (
                <option key={l} value={l}>
                  {LAYER_TEXT[l]}
                </option>
              ))}
            </select>
          </label>
          <InfoBoard
            view={view}
            layer={layer}
            selected={selected}
            onSelect={setSelected}
            highlight={highlight}
            label={`${LAYER_TEXT[layer]} layer, ${step.label}. Arrow keys move between cells.`}
          />
          <LayerLegend layer={layer} view={view} />
        </div>
        <div className="min-w-0 space-y-4">
          <Panel title="Measures">
            <InfoMetrics view={view} pending={!point} />
          </Panel>
          <Panel title="Selected cell">
            <CellInspector view={view} cell={selected} />
          </Panel>
        </div>
      </div>

      <ChartCard
        title="Timeline"
        meta={timeline ? `${timeline.steps.length} states` : undefined}
        controls={
          events ? (
            <SegmentedControl
              size="sm"
              label="Timeline source"
              value={mode}
              options={[
                { value: 'events', label: 'Recorded events' },
                { value: 'solver', label: 'Logical solve' },
              ]}
              onChange={setMode}
            />
          ) : undefined
        }
      >
        {timeline ? (
          <>
            {mode === 'solver' ? (
              <p className="mb-2 text-[12px] text-fg-3">
                Canonical logical solve from {events ? `the board at ${events.timeline.steps[eventIndex].label}` : 'the source board'}: {timeline.steps.length - 1} deduction
                {timeline.steps.length === 2 ? '' : 's'},{' '}
                {timeline.status === 'solved' ? 'solved by the supported techniques.' : timeline.status === 'stalled' ? 'stopped with no supported deduction left.' : `not run (${timeline.status}).`}
              </p>
            ) : null}
            <InfoTimeline timeline={timeline} index={index} onIndex={mode === 'events' ? setEventIndex : setSolverIndex} />
          </>
        ) : solverFailed ? (
          <ErrorState title="The logical solve failed">{solverFailed}</ErrorState>
        ) : (
          <LoadingState label="Running the logical solve…" />
        )}
      </ChartCard>

      <Panel title="Units">
        <UnitSummary view={view} />
      </Panel>
      <Panel title="Constraint graph">
        <ConstraintGraph cells={view.measured.cells} selected={selected} onSelect={setSelected} />
      </Panel>
      {timeline ? (
        <Panel title="Export">
          <InfoExports source={source} timeline={timeline} index={index} view={view} />
        </Panel>
      ) : null}
    </div>
  );
}
