/**
 * Playback of one or more recorded solver runs. A single position drives
 * every lane, synchronised either by step (the same event count everywhere)
 * or by progress (the same fraction of each trace). Controls: play/pause,
 * speed, step, scrub, reset and jumps to the next or previous decision,
 * dead end, backtrack or deduction of the focused run. Each lane shows its
 * board at that step; the focused run also gets its event log, search tree
 * and family-specific view. On narrow screens one lane shows at a time.
 */
'use client';

import { useEffect, useMemo, useState } from 'react';
import { EV, type Trace, type TraceIndex, eventAt, nextIn, prevIn } from '@/domain/solvers/trace';
import type { Family } from '@/domain/solvers/types';
import type { SolveResponse } from '@/workers/lab-handlers';
import { Button, IconButton, SegmentedControl, cx } from '@/components/ui/primitives';
import { IconJumpBack, IconJumpForward, IconPause, IconRestart, IconResume, IconStepBack, IconStepForward } from '@/components/ui/icons';
import { downloadText } from '@/lib/download';
import { encodeBoard } from '@/domain/sudoku/core';
import { LANE_COLOR } from './ConfigEditor';
import { countBefore, deductionAt, describeEvent, eventTone, lastEventOf, resultJson, snapshotAt, STATUS_TEXT, STATUS_TONE, statusDetail, traceCsv } from './describe';
import { DeductionList, EventWindow } from './EventLists';
import { ExactCoverView } from './ExactCoverView';
import { type LaneConfig, type SyncMode, laneLabel, lanePositions, scrubMax } from './experiment';
import { LabBoard } from './LabBoard';
import { SatView } from './SatView';
import { SearchTreeView } from './SearchTreeView';

export interface LaneResult {
  lane: LaneConfig;
  family: Family;
  res: SolveResponse;
}

type Speed = 1 | 10 | 100 | 1000 | 10000;
const SPEEDS: { value: `${Speed}`; label: string }[] = [
  { value: '1', label: '1/s' },
  { value: '10', label: '10/s' },
  { value: '100', label: '100/s' },
  { value: '1000', label: '1k/s' },
  { value: '10000', label: '10k/s' },
];

type JumpKind = 'decisions' | 'contradictions' | 'backtracks' | 'deductions';
const JUMP_TEXT: Record<JumpKind, string> = { decisions: 'decision', contradictions: 'dead end', backtracks: 'backtrack', deductions: 'deduction' };

const TONE_TEXT = { ok: 'text-ok', warn: 'text-warn', err: 'text-err', neutral: 'text-fg-2' } as const;

const fmt = (n: number) => n.toLocaleString('en-US');

