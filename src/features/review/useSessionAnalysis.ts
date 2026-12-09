/**
 * Runs Review's retrospective analysis for a replay in the analysis worker:
 * every decision point streams in as it completes (flushed once per frame),
 * the selected event is answered first, and a stopped or failed run resumes
 * with only the points still missing.
 */
'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { decisionPoints } from '@/domain/analysis/points';
import { type ActionAnalysis, type AnalysisSummary, type DecisionPoint, summarize } from '@/domain/analysis/retrospective';
import type { Replay } from '@/domain/sessions/replay';
import type { SessionRecord } from '@/domain/sessions/session';
import { isCancelled } from '@/workers/client';
import { analysis } from '@/workers/analysis-client';

export type RunStatus = 'running' | 'done' | 'stopped' | 'error';

export interface SessionAnalysis {
  points: ReadonlyMap<number, DecisionPoint>;
  results: ReadonlyMap<number, ActionAnalysis>;
  summary: AnalysisSummary;
  status: RunStatus;
  error: string | null;
  done: number;
  total: number;
  stop: () => void;
  resume: () => void;
}

interface RunState {
  list: DecisionPoint[];
  results: ReadonlyMap<number, ActionAnalysis>;
  status: RunStatus;
  error: string | null;
}

export function useSessionAnalysis(record: SessionRecord, replay: Replay, stallMs: number, focusIndex: number): SessionAnalysis {
  const list = useMemo(() => decisionPoints(replay), [replay]);
  const points = useMemo(() => new Map(list.map((p) => [p.index, p])), [list]);
  const solution = record.puzzle.solution ?? null;
  // Authoritative results for callbacks; the render reads the state snapshot.
  const known = useRef(new Map<number, ActionAnalysis>());
  const [run, setRun] = useState<RunState>({ list, results: new Map(), status: 'running', error: null });
  const ctrl = useRef<AbortController | null>(null);
  const frame = useRef<number | null>(null);

  const publish = useCallback(
    (patch: Partial<RunState> = {}) => setRun({ list, results: new Map(known.current), status: 'running', error: null, ...patch }),
    [list],
  );
  const flush = useCallback(() => {
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      setRun((r) => ({ ...r, results: new Map(known.current) }));
    });
  }, []);

  const start = useCallback(() => {
    ctrl.current?.abort();
    const pending = list.filter((p) => !known.current.has(p.index));
    if (!pending.length) return publish({ status: 'done' });
    const c = new AbortController();
    ctrl.current = c;
    publish({ status: 'running' });
    analysis()
      .request('reviewSession', { solution, points: pending, stallMs }, {
        signal: c.signal,
        onTrace: (t) => {
          const a = t as ActionAnalysis;
          known.current.set(a.index, a);
          flush();
        },
      })
      .then(() => {
        if (ctrl.current === c) publish({ status: 'done' });
      })
      .catch((err: unknown) => {
        if (ctrl.current !== c) return;
        if (isCancelled(err)) publish({ status: 'stopped' });
        else publish({ status: 'error', error: err instanceof Error ? err.message : String(err) });
      });
  }, [list, solution, stallMs, flush, publish]);

  // New replay (or threshold): start over with an empty result set.
  useEffect(() => {
    known.current = new Map();
    const t = setTimeout(start, 0);
    return () => {
      clearTimeout(t);
      ctrl.current?.abort();
      ctrl.current = null;
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
    };
  }, [start]);

  // Answer the selected event first (debounced so stepping quickly sends one request).
  useEffect(() => {
    const p = points.get(focusIndex);
    if (!p) return;
    let live = true;
    const timer = setTimeout(() => {
      if (known.current.has(p.index)) return;
      analysis()
        .request('reviewPoint', { solution, point: p, stallMs })
        .then((a) => {
          if (!live || known.current.has(a.index)) return;
          known.current.set(a.index, a);
          flush();
        })
        .catch(() => {
          // The session run still reaches this point; nothing to report here.
        });
    }, 120);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [focusIndex, points, solution, stallMs, flush]);

  const current = run.list === list ? run : { list, results: new Map<number, ActionAnalysis>(), status: 'running' as const, error: null };
  const summary = useMemo(() => summarize([...current.results.values()].sort((a, b) => a.index - b.index)), [current.results]);
  return {
    points,
    results: current.results,
    summary,
    status: current.status,
    error: current.error,
    done: current.results.size,
    total: list.length,
    stop: () => ctrl.current?.abort(),
    resume: start,
  };
}
