/**
 * The models to choose from, each with its family glyph, size and its
 * published held-out cell accuracy (masked). The policy is marked
 * experimental. A dot shows which models are already open in this page.
 */
'use client';

import type { ModelEntry } from '@/ml/manifest';
import { cx } from '@/components/ui/primitives';
import { RESULTS, fmtParams, pct } from './data';
import { FamilyGlyph } from './FamilyGlyph';
import { useNeural } from './models';

export function ModelPicker({ models, selected, onSelect }: { models: ModelEntry[]; selected: string; onSelect: (id: string) => void }) {
  const loads = useNeural((s) => s.models);
  return (
    <div role="radiogroup" aria-label="Model" className="grid grid-cols-2 gap-px border border-line bg-line sm:grid-cols-3">
      {models.map((m) => {
        const active = m.id === selected;
        const res = RESULTS.models[m.id];
        const ready = loads[m.id]?.status === 'ready';
        return (
          <button
            key={m.id}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onSelect(m.id)}
            className={cx('relative flex min-h-[92px] flex-col items-start gap-2 p-3 text-left transition-colors', active ? 'bg-elevated' : 'bg-panel hover:bg-elevated')}
          >
            {active ? <span aria-hidden className="metal-brushed absolute inset-x-0 top-0 h-[2px]" /> : null}
            <span className="flex w-full items-center justify-between">
              <span className={active ? 'text-fg' : 'text-fg-3'}>
                <FamilyGlyph family={m.family} size={26} />
              </span>
              {ready ? <span aria-label="loaded" className="h-1.5 w-1.5 rounded-full bg-ok" /> : null}
            </span>
            <span className="text-[14px] leading-tight text-fg">{m.title}</span>
            <span className="text-[11px] leading-tight text-fg-3 num-tabular">
              {fmtParams(m.parameters)} params
              {res ? ` · ${pct(res.cohorts.test.cellAccuracyMasked.value)} cells` : m.status === 'experimental' ? ' · experimental' : ''}
            </span>
          </button>
        );
      })}
    </div>
  );
}
