/**
 * One session in detail: the event timeline with stalls, and candidate
 * activity (computed legal candidates vs the player's notes) with the
 * manual/automatic note counts kept apart.
 */
'use client';

import { useState } from 'react';
import type { HistoryEntry } from '@/domain/metrics/aggregate';
import type { SessionMetrics } from '@/domain/metrics/session-metrics';
import { DIFFICULTY_NAME } from '@/domain/sudoku/puzzle';
import { CandidateSeries } from '@/components/charts/CandidateSeries';
import { ChartCard, DataTable, fmtDate, fmtMs, fmtPct } from '@/components/charts/frame';
import { KIND_TEXT, SessionTimeline } from '@/components/charts/SessionTimeline';
import { selectClass } from './FilterBar';

type WithMetrics = HistoryEntry & { metrics: SessionMetrics };

const STATUS: Record<string, string> = { completed: 'Completed', abandoned: 'Abandoned', active: 'In progress' };

export function SessionSection({ entries, stallMs, onOpen }: { entries: HistoryEntry[]; stallMs: number; onOpen: (id: string, seq?: number) => void }) {
  const list = entries.filter((e): e is WithMetrics => e.metrics !== null);
  const [picked, setPicked] = useState<string | null>(null);
  if (!list.length) return null;
  const cur = list.find((e) => e.record.id === picked) ?? list[0];
  const { record: r, metrics: m } = cur;
  const label = r.puzzle.rating?.label;
  const describeOpt = (e: WithMetrics) =>
    `${fmtDate(e.record.updatedAt)} · ${e.record.puzzle.rating?.label ? DIFFICULTY_NAME[e.record.puzzle.rating.label] : 'Unrated'} · ${STATUS[e.record.status]} · ${fmtMs(e.record.elapsedActiveMs)}`;

  return (
    <section aria-labelledby="session-h" className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="session-h" className="label-instrument">
          Session detail
        </h2>
        <select aria-label="Session" className={`${selectClass} max-w-full min-w-0`} value={r.id} onChange={(e) => setPicked(e.target.value)}>
          {list.map((e) => (
            <option key={e.record.id} value={e.record.id}>
              {describeOpt(e)}
            </option>
          ))}
        </select>
        <button type="button" className="text-[12px] text-accent underline-offset-2 hover:underline" onClick={() => onOpen(r.id)}>
          Open in Review
        </button>
      </div>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-2 rounded-lg border border-line bg-panel px-4 py-3 text-[12px] sm:grid-cols-4 lg:grid-cols-8">
        <Fact k="Puzzle" v={<span className="font-mono">{r.puzzle.id.slice(0, 12)}</span>} />
        <Fact k="Difficulty" v={label ? `${DIFFICULTY_NAME[label]} (${r.puzzle.rating?.version})` : 'Unrated'} />
        <Fact k="Active time" v={fmtMs(m.activeMs)} />
        <Fact k="Placements" v={m.counts.placements} />
        <Fact k="Mistakes" v={`${m.mistakes} (${m.conflictPlacements} conflicting)`} />
        <Fact k="Accuracy" v={fmtPct(m.accuracy)} />
        <Fact k={`Stalls > ${stallMs / 1000}s`} v={`${m.stalls.count} · ${fmtMs(m.stalls.excessMs)}`} />
        <Fact k="Median latency" v={m.latency.placement ? fmtMs(m.latency.placement.median) : '—'} />
      </dl>
      <ChartCard
        title="Timeline"
        meta={`${m.timeline.length} events`}
        footnote={`Active time only (pauses are not on this axis). Hatching marks stall excess: the part of a gap between meaningful actions beyond ${stallMs / 1000} s. This is a heuristic threshold, not a measure of thinking.`}
        table={
          <DataTable
            caption="Session events"
            rowKey={(e) => String(e.seq)}
            onRow={(e) => onOpen(r.id, e.seq)}
            rows={m.timeline}
            columns={[
              { key: 'seq', header: '#', numeric: true, cell: (e) => e.seq },
              { key: 't', header: 'Active time', numeric: true, cell: (e) => fmtMs(e.t) },
              { key: 'k', header: 'Event', cell: (e) => KIND_TEXT[e.kind] },
              { key: 'c', header: 'Cell', cell: (e) => (e.cell === undefined ? '' : `R${Math.floor(e.cell / 9) + 1}C${(e.cell % 9) + 1}`) },
              { key: 'v', header: 'Digit', numeric: true, cell: (e) => e.value ?? '' },
            ]}
          />
        }
      >
        <SessionTimeline metrics={m} onOpen={(seq) => onOpen(r.id, seq)} />
      </ChartCard>
      <ChartCard
        title="Candidate activity"
        footnote="Legal candidates are computed from the rules at each state (not from your notes). Notes are what you marked. Automatic cleanup and manual removals are counted separately; a removal consistent with the solution is a retrospective indicator, not proof of a method."
        table={
          <DataTable
            caption="Candidate counts over time"
            rowKey={(p) => String(p.t)}
            rows={m.candidateSeries}
            columns={[
              { key: 't', header: 'Active time', numeric: true, cell: (p) => fmtMs(p.t) },
              { key: 'l', header: 'Legal candidates', numeric: true, cell: (p) => p.legal },
              { key: 'n', header: 'Notes', numeric: true, cell: (p) => p.notes },
            ]}
          />
        }
      >
        <CandidateSeries series={m.candidateSeries} activeMs={m.activeMs} />
        <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2 text-[12px] sm:grid-cols-3 lg:grid-cols-6">
          <Fact k="Notes added" v={m.counts.noteAdds} />
          <Fact k="Manual removals" v={m.counts.noteRemovals} />
          <Fact k="Automatic cleanup" v={m.counts.autoCleanupRemovals} />
          <Fact k="Peer reduction" v={m.candidates.peerReduction} />
          <Fact k="Filled-cell reduction" v={m.candidates.filledReduction} />
          <Fact
            k="Removals consistent"
            v={m.candidates.removalConsistency === null ? '—' : `${m.candidates.removalConsistent}/${m.counts.noteRemovals} (${fmtPct(m.candidates.removalConsistency)})`}
          />
        </dl>
      </ChartCard>
    </section>
  );
}

function Fact({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-fg-3">{k}</dt>
      <dd className="mt-0.5 truncate font-mono text-fg num-tabular">{v}</dd>
    </div>
  );
}
