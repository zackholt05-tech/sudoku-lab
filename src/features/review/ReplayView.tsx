/**
 * Replay of one stored session: the board at any event, reconstructed from
 * the puzzle and the event stream (independent of any live game), with
 * playback, a scrubber, the event timeline, an inspector and a summary.
 * The position is kept in the URL (?session=…&event=seq) for direct links.
 */
'use client';

import { useCallback, useEffect, useEffectEvent, useMemo, useState } from 'react';
import type { HistoryEntry } from '@/domain/metrics/aggregate';
import { METRICS_VERSION, type SessionMetrics, computeSessionMetrics } from '@/domain/metrics/session-metrics';
import type { SessionRecord } from '@/domain/sessions/session';
import { boardValidity, interpretable, measureCandidates } from '@/domain/candidates/information';
import { ANALYSIS_VERSION, type RankedDeduction } from '@/domain/analysis/retrospective';
import { ENGINE_VERSION } from '@/domain/deductions/engine';
import { TECHNIQUE_BY_ID } from '@/domain/deductions/types';
import { cellLabel, conflictCells, decodeBoard, legalMasks } from '@/domain/sudoku/core';
import { DIFFICULTY_NAME } from '@/domain/sudoku/puzzle';
import Link from 'next/link';
import { type CellMark, type CellTint, SudokuBoard } from '@/components/board/SudokuBoard';
import { uncertaintyTint } from '@/components/info/scales';
import { UncertaintyLegend } from '@/components/info/UncertaintyLegend';
import { ChartCard, fmtMs } from '@/components/charts/frame';
import { SessionTimeline } from '@/components/charts/SessionTimeline';
import { IconJumpBack, IconJumpForward, IconPause, IconResume, IconStepBack, IconStepForward } from '@/components/ui/icons';
import { Button, ErrorState, IconButton, LoadingState, Panel, SegmentedControl, Switch } from '@/components/ui/primitives';
import { downloadText } from '@/lib/download';
import { useApp } from '@/state/app-store';
import { exportSessions } from '@/storage/repository';
import { EVENT_TEXT, EventInspector } from './EventInspector';
import { type NotableKind, type Replay, buildReplay, effectsOf, incorrectIn, notableEvents } from '@/domain/sessions/replay';
import { AnalysisPanel } from './AnalysisPanel';
import { AnalysisSection } from './AnalysisSection';
import { ReplaySummary } from './ReplaySummary';
import { useSessionAnalysis } from './useSessionAnalysis';
import { MAX_STEP_MS, SPEEDS, type Speed, usePlayback } from './usePlayback';

type Load =
  | { status: 'loading' }
  | { status: 'missing' }
  | { status: 'failed'; title: string; message: string }
  | { status: 'ready'; record: SessionRecord; replay: Replay; metrics: SessionMetrics };

interface Props {
  id: string;
  initialSeq: number | null;
  history: HistoryEntry[];
  stallMs: number;
  onBack: () => void;
}

export function ReplayView(props: Props) {
  const { id, stallMs } = props;
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const backend = await useApp.getState().initStorage();
        const stored = await backend.readSession(id);
        if (cancelled) return;
        if (!stored) return setLoad({ status: 'missing' });
        if ('unreadable' in stored) return setLoad({ status: 'failed', title: 'This session could not be read', message: stored.unreadable });
        const replay = buildReplay(stored.record, stored.events);
        const metrics = computeSessionMetrics(stored.record, stored.events, stallMs);
        setLoad({ status: 'ready', record: stored.record, replay, metrics });
      } catch (err) {
        if (!cancelled) setLoad({ status: 'failed', title: 'This session could not be replayed', message: err instanceof Error ? err.message : String(err) });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id, stallMs, reloadKey]);

  const back = (
    <button type="button" className="text-[13px] text-fg-2 hover:text-fg" onClick={props.onBack}>
      ← All sessions
    </button>
  );
  if (load.status === 'loading') return <LoadingState label="Reconstructing session…" />;
  if (load.status === 'missing')
    return (
      <div className="space-y-3">
        {back}
        <ErrorState title="Session not found">No session with this ID is stored on this device. It may have been deleted or recorded in another browser.</ErrorState>
      </div>
    );
  if (load.status === 'failed')
    return (
      <div className="space-y-3">
        {back}
        <ErrorState title={load.title}>{load.message}</ErrorState>
      </div>
    );
  return <ReplayReady {...props} record={load.record} replay={load.replay} metrics={load.metrics} back={back} onReload={() => setReloadKey((k) => k + 1)} />;
}

const EMPTY_NOTES: readonly number[] = new Array<number>(81).fill(0);

