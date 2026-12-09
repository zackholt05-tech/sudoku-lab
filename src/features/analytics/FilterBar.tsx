/**
 * The single filter row that scopes every Analytics view. Options for rating
 * versions and techniques come from the stored history, not a fixed list.
 */
'use client';

import { TECHNIQUE_BY_ID, type TechniqueId } from '@/domain/deductions/types';
import { DIFFICULTY_LABELS, DIFFICULTY_NAME, type DifficultyLabel } from '@/domain/sudoku/puzzle';
import { cx } from '@/components/ui/primitives';
import { LABEL_COLOR } from '@/components/charts/frame';
import { type AnalyticsFilter, DEFAULT_FILTER, type RangePreset } from './derive';

export const selectClass = 'h-8 rounded-md border border-line bg-panel px-2 text-[13px] text-fg focus-visible:outline-1 focus-visible:outline-accent';

const RANGES: { value: RangePreset; label: string }[] = [
  { value: 'all', label: 'All time' },
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 90 days' },
];

export function FilterBar({
  value,
  onChange,
  ratingVersions,
  techniques,
  shown,
  total,
}: {
  value: AnalyticsFilter;
  onChange: (f: AnalyticsFilter) => void;
  ratingVersions: string[];
  techniques: string[];
  shown: number;
  total: number;
}) {
  const set = <K extends keyof AnalyticsFilter>(k: K, v: AnalyticsFilter[K]) => onChange({ ...value, [k]: v });
  const toggleLabel = (l: DifficultyLabel | 'unrated') =>
    set('labels', value.labels.includes(l) ? value.labels.filter((x) => x !== l) : [...value.labels, l]);
  const dirty = JSON.stringify(value) !== JSON.stringify(DEFAULT_FILTER);
  return (
    <div role="group" aria-label="Filters" className="flex flex-wrap items-end gap-x-4 gap-y-3 rounded-lg border border-line bg-panel px-4 py-3">
      <Field label="Date">
        <select aria-label="Date range" className={selectClass} value={value.range} onChange={(e) => set('range', e.target.value as RangePreset)}>
          {RANGES.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Difficulty">
        <div className="flex flex-wrap gap-1">
          {[...DIFFICULTY_LABELS, 'unrated' as const].map((l) => {
            const on = value.labels.includes(l);
            return (
              <button
                key={l}
                type="button"
                aria-pressed={on}
                onClick={() => toggleLabel(l)}
                className={cx(
                  'flex h-8 items-center gap-1.5 rounded-md border px-2 text-[13px]',
                  on ? 'border-line-strong bg-elevated text-fg' : 'border-line text-fg-2 hover:text-fg',
                )}
              >
                {l !== 'unrated' ? <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: LABEL_COLOR[l] }} /> : null}
                {l === 'unrated' ? 'Unrated' : DIFFICULTY_NAME[l]}
              </button>
            );
          })}
        </div>
      </Field>
      {ratingVersions.length > 1 ? (
        <Field label="Rating">
          <select aria-label="Rating version" className={selectClass} value={value.ratingVersion} onChange={(e) => set('ratingVersion', e.target.value)}>
            <option value="">All versions</option>
            {ratingVersions.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </Field>
      ) : null}
      <Field label="Clues">
        <div className="flex items-center gap-1">
          <NumberBox label="Minimum clues" value={value.clueMin} onChange={(v) => set('clueMin', v)} />
          <span className="text-fg-3">–</span>
          <NumberBox label="Maximum clues" value={value.clueMax} onChange={(v) => set('clueMax', v)} />
        </div>
      </Field>
      <Field label="Hardest technique">
        <select aria-label="Hardest technique" className={selectClass} value={value.technique} onChange={(e) => set('technique', e.target.value)}>
          <option value="">Any</option>
          {techniques.map((t) => (
            <option key={t} value={t}>
              {TECHNIQUE_BY_ID[t as TechniqueId]?.name ?? t}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Attempt">
        <select aria-label="Attempt" className={selectClass} value={value.attempt} onChange={(e) => set('attempt', e.target.value as AnalyticsFilter['attempt'])}>
          <option value="all">All attempts</option>
          <option value="first">First attempt</option>
          <option value="repeat">Repeats</option>
        </select>
      </Field>
      <Field label="Assistance">
        <select aria-label="Assistance" className={selectClass} value={value.assistance} onChange={(e) => set('assistance', e.target.value as AnalyticsFilter['assistance'])}>
          <option value="all">Any</option>
          <option value="unassisted">Unassisted</option>
          <option value="assisted">Assisted</option>
        </select>
      </Field>
      <Field label="Status">
        <select aria-label="Status" className={selectClass} value={value.status} onChange={(e) => set('status', e.target.value as AnalyticsFilter['status'])}>
          <option value="all">Any</option>
          <option value="completed">Completed</option>
          <option value="abandoned">Abandoned</option>
          <option value="active">In progress</option>
        </select>
      </Field>
      <div className="ml-auto flex items-center gap-3 self-center">
        <span className="font-mono text-[12px] text-fg-2 num-tabular" aria-live="polite">
          {shown} of {total} sessions
        </span>
        {dirty ? (
          <button type="button" className="text-[12px] text-accent underline-offset-2 hover:underline" onClick={() => onChange(DEFAULT_FILTER)}>
            Reset
          </button>
        ) : null}
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="label-instrument">{label}</span>
      {children}
    </div>
  );
}

function NumberBox({ label, value, onChange }: { label: string; value: number | null; onChange: (v: number | null) => void }) {
  return (
    <input
      type="number"
      inputMode="numeric"
      min={17}
      max={81}
      aria-label={label}
      placeholder="–"
      value={value ?? ''}
      onChange={(e) => {
        const n = e.target.value === '' ? null : Math.max(0, Math.min(81, Math.round(Number(e.target.value))));
        onChange(n === null || Number.isNaN(n) ? null : n);
      }}
      className={cx(selectClass, 'w-14 font-mono num-tabular')}
    />
  );
}
