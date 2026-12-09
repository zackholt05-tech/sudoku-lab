/**
 * Solve time against puzzle characteristics for eligible completions, with a
 * rank correlation reported as an association only.
 */
'use client';

import { useState } from 'react';
import { type HistoryEntry, SMALL_N, solveMs } from '@/domain/metrics/aggregate';
import { comparisonEligibility } from '@/domain/metrics/eligibility';
import { DIFFICULTY_NAME, type DifficultyLabel } from '@/domain/sudoku/puzzle';
import { SegmentedControl } from '@/components/ui/primitives';
import { ChartCard, DataTable, LABEL_COLOR, LABEL_SHAPE, Marker, fmtDate, fmtMs } from '@/components/charts/frame';
import { Scatter, type ScatterPoint, spearman } from '@/components/charts/Scatter';

type XKey = 'clues' | 'score' | 'steps' | 'legal';
const X: Record<XKey, { label: string; axis: string; get: (e: HistoryEntry) => number | null }> = {
  clues: { label: 'Clues', axis: 'clue count', get: (e) => e.record.puzzle.clueCount },
  score: { label: 'Rating score', axis: 'rating score (technique weights)', get: (e) => e.record.puzzle.rating?.score ?? null },
  steps: { label: 'Steps', axis: 'logical steps to solve', get: (e) => e.record.puzzle.rating?.steps ?? null },
  legal: { label: 'Initial candidates', axis: 'legal candidates at start', get: (e) => e.metrics?.candidates.initialLegal ?? null },
};

export function CharacteristicsSection({ entries, onOpen }: { entries: HistoryEntry[]; onOpen: (id: string) => void }) {
  const [xKey, setXKey] = useState<XKey>('clues');
  const eligible = entries.filter((e) => comparisonEligibility(e.record).eligible);
  if (!eligible.length) return null;
  const spec = X[xKey];
  const points: ScatterPoint[] = eligible.flatMap((e) => {
    const x = spec.get(e);
    const label = e.record.puzzle.rating?.label as DifficultyLabel;
    return x === null ? [] : [{ id: e.record.id, x, y: solveMs(e), label, labelName: DIFFICULTY_NAME[label], date: fmtDate(e.record.updatedAt) }];
  });
  const rho = spearman(
    points.map((p) => p.x),
    points.map((p) => p.y),
  );
  const present = [...new Set(points.map((p) => p.label as DifficultyLabel))].sort((a, b) => order(a) - order(b));
  return (
    <ChartCard
      title="Puzzle characteristics"
      meta={rho === null ? `n=${points.length}` : `Spearman ρ = ${rho.toFixed(2)} · n=${points.length}${points.length < SMALL_N ? ' · exploratory' : ''}`}
      controls={
        <SegmentedControl
          size="sm"
          label="Characteristic"
          value={xKey}
          options={(Object.keys(X) as XKey[]).map((k) => ({ value: k, label: X[k].label }))}
          onChange={setXKey}
        />
      }
      footnote="Eligible completions only. The rank correlation describes an association in your own history; it does not show that the characteristic causes slower or faster solves (difficulty, practice and time of day all vary together)."
      table={
        <DataTable
          caption={`Active time and ${spec.axis}`}
          rowKey={(p) => p.id}
          onRow={(p) => onOpen(p.id)}
          rows={points}
          columns={[
            { key: 'd', header: 'Completed', cell: (p) => p.date },
            { key: 'l', header: 'Difficulty', cell: (p) => p.labelName },
            { key: 'x', header: spec.label, numeric: true, cell: (p) => p.x },
            { key: 'y', header: 'Active time', numeric: true, cell: (p) => fmtMs(p.y) },
          ]}
        />
      }
    >
      {points.length ? (
        <>
          <Scatter points={points} xLabel={spec.axis} onOpen={onOpen} />
          <ul aria-label="Legend" className="mt-2 flex flex-wrap gap-4 text-[11px] text-fg-2">
            {present.map((l) => (
              <li key={l} className="flex items-center gap-1.5">
                <svg width={12} height={12} aria-hidden>
                  <Marker shape={LABEL_SHAPE[l]} x={6} y={6} r={4} fill={LABEL_COLOR[l]} />
                </svg>
                {DIFFICULTY_NAME[l]}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="text-[13px] text-fg-3">No values for this characteristic in the selected sessions.</p>
      )}
    </ChartCard>
  );
}

const order = (l: DifficultyLabel) => ({ easy: 0, medium: 1, hard: 2, expert: 3 })[l];
