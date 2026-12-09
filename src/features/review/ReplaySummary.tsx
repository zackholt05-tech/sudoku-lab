/**
 * Session summary next to the replay: segments by progression, stalls,
 * latency, correctness, notes and assistance, plus the personal comparison
 * with earlier eligible completions in the same cohort when there are any.
 */
'use client';

import { type HistoryEntry, SMALL_N, personalPercentile, solveMs } from '@/domain/metrics/aggregate';
import { comparisonEligibility, INELIGIBLE_TEXT } from '@/domain/metrics/eligibility';
import type { SessionMetrics } from '@/domain/metrics/session-metrics';
import type { SessionRecord } from '@/domain/sessions/session';
import { DIFFICULTY_NAME } from '@/domain/sudoku/puzzle';
import { fmtMs, fmtPct } from '@/components/charts/frame';

export function ReplaySummary({ record, metrics, history, stallMs }: { record: SessionRecord; metrics: SessionMetrics; history: HistoryEntry[]; stallMs: number }) {
  const m = metrics;
  const el = comparisonEligibility(record);
  let comparison: string;
  if (!el.eligible) comparison = `Not compared: ${INELIGIBLE_TEXT[el.reason]}`;
  else {
    const prior = history.filter((h) => {
      const e = comparisonEligibility(h.record);
      return e.eligible && e.cohort === el.cohort && h.record.id !== record.id && h.record.updatedAt < record.updatedAt;
    });
    const p = personalPercentile(record.elapsedActiveMs, prior.map(solveMs));
    comparison = p
      ? `Faster than ${Math.round(p.percentile)}% of your ${p.n} earlier ${DIFFICULTY_NAME[el.label]} (${el.cohort.split('/')[0]}) completions (ties count half)${p.n < SMALL_N ? ' · exploratory' : ''}`
      : `No earlier ${DIFFICULTY_NAME[el.label]} completions to compare with yet.`;
  }
  const seg = m.segments;
  const total = Math.max(1, seg.openingMs + seg.middleMs + seg.endMs);
  return (
    <div className="space-y-3 text-[13px]">
      <div>
        <div className="label-instrument mb-1.5">Time by progression</div>
        <div className="flex h-2 overflow-hidden rounded-sm" aria-hidden>
          <span style={{ width: `${(100 * seg.openingMs) / total}%`, background: 'var(--viz-seq-2)' }} />
          <span className="border-l-2 border-panel" style={{ width: `${(100 * seg.middleMs) / total}%`, background: 'var(--viz-seq-4)' }} />
          <span className="border-l-2 border-panel" style={{ width: `${(100 * seg.endMs) / total}%`, background: 'var(--viz-seq-6)' }} />
        </div>
        <dl className="mt-1.5 grid grid-cols-3 gap-2 font-mono text-[12px] num-tabular">
          <Fact k="Opening" v={fmtMs(seg.openingMs)} />
          <Fact k="Middle" v={fmtMs(seg.middleMs)} />
          <Fact k="End" v={fmtMs(seg.endMs)} />
        </dl>
        <p className="mt-1 text-[11px] text-fg-3">
          Bands by the share of open cells holding their solution digit (&lt;⅓, &lt;⅔, rest).{seg.nonMonotoneSteps ? ` Progress went backwards ${seg.nonMonotoneSteps} times.` : ''}
        </p>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 border-t border-line pt-3 text-[12px]">
        <Fact k="Active time" v={fmtMs(m.activeMs)} />
        <Fact k="Interaction proxy" v={fmtMs(m.stalls.interactionMs)} />
        <Fact k={`Stalls > ${stallMs / 1000}s`} v={`${m.stalls.count} · ${fmtMs(m.stalls.excessMs)}`} />
        <Fact k="Longest gap" v={fmtMs(m.stalls.longestGapMs)} />
        <Fact k="Placement latency" v={m.latency.placement ? `${fmtMs(m.latency.placement.median)} median · p90 ${fmtMs(m.latency.placement.p90)}` : '—'} />
        <Fact k="Accuracy" v={m.accuracy === null ? '—' : `${fmtPct(m.accuracy)} of ${m.counts.placements}`} />
        <Fact k="Mistakes" v={`${m.mistakes} (${m.conflictPlacements} conflicting)`} />
        <Fact k="Notes" v={`${m.counts.noteAdds} added · ${m.counts.noteRemovals} removed`} />
        <Fact k="Erase · undo · redo" v={`${m.counts.erasures} · ${m.counts.undos} · ${m.counts.redos}`} />
        <Fact k="Assistance" v={`${record.assistance.hintRequests} requests · ${record.assistance.hintsApplied} hints · ${record.assistance.reveals} reveals`} />
      </dl>
      <p className="border-t border-line pt-3 text-[12px] text-fg-2">{comparison}</p>
    </div>
  );
}

function Fact({ k, v }: { k: string; v: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-fg-3">{k}</dt>
      <dd className="font-mono text-fg num-tabular">{v}</dd>
    </div>
  );
}
