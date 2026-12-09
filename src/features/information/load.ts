/**
 * Loads a source for the Information module: the shared puzzle source plus,
 * for sessions, the candidate measures of every recorded event (computed in
 * the analysis worker). Storage is only read.
 */

import { encodeBoard, decodeBoard } from '@/domain/sudoku/core';
import { analysis } from '@/workers/analysis-client';
import { loadSource as loadShared } from '../sources/load';
import type { InfoStep, LoadedSource, SourceSpec, Timeline } from './sources';

export { SourceError } from '../sources/load';

export async function loadSource(spec: SourceSpec, signal: AbortSignal): Promise<LoadedSource> {
  const { session, ...base } = await loadShared(spec, signal);
  if (!session) return base;
  const steps: InfoStep[] = session.steps.map((s) => ({ ...s, masks: null }));
  const series = await analysis().request('eventSeries', { states: steps.map((s) => encodeBoard(s.values)), solution: session.solution }, { signal });
  const timeline: Timeline = { mode: 'events', basis: 'Local legal candidates at each recorded event', steps, series };
  return { ...base, events: { timeline, initialStep: session.initialStep, sessionId: session.sessionId } };
}

/** The canonical logical solve from a board, as a timeline on the solver's candidate state. */
export async function solverTimeline(values: readonly number[], solution: readonly number[] | null, signal: AbortSignal): Promise<Timeline> {
  const r = await analysis().request('solverSeries', { values: encodeBoard(values), solution: solution ? encodeBoard(solution) : null }, { signal });
  const steps: InfoStep[] = [
    { values: values.slice(), notes: null, masks: null, label: 'Start', cells: [] },
    ...r.steps.map((s, i) => ({
      values: decodeBoard(s.values),
      notes: null,
      masks: s.masks,
      label: `Step ${i + 1} · ${s.explanation}`,
      cells: [...new Set([...s.cells, ...s.placements.map((p) => p.cell), ...s.eliminations.map((e) => e.cell)])],
    })),
  ];
  return {
    mode: 'solver',
    basis: 'Candidate state of the logical solve: legal candidates minus every elimination so far',
    steps,
    series: [r.start, ...r.steps],
    status: r.status,
  };
}