const NOTABLE_TEXT: Record<NotableKind, string> = {
  mistake: 'Incorrect placement',
  hint: 'Hint',
  reveal: 'Reveal',
  stall: 'Long gap',
  pause: 'Pause',
  undo: 'Undo',
  end: 'End',
};

function ReplayReady({
  record,
  replay,
  metrics,
  initialSeq,
  history,
  stallMs,
  back,
  onReload,
}: Props & { record: SessionRecord; replay: Replay; metrics: SessionMetrics; back: React.ReactNode; onReload: () => void }) {
  const frames = replay.frames;
  const last = frames.length - 1;
  const [index, setIndexRaw] = useState(() => {
    const at = initialSeq === null ? -1 : frames.findIndex((f) => f.event.seq === initialSeq);
    return at >= 0 ? at : last;
  });
  const setIndex = useCallback((i: number) => setIndexRaw(Math.max(0, Math.min(last, i))), [last]);
  const { playing, setPlaying, toggle, speed, setSpeed } = usePlayback(frames, index, setIndex);
  const [showCorrectness, setShowCorrectness] = useState(true);
  const [showUncertainty, setShowUncertainty] = useState(false);
  const notable = useMemo(() => notableEvents(replay, stallMs), [replay, stallMs]);
  const frame = frames[index];
  const before = index > 0 ? frames[index - 1].state : replay.initial;
  const analysis = useSessionAnalysis(record, replay, stallMs, index);
  const result = analysis.results.get(index);
  // A highlighted deduction shows the board before the action, with local legal candidates.
  const [focus, setFocus] = useState<{ index: number; d: RankedDeduction } | null>(null);
  const highlighted = focus && focus.index === index ? focus.d : null;
  const shown = highlighted ? before : frame.state;
  const s = shown;

  // Keep the position in the URL so it can be linked and survives reload.
  useEffect(() => {
    const url = `?session=${encodeURIComponent(record.id)}&event=${frame.event.seq}`;
    window.history.replaceState(null, '', url);
  }, [record.id, frame.event.seq]);

  const jump = (dir: 1 | -1) => {
    const target = dir > 0 ? notable.find((n) => n.index > index) : [...notable].reverse().find((n) => n.index < index);
    if (target) setIndex(target.index);
  };
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    if (t?.closest('input, select, textarea, [role="dialog"], svg[tabindex]')) return;
    // Leave Space/Enter to focused controls and arrows to radio groups.
    if (e.key === ' ' && t?.closest('button, a, [role="switch"]')) return;
    if (e.key.startsWith('Arrow') && t?.closest('[role="radiogroup"]')) return;
    const step: Record<string, () => void> = {
      ArrowLeft: () => (e.shiftKey ? jump(-1) : setIndex(index - 1)),
      ArrowRight: () => (e.shiftKey ? jump(1) : setIndex(index + 1)),
      Home: () => setIndex(0),
      End: () => setIndex(last),
      ' ': toggle,
      '[': () => jump(-1),
      ']': () => jump(1),
    };
    const fn = step[e.key];
    if (!fn || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    if (e.key !== ' ') setPlaying(false);
    fn();
  });
  useEffect(() => {
    const h = (e: KeyboardEvent) => onKey(e);
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  const evidence = useMemo(() => {
    const marks = new Map<number, CellMark>();
    const elims = new Map<number, number>();
    const places = new Map<number, number>();
    if (highlighted) {
      for (const c of highlighted.cells) marks.set(c, 'hint-src');
      for (const e of highlighted.eliminations) elims.set(e.cell, (elims.get(e.cell) ?? 0) | (1 << (e.digit - 1)));
      for (const p of highlighted.placements) {
        marks.set(p.cell, 'hint-dst');
        places.set(p.cell, p.digit);
      }
    } else {
      const fx = effectsOf(frame, before);
      fx.slice(1).forEach((c) => marks.set(c.cell, 'effect'));
      if (fx[0]) marks.set(fx[0].cell, 'event');
    }
    return { marks, elims, places };
  }, [frame, before, highlighted]);
  const solution = useMemo(() => (record.puzzle.solution ? decodeBoard(record.puzzle.solution) : null), [record.puzzle.solution]);
  const legal = useMemo(() => (highlighted || showUncertainty ? legalMasks(s.values) : null), [highlighted, showUncertainty, s.values]);
  const info = useMemo(() => {
    if (!showUncertainty || !legal) return null;
    const m = measureCandidates(s.values, legal, s.givens);
    const tint: (CellTint | null)[] = m.cells.map(uncertaintyTint);
    return { tint, totals: m.totals, validity: boardValidity(s.values, solution) };
  }, [showUncertainty, legal, s.values, s.givens, solution]);
  const eventCell = 'cell' in frame.event ? frame.event.cell : undefined;
  const label = record.puzzle.rating?.label;

  const exportTrace = async () => {
    const backend = await useApp.getState().initStorage();
    const bundle = await exportSessions(backend, [record.id]);
    downloadText(
      JSON.stringify(
        {
          ...bundle,
          summary: { metricsVersion: METRICS_VERSION, stallThresholdMs: stallMs, metrics },
          analysis: {
            engineVersion: ENGINE_VERSION,
            analysisVersion: ANALYSIS_VERSION,
            complete: analysis.done === analysis.total,
            summary: analysis.summary,
            actions: [...analysis.results.values()].sort((a, b) => a.index - b.index),
          },
        },
        null,
        2,
      ),
      `sudoku-lab-session-${record.id}.json`,
      'application/json',
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {back}
        <h2 className="font-mono text-[13px] text-fg">{record.id}</h2>
        <span className="text-[13px] text-fg-3">
          {record.createdAt.slice(0, 10)} · {label ? DIFFICULTY_NAME[label] : 'Unrated'} · {record.status === 'active' ? 'in progress' : record.status}
          {record.legacy ? ' · migrated from Sudoku Space' : ''}
        </span>
        <span className="flex-1" />
        {record.status === 'active' ? (
          <Button size="sm" variant="ghost" onClick={onReload}>
            Load latest moves
          </Button>
        ) : null}
        <Link
          href={`/information/?source=session&session=${encodeURIComponent(record.id)}&event=${frame.event.seq}`}
          className="text-[13px] text-accent underline-offset-2 hover:underline"
        >
          Open in Information
        </Link>
        <Link
          href={`/laboratory/?source=session&session=${encodeURIComponent(record.id)}&event=${frame.event.seq}`}
          className="text-[13px] text-accent underline-offset-2 hover:underline"
        >
          Open in Laboratory
        </Link>
        <Button size="sm" variant="ghost" onClick={() => void exportTrace()}>
          Export trace
        </Button>
      </div>
      {record.legacy ? <p className="text-[12px] text-fg-3">{record.legacy.note}</p> : null}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,min(560px,calc(100dvh-260px)))_minmax(0,1fr)]">
        <div className="min-w-0 space-y-3">
          {highlighted ? (
            <div className="flex flex-wrap items-center gap-2 rounded-md border border-accent/60 px-3 py-1.5 text-[12px] text-fg-2" role="status">
              <span className="flex-1">
                Board before #{frame.event.seq} with local legal candidates, showing {TECHNIQUE_BY_ID[highlighted.technique]?.name ?? highlighted.technique}.
              </span>
              <button type="button" className="text-accent underline-offset-2 hover:underline" onClick={() => setFocus(null)}>
                Back to the recorded board
              </button>
            </div>
          ) : null}
          <SudokuBoard
            values={s.values}
            givens={s.givens}
            notes={highlighted ? EMPTY_NOTES : s.notes}
            autoCandidates={highlighted ? legal : null}
            selected={highlighted ? null : (eventCell ?? null)}
            onSelect={() => {}}
            readOnly
            conflicts={conflictCells(s.values)}
            incorrect={showCorrectness && !highlighted ? incorrectIn(s) : undefined}
            cellMarks={evidence.marks}
            eliminations={evidence.elims}
            placements={evidence.places}
            tint={info?.tint}
            label={
              highlighted
                ? `Board before event ${frame.event.seq}, local legal candidates, showing a ${TECHNIQUE_BY_ID[highlighted.technique]?.name ?? highlighted.technique} deduction`
                : `Board after event ${frame.event.seq}: ${EVENT_TEXT[frame.event.kind]}${eventCell !== undefined ? ` at ${cellLabel(eventCell)}` : ''}`
            }
          />
          <div role="group" aria-label="Playback" className="rounded-lg border border-line bg-panel px-3 py-2.5">
            <div className="flex flex-wrap items-center gap-1">
              <IconButton label="Previous notable event ([)" onClick={() => jump(-1)} disabled={!notable.some((n) => n.index < index)}>
                <IconJumpBack />
              </IconButton>
              <IconButton label="Previous event (←)" onClick={() => setIndex(index - 1)} disabled={index === 0}>
                <IconStepBack />
              </IconButton>
              <IconButton label={playing ? 'Pause (Space)' : 'Play (Space)'} pressed={playing} onClick={toggle}>
                {playing ? <IconPause /> : <IconResume />}
              </IconButton>
              <IconButton label="Next event (→)" onClick={() => setIndex(index + 1)} disabled={index === last}>
                <IconStepForward />
              </IconButton>
              <IconButton label="Next notable event (])" onClick={() => jump(1)} disabled={!notable.some((n) => n.index > index)}>
                <IconJumpForward />
              </IconButton>
              <span className="flex-1" />
              <SegmentedControl
                size="sm"
                label="Playback speed"
                value={String(speed) as `${Speed}`}
                options={SPEEDS.map((v) => ({ value: String(v) as `${Speed}`, label: `${v}×` }))}
                onChange={(v) => setSpeed(Number(v) as Speed)}
              />
            </div>
            <input
              type="range"
              min={0}
              max={last}
              value={index}
              onChange={(e) => {
                setPlaying(false);
                setIndex(Number(e.target.value));
              }}
              aria-label="Event position"
              aria-valuetext={`Event ${frame.event.seq} of ${frames[last].event.seq}, ${fmtMs(frame.event.elapsedActiveMs)}`}
              className="mt-2 w-full accent-[var(--accent)]"
            />
            <div className="flex items-center justify-between font-mono text-[11px] text-fg-3 num-tabular">
              <span>
                #{frame.event.seq} / {frames[last].event.seq}
              </span>
              <span>
                {fmtMs(frame.event.elapsedActiveMs)} / {fmtMs(frames[last].event.elapsedActiveMs)}
              </span>
            </div>
            <p className="mt-1 text-[11px] text-fg-3">Playback follows active time; gaps longer than {MAX_STEP_MS / 1000} s are shortened.</p>
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            <Switch label="Mark digits that differ from the solution" checked={showCorrectness} onChange={setShowCorrectness} />
            <Switch label="Uncertainty overlay" checked={showUncertainty} onChange={setShowUncertainty} />
          </div>
          {info ? (
            <div className="space-y-1.5">
              <UncertaintyLegend />
              <p className="text-[12px] text-fg-2" data-testid="overlay-totals">
                {interpretable(info.validity)
                  ? `${info.totals.unresolved} unresolved · ${info.totals.sumK} legal candidates · U = ${info.totals.U.toFixed(2)} bits (marginal proxy, not the entropy of the solution).`
                  : `U is not reported: ${'reason' in info.validity ? info.validity.reason : ''}`}
              </p>
            </div>
          ) : null}
        </div>

        <div className="min-w-0 space-y-4">
          <Panel title="Event">
            <EventInspector frame={frame} before={before} stallMs={stallMs} openCells={replay.openCells} />
          </Panel>
          <Panel title="Logical analysis">
            <AnalysisSection
              point={analysis.points.get(index)}
              result={result}
              running={analysis.status === 'running'}
              highlighted={highlighted}
              onHighlight={(d) => setFocus(d ? { index, d } : null)}
            />
          </Panel>
          <Panel title="Session summary">
            <ReplaySummary record={record} metrics={metrics} history={history} stallMs={stallMs} />
          </Panel>
          <Panel title="Session analysis">
            <AnalysisPanel a={analysis} />
          </Panel>
          {notable.length ? (
            <Panel title={`Notable events (${notable.length})`}>
              <ul className="flex flex-wrap gap-1.5">
                {notable.slice(0, 40).map((n) => {
                  const f = frames[n.index];
                  const c = 'cell' in f.event ? cellLabel(f.event.cell) : '';
                  return (
                    <li key={`${n.kind}-${n.index}`}>
                      <button
                        type="button"
                        aria-current={n.index === index ? 'step' : undefined}
                        onClick={() => {
                          setPlaying(false);
                          setIndex(n.index);
                        }}
                        className="rounded-md border border-line px-2 py-1 text-[12px] text-fg-2 hover:text-fg aria-[current=step]:border-accent aria-[current=step]:text-fg"
                      >
                        {NOTABLE_TEXT[n.kind]} {c} <span className="font-mono text-fg-3">{fmtMs(f.event.elapsedActiveMs)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {notable.length > 40 ? <p className="mt-2 text-[11px] text-fg-3">Showing the first 40; use ] and [ to step through all {notable.length}.</p> : null}
            </Panel>
          ) : null}
        </div>
      </div>

      <ChartCard title="Timeline" meta={`${metrics.timeline.length} actions and session events`}>
        <SessionTimeline
          metrics={metrics}
          cursorT={frame.event.elapsedActiveMs}
          actionLabel="jump to it"
          onOpen={(seq) => {
            setPlaying(false);
            const at = frames.findIndex((f) => f.event.seq === seq);
            if (at >= 0) setIndex(at);
          }}
        />
      </ChartCard>
    </div>
  );
}
