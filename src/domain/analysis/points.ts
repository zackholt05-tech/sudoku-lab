/**
 * Decision points of a replay: each meaningful action with the board just
 * before it, the active gap that preceded it and whether a pause began in
 * that gap. This is the only data the analysis worker receives.
 */

import { encodeBoard } from '../sudoku/core';
import type { Replay } from '../sessions/replay';
import type { DecisionPoint } from './retrospective';

export function decisionPoints(replay: Replay): DecisionPoint[] {
  const out: DecisionPoint[] = [];
  let paused = false;
  for (const f of replay.frames) {
    const e = f.event;
    if (e.kind === 'pause' || e.kind === 'visibility_pause') paused = true;
    if (f.gapMs === null) continue;
    const before = f.index > 0 ? replay.frames[f.index - 1].state : replay.initial;
    const base = { index: f.index, seq: e.seq, pre: encodeBoard(before.values), gapMs: f.gapMs, pausedDuring: paused };
    paused = false;
    switch (e.kind) {
      case 'place':
        out.push({ ...base, kind: 'place', cell: e.cell, digit: e.value });
        break;
      case 'note_toggle':
        out.push({ ...base, kind: e.noteMaskAfter > e.noteMaskBefore ? 'note-add' : 'note-remove', cell: e.cell, digit: e.digit });
        break;
      case 'erase':
        out.push({ ...base, kind: 'erase', cell: e.cell });
        break;
      case 'hint_applied':
        out.push({ ...base, kind: 'hint', cell: e.cell, digit: e.value });
        break;
      case 'reveal_applied':
        out.push({ ...base, kind: 'reveal', cell: e.cell, digit: e.value });
        break;
      case 'undo':
      case 'redo':
        out.push({ ...base, kind: e.kind });
        break;
    }
  }
  return out;
}
