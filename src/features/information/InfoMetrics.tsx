/**
 * Metric tiles for the selected state and the legend for the active board
 * layer. U and mean h are withheld (with the reason) whenever the state has
 * no valid interpretation.
 */
'use client';

import { H_MAX } from '@/domain/candidates/information';
import { Metric } from '@/components/ui/primitives';
import { UncertaintyLegend } from '@/components/info/UncertaintyLegend';
import { ValueLegend } from '@/components/info/ValueLegend';
import { kStep, rStep } from '@/components/info/scales';
import type { Layer } from './InfoBoard';
import type { InfoView } from './view';

const STATUS_TEXT = {
  valid: 'Valid',
  solved: 'Solved',
  contradiction: 'Contradiction',
  'no-completion': 'No completion',
  unverified: 'Not verified',
} as const;

export function InfoMetrics({ view, pending }: { view: InfoView; pending: boolean }) {
  const t = view.measured.totals;
  const v = view.validity;
  const ok = v.status === 'valid' || v.status === 'solved';
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-3" data-testid="info-metrics">
        <Metric label="Status" value={pending ? '…' : STATUS_TEXT[v.status]} hint={!ok && v.reason ? v.reason : undefined} />
        <Metric label="Unresolved" value={t.unresolved} unit="cells" />
        <Metric label="Candidates Σk" value={t.sumK} />
        <Metric label="U" value={ok ? t.U.toFixed(2) : '—'} unit="bits" hint={ok ? `max ${(81 * H_MAX).toFixed(2)} for an empty board` : 'not interpreted for this state'} />
        <Metric label="Mean h" value={ok && t.meanH !== null ? t.meanH.toFixed(2) : '—'} unit="bits / cell" hint={ok && t.meanH === null ? 'no unresolved cells' : undefined} />
        <Metric
          label="Logical U"
          value={view.logical ? view.logical.totals.U.toFixed(2) : '—'}
          unit="bits"
          hint={
            view.logical
              ? `after ${view.logical.steps} deduction${view.logical.steps === 1 ? '' : 's'}; ${view.logical.solved ? 'solved by logic: one candidate left in every open cell' : `Σk ${view.logical.totals.sumK}`}`
              : v.status === 'valid'
                ? 'computing…'
                : 'only for valid unsolved states'
          }
        />
      </div>
      <p className="text-[11px] leading-relaxed text-fg-3">
        Basis: {view.basisLabel}. U = Σ log₂ kᵢ over unresolved cells is a marginal candidate-uncertainty proxy (uniform over each cell’s candidates). It ignores dependencies between cells, so
        it is not the entropy of the solution or a count of completions. Logical U uses the candidates left after the supported deductions (engine deduce-1) are applied to a fixpoint.
      </p>
    </div>
  );
}

export function LayerLegend({ layer, view }: { layer: Layer; view: InfoView }) {
  if (layer === 'uncertainty') return <UncertaintyLegend />;
  if (layer === 'logical')
    return view.logical ? (
      <UncertaintyLegend caption="Uncertainty of the logical candidates (bits); struck digits were removed by deductions" />
    ) : (
      <p className="text-[12px] text-fg-3">Logical candidates are computed only for valid, unsolved states.</p>
    );
  if (layer === 'count') return <ValueLegend caption="Legal candidates k" items={[1, 2, 3, 4, 5, 6, 7, 8, 9].map((k) => ({ label: String(k), step: kStep(k) }))} />;
  if (layer === 'reductions')
    return view.logical ? (
      <ValueLegend caption="Candidates removed by deductions (legal k − logical k)" items={[0, 1, 2, 3, 4, 5, 6, 7, 8].map((r) => ({ label: String(r), step: rStep(r) }))} />
    ) : (
      <p className="text-[12px] text-fg-3">Reductions are computed only for valid, unsolved states.</p>
    );
  if (layer === 'notes') return <p className="text-[12px] text-fg-3">The player’s own pencil marks at this state, exactly as recorded. They are never changed here.</p>;
  return null;
}
