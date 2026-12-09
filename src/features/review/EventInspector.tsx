/**
 * What one event recorded (observed) kept apart from what can be checked
 * afterwards against the verified solution (retrospective). Nothing here
 * describes how the player reasoned.
 */
'use client';

import type { GameState } from '@/domain/sessions/reducer';
import { TECHNIQUE_BY_ID } from '@/domain/deductions/types';
import { cellLabel, maskDigits } from '@/domain/sudoku/core';
import { fmtMs } from '@/components/charts/frame';
import { type ReplayFrame, derive, effectsOf } from '@/domain/sessions/replay';
import { EVENT_TEXT } from '@/domain/sessions/event-text';

export { EVENT_TEXT };

const digits = (mask: number) => (mask ? maskDigits(mask).join(' ') : 'none');

export function EventInspector({ frame, before, stallMs, openCells }: { frame: ReplayFrame; before: GameState; stallMs: number; openCells: number }) {
  const e = frame.event;
  const fx = effectsOf(frame, before);
  const primary = fx[0];
  const automatic = e.kind === 'place' || e.kind === 'hint_applied' || e.kind === 'reveal_applied' ? fx.slice(1) : [];
  const d = derive(frame, stallMs);
  const cell = 'cell' in e ? e.cell : primary?.cell;

  return (
    <div className="space-y-4 text-[13px]">
      <section aria-labelledby="observed-h">
        <h3 id="observed-h" className="label-instrument mb-2">
          Observed
        </h3>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
          <Row k="Event" v={`#${e.seq} · ${EVENT_TEXT[e.kind]}`} />
          <Row k="Active time" v={fmtMs(e.elapsedActiveMs)} mono />
          {e.wallTimeIso ? <Row k="Local time" v={new Date(e.wallTimeIso).toLocaleString()} /> : null}
          {cell !== undefined ? <Row k="Cell" v={cellLabel(cell)} mono /> : null}
          {e.kind === 'place' || e.kind === 'hint_applied' || e.kind === 'reveal_applied' ? (
            <Row k="Digit" v={`${e.value}${e.previousValue ? ` (replaced ${e.previousValue})` : ''}`} mono />
          ) : null}
          {e.kind === 'erase' ? <Row k="Removed" v={String(e.previousValue)} mono /> : null}
          {e.kind === 'note_toggle' ? <Row k="Note" v={`${e.digit} ${e.noteMaskAfter > e.noteMaskBefore ? 'added' : 'removed'}`} mono /> : null}
          {primary && (primary.notesBefore || primary.notesAfter) ? <Row k="Cell notes" v={`${digits(primary.notesBefore)} → ${digits(primary.notesAfter)}`} mono /> : null}
          {e.kind === 'undo' || e.kind === 'redo' ? (
            <Row k={e.kind === 'undo' ? 'Reverted' : 'Re-applied'} v={`#${e.targetSeq}: ${fx.map((c) => `${cellLabel(c.cell)} ${c.valueBefore || '·'}→${c.valueAfter || '·'}`).slice(0, 3).join(', ')}${fx.length > 3 ? ` +${fx.length - 3}` : ''}`} mono />
          ) : null}
          {e.kind === 'hint_requested' ? (
            <Row k="Outcome" v={`${e.outcome === 'chain' ? 'Explanation shown' : e.outcome === 'stalled' ? 'No supported deduction' : 'Board inconsistent'}${e.deduction ? ` · ${TECHNIQUE_BY_ID[e.deduction.technique]?.name ?? e.deduction.technique}` : ''}`} />
          ) : null}
          {e.kind === 'hint_applied' ? <Row k="Technique" v={TECHNIQUE_BY_ID[e.deduction.technique]?.name ?? e.deduction.technique} /> : null}
          {e.kind === 'setting_changed' ? <Row k="Setting" v={`${e.key}: ${String(e.from)} → ${String(e.to)}`} mono /> : null}
          {e.kind === 'session_abandoned' ? <Row k="Reason" v={e.reason} /> : null}
          {automatic.length ? (
            <Row
              k="Automatic effects"
              v={`Note ${maskDigits(automatic[0].notesBefore & ~automatic[0].notesAfter).join(' ')} removed from ${automatic.map((c) => cellLabel(c.cell)).join(', ')}`}
              mono
            />
          ) : null}
          {frame.gapMs !== null ? <Row k="Gap before" v={fmtMs(frame.gapMs)} mono /> : null}
        </dl>
      </section>
      <section aria-labelledby="derived-h" className="border-t border-line pt-3">
        <h3 id="derived-h" className="label-instrument mb-2">
          Retrospective checks
        </h3>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
          {d.correctness ? (
            <Row
              k="Against solution"
              v={d.correctness === 'correct' ? '✓ Matches the verified solution' : d.correctness === 'incorrect' ? '✕ Differs from the verified solution' : 'No verified solution'}
            />
          ) : null}
          {d.correctness ? <Row k="Conflicts" v={d.conflicts.length ? `Same digit in ${d.conflicts.map(cellLabel).join(', ')}` : 'None in its row, column or box'} /> : null}
          {frame.gapMs !== null ? <Row k={`Beyond ${stallMs / 1000} s`} v={d.stallExcessMs ? `${fmtMs(d.stallExcessMs)} (stall heuristic)` : 'No stall'} /> : null}
          <Row k="Progress" v={`${d.solved} of ${openCells} open cells hold their solution digit`} />
        </dl>
        <p className="mt-2 text-[11px] leading-relaxed text-fg-3">
          These checks compare the board with the verified solution after the fact. They do not show how the move was found.
        </p>
      </section>
    </div>
  );
}

function Row({ k, v, mono }: { k: string; v: string; mono?: boolean }) {
  return (
    <>
      <dt className="text-fg-3">{k}</dt>
      <dd className={mono ? 'font-mono text-fg num-tabular' : 'text-fg'}>{v}</dd>
    </>
  );
}
