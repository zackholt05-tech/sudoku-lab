/**
 * Text views of a trace: the events around the current step, and the list
 * of logical deductions (logic and hybrid runs). Only the visible window of
 * events is decoded.
 */
'use client';

import type { AlgorithmDef } from '@/domain/solvers/run';
import { type Trace, type TraceIndex, eventAt } from '@/domain/solvers/trace';
import { cx } from '@/components/ui/primitives';
import { countBefore, describeEvent, eventTone, type EventTone } from './describe';

const TONE_CLASS: Record<EventTone, string> = {
  decision: 'text-accent',
  place: 'text-ok',
  undo: 'text-warn',
  prune: 'text-fg-2',
  fail: 'text-err',
  note: 'text-fg-3',
  done: 'text-ok',
};

export function EventWindow({ trace, position, family, onSeek }: { trace: Trace; position: number; family: AlgorithmDef['family']; onSeek: (p: number) => void }) {
  const from = Math.max(0, position - 6);
  const to = Math.min(trace.recorded, position + 3);
  const rows = [];
  for (let i = from; i < to; i++) {
    const e = eventAt(trace, i);
    const done = i < position;
    rows.push(
      <li key={i}>
        <button
          type="button"
          onClick={() => onSeek(i + 1)}
          className={cx('flex w-full gap-2 rounded px-1.5 py-0.5 text-left text-[12px] hover:bg-elevated', !done && 'opacity-45', i === position - 1 && 'bg-elevated')}
        >
          <span className="w-14 shrink-0 text-right font-mono text-fg-3 num-tabular">{i + 1}</span>
          <span className={cx('shrink-0 font-mono', TONE_CLASS[eventTone(e.kind)])}>{'·'.repeat(Math.min(e.depth, 1))}</span>
          <span className="min-w-0 truncate text-fg-2">{describeEvent(trace, e, family)}</span>
        </button>
      </li>,
    );
  }
  return (
    <div>
      <ol aria-label="Events around the current step" className="space-y-px">
        {rows}
      </ol>
      {position >= trace.recorded && trace.truncated ? (
        <p className="mt-1 px-1.5 text-[12px] text-warn">
          The trace ends here: {trace.recorded.toLocaleString('en-US')} of {trace.total.toLocaleString('en-US')} events were recorded. The run’s outcome is shown above, not this board.
        </p>
      ) : null}
    </div>
  );
}

export function DeductionList({ trace, index, position, onSeek }: { trace: Trace; index: TraceIndex; position: number; onSeek: (p: number) => void }) {
  const list = index.deductions;
  if (!list.length) return <p className="text-[13px] text-fg-3">No deductions in the recorded trace.</p>;
  const current = countBefore(list, position) - 1;
  return (
    <ol aria-label="Logical deductions" className="max-h-72 space-y-px overflow-auto">
      {Array.from(list, (ev, k) => {
        const e = eventAt(trace, ev);
        return (
          <li key={ev}>
            <button
              type="button"
              onClick={() => onSeek(ev + 1)}
              className={cx('flex w-full gap-2 rounded px-1.5 py-0.5 text-left text-[12px] hover:bg-elevated', k === current && 'bg-elevated', ev >= position && 'opacity-45')}
            >
              <span className="w-8 shrink-0 text-right font-mono text-fg-3 num-tabular">{k + 1}</span>
              <span className="min-w-0 text-fg-2">{describeEvent(trace, e, 'logic')}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