export function Playback({ runs, start, playerEntries }: { runs: LaneResult[]; start: readonly number[]; playerEntries: ReadonlySet<number> }) {
  const [sync, setSync] = useState<SyncMode>('step');
  const [pos, setPos] = useState(0);
  const [focus, setFocus] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<Speed>(100);
  const [jump, setJump] = useState<JumpKind>('contradictions');

  const recorded = runs.map((r) => r.res.trace?.recorded ?? 0);
  const max = scrubMax(sync, focus, recorded);
  const positions = lanePositions(sync, pos, focus, recorded);
  const fpos = positions[focus];
  const focused = runs[focus];
  const ftrace = focused.res.trace;
  const findex = focused.res.index;

  useEffect(() => {
    if (!playing) return;
    const per = speed >= 20 ? Math.round(speed / 20) : 1;
    const t = setTimeout(
      () => {
        const next = Math.min(max, pos + per);
        setPos(next);
        if (next >= max) setPlaying(false);
      },
      speed >= 20 ? 50 : 1000 / speed,
    );
    return () => clearTimeout(t);
  }, [playing, pos, speed, max]);

  const go = (p: number) => {
    setPlaying(false);
    setPos(Math.max(0, Math.min(max, p)));
  };
  const toggle = () => {
    if (!playing && pos >= max) setPos(0);
    setPlaying((p) => !p);
  };
  const changeSync = (s: SyncMode) => {
    setSync(s);
    setPos(fpos);
  };
  const changeFocus = (i: number) => {
    if (sync === 'progress') setPos(positions[i]);
    setFocus(i);
  };
  // By step, `pos` is the shared event count; by progress it is the focused
  // run's position. Either way a position in the focused run is a valid `pos`.
  const jumpKinds = (Object.keys(JUMP_TEXT) as JumpKind[]).filter((k) => (findex?.[k].length ?? 0) > 0);
  // The chosen kind may not occur in the focused run; the menu then shows its first kind.
  const activeJump = jumpKinds.includes(jump) ? jump : jumpKinds[0];
  const list = activeJump ? findex?.[activeJump] : undefined;
  const prevJump = list ? prevIn(list, fpos - 1) : -1;
  const nextJump = list ? nextIn(list, fpos - 1) : -1;

  return (
    <div className="space-y-4">
      <section aria-label="Playback controls" className="space-y-3 rounded-lg border border-line bg-panel p-3">
        <div className="flex flex-wrap items-center gap-2">
          <IconButton label="Reset to the start" onClick={() => go(0)}>
            <IconRestart />
          </IconButton>
          <IconButton label="Step back one event" onClick={() => go(pos - 1)} disabled={pos <= 0}>
            <IconStepBack />
          </IconButton>
          <IconButton label={playing ? 'Pause' : 'Play'} pressed={playing} onClick={toggle} disabled={max === 0}>
            {playing ? <IconPause /> : <IconResume />}
          </IconButton>
          <IconButton label="Step forward one event" onClick={() => go(pos + 1)} disabled={pos >= max}>
            <IconStepForward />
          </IconButton>
          <SegmentedControl size="sm" label="Playback speed (events per second)" value={String(speed) as `${Speed}`} options={SPEEDS} onChange={(v) => setSpeed(Number(v) as Speed)} />
          {runs.length > 1 ? (
            <SegmentedControl
              size="sm"
              label="Synchronise runs"
              value={sync}
              options={[
                { value: 'step', label: 'Same step' },
                { value: 'progress', label: 'Same progress' },
              ]}
              onChange={changeSync}
            />
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <input
            type="range"
            min={0}
            max={max}
            value={pos}
            onChange={(e) => go(Number(e.target.value))}
            aria-label="Playback position"
            aria-valuetext={`Event ${fmt(fpos)} of ${fmt(recorded[focus])} in run ${focus + 1}`}
            className="min-w-48 flex-1 accent-[var(--accent)]"
          />
          <span className="font-mono text-[12px] text-fg-2 num-tabular">
            {fmt(fpos)} / {fmt(recorded[focus])}
          </span>
        </div>
        {jumpKinds.length ? (
          <div className="flex flex-wrap items-center gap-2 text-[13px] text-fg-2">
            <label className="flex items-center gap-2">
              Jump to
              <select className="h-8 rounded-md border border-line bg-panel px-2 text-[13px] text-fg" value={activeJump} onChange={(e) => setJump(e.target.value as JumpKind)}>
                {jumpKinds.map((k) => (
                  <option key={k} value={k}>
                    {JUMP_TEXT[k]} ({fmt(findex![k].length)})
                  </option>
                ))}
              </select>
            </label>
            <Button size="sm" variant="ghost" disabled={prevJump < 0} onClick={() => go(prevJump + 1)}>
              <IconJumpBack /> Previous
            </Button>
            <Button size="sm" variant="ghost" disabled={nextJump < 0} onClick={() => go(nextJump + 1)}>
              Next <IconJumpForward />
            </Button>
            <span className="text-[12px] text-fg-3">in run {focus + 1}</span>
          </div>
        ) : null}
      </section>

      {runs.length > 1 ? (
        <div className="md:hidden">
          <SegmentedControl
            size="sm"
            label="Run shown"
            value={String(focus)}
            options={runs.map((_, i) => ({ value: String(i), label: `Run ${i + 1}` }))}
            onChange={(v) => changeFocus(Number(v))}
          />
        </div>
      ) : null}
      <div className={cx('grid gap-4', runs.length === 1 ? 'md:grid-cols-[minmax(0,520px)]' : runs.length === 2 ? 'md:grid-cols-2 2xl:grid-cols-[repeat(2,minmax(0,600px))]' : runs.length === 3 ? 'md:grid-cols-2 lg:grid-cols-3' : 'md:grid-cols-2 xl:grid-cols-4')}>
        {runs.map((r, i) => (
          <LanePanel key={r.lane.key} run={r} index={i} position={positions[i]} focused={i === focus} onFocus={() => changeFocus(i)} start={start} playerEntries={playerEntries} multi={runs.length > 1} />
        ))}
      </div>

      {ftrace && findex ? <FocusDetails run={focused} index={focus} trace={ftrace} traceIndex={findex} position={fpos} onSeek={go} start={start} /> : null}
    </div>
  );
}

function LanePanel({
  run,
  index,
  position,
  focused,
  onFocus,
  start,
  playerEntries,
  multi,
}: {
  run: LaneResult;
  index: number;
  position: number;
  focused: boolean;
  onFocus: () => void;
  start: readonly number[];
  playerEntries: ReadonlySet<number>;
  multi: boolean;
}) {
  const { res, lane, family } = run;
  const trace = res.trace;
  const snap = useMemo(() => (trace ? snapshotAt(trace, position) : null), [trace, position]);
  const r = res.result;
  const current = trace && position > 0 ? eventAt(trace, position - 1) : null;
  const deduction = useMemo(
    () => (trace && current?.kind === EV.logicalDeduction ? deductionAt(trace, position - 1, Number(lane.options.maxTier)) : null),
    [trace, current?.kind, position, lane.options.maxTier],
  );
  const focusCells = deduction
    ? [...new Set([...deduction.placements, ...deduction.eliminations].map((t) => t.cell))]
    : current
      ? [current.cell, ...(current.kind === EV.contradiction && current.aux2 >= 0 && family === 'csp' ? [current.aux2] : [])].filter((c) => c >= 0)
      : [];
  const ix = res.index;
  const counters = ix
    ? ([
        ['Decisions', ix.decisions],
        ['Dead ends', ix.contradictions],
        ['Backtracks', ix.backtracks],
        ['Deductions', ix.deductions],
      ] as const).filter(([, l]) => l.length > 0)
    : [];
  return (
    <section
      aria-label={`Run ${index + 1}: ${laneLabel(lane)}`}
      className={cx('min-w-0 space-y-2 rounded-lg border bg-panel p-3', focused && multi ? 'border-line-strong' : 'border-line', !focused && 'hidden md:block')}
    >
      <header className="space-y-0.5">
        <div className="flex items-center gap-2">
          <span aria-hidden className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: LANE_COLOR[index] }} />
          <h3 className="min-w-0 truncate text-[13px] text-fg">
            Run {index + 1} · {laneLabel(lane)}
          </h3>
          {multi ? (
            focused ? (
              <span className="ml-auto shrink-0 text-[11px] text-fg-3">In detail below</span>
            ) : (
              <button type="button" onClick={onFocus} className="ml-auto shrink-0 rounded px-1.5 text-[11px] text-accent hover:underline">
                Show in detail
              </button>
            )
          ) : null}
        </div>
        <p className="text-[12px]">
          <span className={TONE_TEXT[STATUS_TONE[r.status]]}>{STATUS_TEXT[r.status]}</span>
          <span className="text-fg-3">
            {' '}
            · {r.elapsedComputeMs.toFixed(1)} ms compute in the TypeScript worker, with tracing (not a benchmark)
          </span>
        </p>
      </header>
      {trace && snap ? (
        <>
          <LabBoard
            values={snap.values}
            display={snap.display}
            fixed={start}
            playerEntries={playerEntries}
            focus={current ? { cells: focusCells, tone: eventTone(current.kind) } : null}
            evidence={deduction}
            label={`Run ${index + 1} board after ${position} of ${trace.recorded} events`}
          />
          <p className="min-h-[2.5em] text-[12px] leading-snug text-fg-2" aria-live={focused ? 'polite' : undefined}>
            {current ? (
              <>
                <span className="font-mono text-fg-3 num-tabular">#{fmt(position)}</span> {describeEvent(trace, current, family)}
                {current.depth ? <span className="text-fg-3"> · depth {current.depth}</span> : null}
              </>
            ) : (
              'Start: the board the run begins from.'
            )}
          </p>
          {deduction ? (
            <p className="text-[11px] text-fg-3">
              Shaded: the evidence. <span className="text-err line-through">Struck</span>: candidates removed. Outlined: the digit placed.
            </p>
          ) : null}
          {counters.length ? (
            <dl className="flex flex-wrap gap-x-4 gap-y-1 text-[11px]">
              {counters.map(([k, l]) => (
                <div key={k} className="flex gap-1">
                  <dt className="text-fg-3">{k}</dt>
                  <dd className="font-mono text-fg-2 num-tabular">
                    {fmt(countBefore(l, position))}
                    <span className="text-fg-3">/{fmt(l.length)}</span>
                  </dd>
                </div>
              ))}
            </dl>
          ) : null}
          {trace.truncated ? (
            <p className={cx('text-[12px]', position >= trace.recorded ? 'text-warn' : 'text-fg-3')}>
              Trace ends at event {fmt(trace.recorded)} of {fmt(trace.total)}; the final result is reported above, not on this board.
            </p>
          ) : null}
        </>
      ) : (
        <p className="text-[12px] text-fg-3">{statusDetail(r)}</p>
      )}
    </section>
  );
}

