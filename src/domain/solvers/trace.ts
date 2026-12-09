/**
 * Compact solver traces (`trace-1`).
 *
 * Every event is six 32-bit integers: kind, depth, cell, value, aux1, aux2.
 * Events are appended to fixed-size chunks and finished into one Int32Array,
 * so a long trace is a few megabytes that can be posted between threads
 * without building an object per event.
 *
 * Only four kinds change the board: `assign`, `unassign`, `remove_candidate`
 * and `restore_candidate`. Every other kind annotates the search. Solvers emit
 * a board event right after making the change it describes and an annotation
 * before the change it announces, and every change is emitted, so replaying
 * the events from the initial state reproduces the solver's own state after
 * every event. Checkpoints copy the solver's live state
 * (not a replay) every `checkpointEvery` events; tests check that replay and
 * checkpoints agree, and scrubbing or stepping backwards replays forward from
 * the nearest checkpoint.
 *
 * When more than `maxEvents` events occur, the rest are counted but not kept:
 * `truncated` is set and `total` says how many there were. Steps after the
 * last recorded event cannot be replayed.
 */

import { CELLS, FULL_MASK, type Board, legalMask } from '../sudoku/core';

export const TRACE_VERSION = 'trace-1';
/** Integers per event. */
export const REC = 6;

export const EV = {
  selectVariable: 0,
  tryValue: 1,
  assign: 2,
  unassign: 3,
  removeCandidate: 4,
  restoreCandidate: 5,
  propagate: 6,
  contradiction: 7,
  backtrack: 8,
  logicalDeduction: 9,
  exactCoverSelect: 10,
  exactCoverDeselect: 11,
  satDecision: 12,
  satPropagate: 13,
  solution: 14,
  stop: 15,
} as const;
export type EventKind = (typeof EV)[keyof typeof EV];

export const EVENT_NAMES: Record<EventKind, string> = {
  0: 'select_variable',
  1: 'try_value',
  2: 'assign',
  3: 'unassign',
  4: 'remove_candidate',
  5: 'restore_candidate',
  6: 'propagate',
  7: 'contradiction',
  8: 'backtrack',
  9: 'logical_deduction',
  10: 'exact_cover_select',
  11: 'exact_cover_deselect',
  12: 'sat_decision',
  13: 'sat_propagate',
  14: 'solution',
  15: 'stop',
};

/** Why a candidate was removed (aux1 of remove_candidate). */
export const REMOVAL = { forwardCheck: 0, arcConsistency: 1, logic: 2, sat: 3 } as const;

/** Board representation of the domains in a trace. */
export type DomainMode = 'maintained' | 'derived';

export interface TraceCheckpoint {
  /** Number of events applied: the state after events [0, event). */
  event: number;
  values: Uint8Array;
  domains: Uint16Array;
}

export interface Trace {
  version: typeof TRACE_VERSION;
  /**
   * `maintained`: the solver keeps candidate domains and every change is an
   * event. `derived`: the solver keeps no domains; displays derive local legal
   * candidates from the values.
   */
  domainMode: DomainMode;
  initialValues: Uint8Array;
  initialDomains: Uint16Array;
  events: Int32Array;
  recorded: number;
  total: number;
  truncated: boolean;
  checkpoints: TraceCheckpoint[];
  /** Strings referenced by index from events (technique ids, etc.). */
  dictionary: string[];
}

const CHUNK = 4096;

export class TraceRecorder {
  private chunks: Int32Array[] = [];
  private cur = new Int32Array(CHUNK * REC);
  private pos = 0;
  recorded = 0;
  total = 0;
  truncated = false;
  readonly checkpoints: TraceCheckpoint[] = [];
  private readonly dict: string[] = [];
  private readonly dictIndex = new Map<string, number>();

  constructor(
    private readonly maxEvents: number,
    /** Reads the solver's live state for checkpoints (replaceable when a run hands over to another, as in hybrid). */
    public snapshot: () => { values: Uint8Array; domains: Uint16Array },
    private readonly checkpointEvery = 512,
  ) {}

  emit(kind: EventKind, depth: number, cell: number, value: number, aux1 = 0, aux2 = 0): void {
    this.total++;
    if (this.recorded >= this.maxEvents) {
      this.truncated = true;
      return;
    }
    if (this.pos === this.cur.length) {
      this.chunks.push(this.cur);
      this.cur = new Int32Array(CHUNK * REC);
      this.pos = 0;
    }
    const a = this.cur;
    const p = this.pos;
    a[p] = kind;
    a[p + 1] = depth;
    a[p + 2] = cell;
    a[p + 3] = value;
    a[p + 4] = aux1;
    a[p + 5] = aux2;
    this.pos = p + REC;
    this.recorded++;
    if (this.recorded % this.checkpointEvery === 0) {
      const s = this.snapshot();
      this.checkpoints.push({ event: this.recorded, values: s.values.slice(), domains: s.domains.slice() });
    }
  }

  /** Index of a string in the trace dictionary. */
  word(s: string): number {
    let i = this.dictIndex.get(s);
    if (i === undefined) {
      i = this.dict.length;
      this.dict.push(s);
      this.dictIndex.set(s, i);
    }
    return i;
  }

  finish(domainMode: DomainMode, initialValues: Uint8Array, initialDomains: Uint16Array): Trace {
    const events = new Int32Array(this.recorded * REC);
    let o = 0;
    for (const c of this.chunks) {
      events.set(c, o);
      o += c.length;
    }
    events.set(this.cur.subarray(0, this.pos), o);
    return {
      version: TRACE_VERSION,
      domainMode,
      initialValues,
      initialDomains,
      events,
      recorded: this.recorded,
      total: this.total,
      truncated: this.truncated,
      checkpoints: this.checkpoints,
      dictionary: this.dict.slice(),
    };
  }
}

