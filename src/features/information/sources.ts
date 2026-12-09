/**
 * Information's view of a source: the shared puzzle source plus, for stored
 * sessions, the recorded event timeline with candidate measures per event.
 */

import type { SeriesPoint } from '@/workers/analysis-handlers';
import type { Board } from '@/domain/sudoku/core';
import type { PuzzleSource } from '../sources/load';
import { type SourceSpec, parseSource as parseShared } from '../sources/spec';

export { sourceQuery } from '../sources/spec';
export type { SourceSpec } from '../sources/spec';

export const DEFAULT_SOURCE: SourceSpec = { kind: 'fixture', name: 'classic' };

export const parseSource = (params: URLSearchParams) => parseShared(params, DEFAULT_SOURCE);

/** One selectable state on the timeline. */
export interface InfoStep {
  values: Board;
  /** Player notes at this state (session sources only). */
  notes: readonly number[] | null;
  /** Candidate basis; null = local legal candidates of `values`. */
  masks: readonly number[] | null;
  label: string;
  /** Cells this step changed or used as evidence. */
  cells: readonly number[];
  /** Event sequence number (session sources). */
  seq?: number;
}

export interface Timeline {
  mode: 'events' | 'solver';
  /** What the candidate measures at each step are computed from. */
  basis: string;
  steps: InfoStep[];
  series: SeriesPoint[];
  /** Why a logical solve stopped (solver mode). */
  status?: string;
}

export interface LoadedSource extends Omit<PuzzleSource, 'session'> {
  /** For session sources: the recorded event timeline and the step to open at. */
  events?: { timeline: Timeline; initialStep: number; sessionId: string };
}