type View = 'events' | 'tree' | 'cover' | 'sat' | 'deductions';

function FocusDetails({ run, index, trace, traceIndex, position, onSeek, start }: { run: LaneResult; index: number; trace: Trace; traceIndex: TraceIndex; position: number; onSeek: (p: number) => void; start: readonly number[] }) {
  const { family, res, lane } = run;
  const views: { value: View; label: string }[] = [
    { value: 'events', label: 'Events' },
    ...(res.tree && family !== 'logic' ? [{ value: 'tree' as const, label: 'Search tree' }] : []),
    ...(family === 'exact-cover' ? [{ value: 'cover' as const, label: 'Exact cover' }] : []),
    ...(family === 'sat' ? [{ value: 'sat' as const, label: 'SAT variables' }] : []),
    ...(traceIndex.deductions.length ? [{ value: 'deductions' as const, label: 'Deductions' }] : []),
  ];
  const [chosen, setView] = useState<View>('events');
  const view = views.some((v) => v.value === chosen) ? chosen : 'events';
  const snap = useMemo(() => (view === 'cover' || view === 'sat' ? snapshotAt(trace, position) : null), [view, trace, position]);
  const lastSelect = view === 'cover' ? lastEventOf(trace, position, [EV.selectVariable]) : null;
  const current = position > 0 ? eventAt(trace, position - 1) : null;
  const base = `sudoku-lab-run-${index + 1}-${lane.algorithmId}`;
  return (
    <section aria-label={`Details of run ${index + 1}`} className="min-w-0 rounded-lg border border-line bg-panel">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-4 py-2.5">
        <h3 className="label-instrument">Run {index + 1} in detail</h3>
        <SegmentedControl size="sm" label="Detail view" value={view} options={views} onChange={setView} />
        <span className="flex-1" />
        <Button
          size="sm"
          variant="ghost"
          onClick={() => downloadText(JSON.stringify(resultJson(res.result, trace, encodeBoard(start), { lane: laneLabel(lane) }), null, 2), `${base}.json`, 'application/json')}
        >
          Result (JSON)
        </Button>
        <Button size="sm" variant="ghost" onClick={() => downloadText(traceCsv(trace, family), `${base}-trace.csv`, 'text/csv')}>
          Trace (CSV)
        </Button>
      </header>
      <div className="p-4">
        {view === 'events' ? (
          <EventWindow trace={trace} position={position} family={family} onSeek={onSeek} />
        ) : view === 'tree' && res.tree ? (
          <SearchTreeView tree={res.tree} position={position} onSeek={onSeek} label={`Search tree of run ${index + 1}`} />
        ) : view === 'cover' && snap ? (
          <ExactCoverView values={snap.values} display={snap.display} chosen={lastSelect ? lastSelect.aux1 : null} />
        ) : view === 'sat' && snap ? (
          <SatView values={snap.values} display={snap.display} fixed={start} level={current?.depth ?? 0} clauses={res.result.metrics.clauses ?? null} />
        ) : view === 'deductions' ? (
          <DeductionList trace={trace} index={traceIndex} position={position} onSeek={onSeek} />
        ) : null}
        <p className="mt-3 text-[11px] text-fg-3">{statusDetail(res.result)}</p>
      </div>
    </section>
  );
}