export interface DecodedEvent {
  index: number;
  kind: EventKind;
  name: string;
  depth: number;
  cell: number;
  value: number;
  aux1: number;
  aux2: number;
}

export function eventAt(trace: Trace, i: number): DecodedEvent {
  const e = trace.events;
  const p = i * REC;
  const kind = e[p] as EventKind;
  return { index: i, kind, name: EVENT_NAMES[kind], depth: e[p + 1], cell: e[p + 2], value: e[p + 3], aux1: e[p + 4], aux2: e[p + 5] };
}

/** Apply one event to a board state in place (no-op for annotation kinds). */
function applyEvent(e: Int32Array, i: number, values: Uint8Array, domains: Uint16Array): void {
  const p = i * REC;
  const cell = e[p + 2];
  switch (e[p]) {
    case EV.assign:
      values[cell] = e[p + 3];
      break;
    case EV.unassign:
      values[cell] = 0;
      break;
    case EV.removeCandidate:
      domains[cell] &= ~e[p + 3] & FULL_MASK;
      break;
    case EV.restoreCandidate:
      domains[cell] |= e[p + 3] & FULL_MASK;
      break;
  }
}

/**
 * Board state after a number of events. Seeks from the nearest checkpoint at
 * or before the target, so moving backwards costs at most one checkpoint
 * interval of replay.
 */
export class TraceCursor {
  readonly values = new Uint8Array(CELLS);
  readonly domains = new Uint16Array(CELLS);
  /** Events applied so far: the state after events [0, position). */
  position = 0;

  constructor(private readonly trace: Trace) {
    this.reset();
  }

  reset(): void {
    this.values.set(this.trace.initialValues);
    this.domains.set(this.trace.initialDomains);
    this.position = 0;
  }

  seek(target: number): void {
    const n = Math.max(0, Math.min(this.trace.recorded, target));
    if (n < this.position || n - this.position > 512) {
      const cps = this.trace.checkpoints;
      let lo = 0;
      let hi = cps.length - 1;
      let best = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (cps[mid].event <= n) {
          best = mid;
          lo = mid + 1;
        } else hi = mid - 1;
      }
      if (best >= 0 && (n < this.position || cps[best].event > this.position)) {
        this.values.set(cps[best].values);
        this.domains.set(cps[best].domains);
        this.position = cps[best].event;
      } else if (n < this.position) this.reset();
    }
    const e = this.trace.events;
    while (this.position < n) applyEvent(e, this.position++, this.values, this.domains);
  }

  /** Candidates shown for display: the maintained domain, or local legal candidates when derived. */
  displayDomains(): number[] {
    const out = new Array<number>(CELLS);
    if (this.trace.domainMode === 'maintained') for (let i = 0; i < CELLS; i++) out[i] = this.values[i] ? 0 : this.domains[i];
    else {
      const b = Array.from(this.values) as Board;
      for (let i = 0; i < CELLS; i++) out[i] = this.values[i] ? 0 : legalMask(b, i);
    }
    return out;
  }
}

/** Event indexes by category, for "jump to next …" navigation. */
export interface TraceIndex {
  contradictions: Int32Array;
  backtracks: Int32Array;
  deductions: Int32Array;
  decisions: Int32Array;
  solutions: Int32Array;
  maxDepth: number;
}

export function indexTrace(trace: Trace): TraceIndex {
  const buckets: Record<'contradictions' | 'backtracks' | 'deductions' | 'decisions' | 'solutions', number[]> = {
    contradictions: [],
    backtracks: [],
    deductions: [],
    decisions: [],
    solutions: [],
  };
  const e = trace.events;
  let maxDepth = 0;
  for (let i = 0; i < trace.recorded; i++) {
    const p = i * REC;
    if (e[p + 1] > maxDepth) maxDepth = e[p + 1];
    switch (e[p]) {
      case EV.contradiction:
        buckets.contradictions.push(i);
        break;
      case EV.backtrack:
        buckets.backtracks.push(i);
        break;
      case EV.logicalDeduction:
        buckets.deductions.push(i);
        break;
      case EV.tryValue:
      case EV.exactCoverSelect:
      case EV.satDecision:
        buckets.decisions.push(i);
        break;
      case EV.solution:
        buckets.solutions.push(i);
        break;
    }
  }
  return {
    contradictions: Int32Array.from(buckets.contradictions),
    backtracks: Int32Array.from(buckets.backtracks),
    deductions: Int32Array.from(buckets.deductions),
    decisions: Int32Array.from(buckets.decisions),
    solutions: Int32Array.from(buckets.solutions),
    maxDepth,
  };
}

/** First index in a sorted list strictly greater than `after` (or -1). */
export function nextIn(list: Int32Array, after: number): number {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid] <= after) lo = mid + 1;
    else hi = mid;
  }
  return lo < list.length ? list[lo] : -1;
}

/** Last index in a sorted list strictly less than `before` (or -1). */
export function prevIn(list: Int32Array, before: number): number {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid] < before) lo = mid + 1;
    else hi = mid;
  }
  return lo > 0 ? list[lo - 1] : -1;
}

/** FNV-1a over the recorded events: equal for identical traces. */
export function traceHash(trace: Trace): string {
  let h = 0x811c9dc5;
  const e = trace.events;
  for (let i = 0; i < e.length; i++) {
    h ^= e[i] & 0xff;
    h = Math.imul(h, 0x01000193);
    h ^= (e[i] >>> 8) & 0xffffff;
    h = Math.imul(h, 0x01000193);
  }
  return `${(h >>> 0).toString(16).padStart(8, '0')}:${trace.recorded}:${trace.total}`;
}
