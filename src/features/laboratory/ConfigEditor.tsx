/**
 * Editors for one algorithm configuration (algorithm, its options, seed) and
 * for the shared budgets. Invalid combinations are explained inline; the
 * owning screen disables Run while any lane has a problem.
 */
'use client';

import { useId } from 'react';
import { ALGORITHMS, ALGORITHM_BY_ID, defaultOptions } from '@/domain/solvers/registry';
import type { Family } from '@/domain/solvers/types';
import { Button, IconButton } from '@/components/ui/primitives';
import { IconClose } from '@/components/ui/icons';
import { BUDGET_LIMITS, BUDGET_TEXT, type Budgets, type LaneConfig, MAX_LANES, laneProblem, newLane } from './experiment';

const field = 'h-8 border border-line bg-panel px-2 text-[13px] text-fg';

export const FAMILY_TEXT: Record<Family, string> = {
  csp: 'Constraint search',
  'exact-cover': 'Exact cover',
  sat: 'SAT',
  logic: 'Logical',
  hybrid: 'Hybrid',
};

const FAMILY_ORDER: Family[] = ['csp', 'exact-cover', 'sat', 'logic', 'hybrid'];

/** Run colours: three hues that stay apart under colour-vision deficiency, then neutral platinum (no orange). */
export const LANE_COLOR = ['var(--viz-cat-1)', 'var(--viz-cat-5)', 'var(--viz-cat-4)', 'var(--accent)'];

function parseIntField(s: string): number {
  return /^\s*\d+\s*$/.test(s) ? Number(s) : NaN;
}

export function LaneEditor({ lane, index, onChange, onRemove, disabled }: { lane: LaneConfig; index: number; onChange: (l: LaneConfig) => void; onRemove?: () => void; disabled?: boolean }) {
  const id = useId();
  const a = ALGORITHM_BY_ID[lane.algorithmId];
  const problem = laneProblem(lane);
  return (
    <fieldset className="min-w-0 space-y-2 border border-line p-3" disabled={disabled}>
      <legend className="flex items-center gap-2 px-1 text-[12px] text-fg-2">
        <span aria-hidden className="inline-block h-2.5 w-2.5" style={{ background: LANE_COLOR[index] }} />
        Run {index + 1}
      </legend>
      <div className="flex items-start gap-2">
        <label className="block min-w-0 flex-1 text-[12px] text-fg-3">
          Algorithm
          <select
            className={`${field} mt-0.5 block w-full`}
            value={lane.algorithmId}
            onChange={(e) => {
              const next = ALGORITHM_BY_ID[e.target.value];
              onChange({ ...lane, algorithmId: e.target.value, options: next ? defaultOptions(next) : {} });
            }}
          >
            {FAMILY_ORDER.map((f) => (
              <optgroup key={f} label={FAMILY_TEXT[f]}>
                {ALGORITHMS.filter((x) => x.family === f).map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        {onRemove ? (
          <IconButton label={`Remove run ${index + 1}`} onClick={onRemove} className="mt-4 h-8 min-w-8">
            <IconClose />
          </IconButton>
        ) : null}
      </div>
      {a ? <p className="text-[12px] leading-snug text-fg-3">{a.summary}</p> : null}
      <div className="grid grid-cols-2 gap-2">
        {a?.options.map((o) => {
          const v = lane.options[o.key] ?? o.default;
          const set = (value: string | number | boolean) => onChange({ ...lane, options: { ...lane.options, [o.key]: value } });
          return (
            <label key={o.key} className="block min-w-0 text-[12px] text-fg-3" title={o.help}>
              {o.label}
              {o.kind === 'choice' ? (
                <select className={`${field} mt-0.5 block w-full`} value={String(v)} onChange={(e) => set(e.target.value)}>
                  {o.choices.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              ) : o.kind === 'number' ? (
                <input
                  className={`${field} mt-0.5 block w-full font-mono`}
                  inputMode="numeric"
                  value={Number.isNaN(v) ? '' : String(v)}
                  onChange={(e) => set(parseIntField(e.target.value))}
                  aria-describedby={o.help ? `${id}-${o.key}` : undefined}
                />
              ) : (
                <input type="checkbox" className="mt-1.5 block" checked={Boolean(v)} onChange={(e) => set(e.target.checked)} />
              )}
              {o.help ? (
                <span id={`${id}-${o.key}`} className="sr-only">
                  {o.help}
                </span>
              ) : null}
            </label>
          );
        })}
        <label className="block min-w-0 text-[12px] text-fg-3" title="Seeds random tie-breaking; runs with the same configuration and seed are identical.">
          Seed
          <input
            className={`${field} mt-0.5 block w-full font-mono`}
            inputMode="numeric"
            value={Number.isNaN(lane.seed) ? '' : String(lane.seed)}
            onChange={(e) => onChange({ ...lane, seed: parseIntField(e.target.value) })}
          />
        </label>
      </div>
      {problem ? (
        <p role="alert" className="text-[12px] text-err">
          {problem}
        </p>
      ) : null}
    </fieldset>
  );
}

export function BudgetEditor({ budgets, onChange, traced, disabled }: { budgets: Budgets; onChange: (b: Budgets) => void; traced: boolean; disabled?: boolean }) {
  const keys: (keyof Budgets)[] = traced ? ['maxMs', 'maxNodes', 'maxTraceEvents'] : ['maxMs', 'maxNodes'];
  return (
    <fieldset className="flex flex-wrap gap-3" disabled={disabled}>
      <legend className="sr-only">Budgets</legend>
      {keys.map((k) => (
        <label key={k} className="block text-[12px] text-fg-3">
          {BUDGET_TEXT[k]}
          <input
            className={`${field} mt-0.5 block w-32 font-mono`}
            inputMode="numeric"
            value={Number.isNaN(budgets[k]) ? '' : String(budgets[k])}
            onChange={(e) => onChange({ ...budgets, [k]: parseIntField(e.target.value) })}
            aria-describedby={`budget-${k}`}
          />
          <span id={`budget-${k}`} className="sr-only">
            {BUDGET_LIMITS[k].min} to {BUDGET_LIMITS[k].max}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/** The editable list of configurations shared by the Experiment and Benchmark tabs. */
export function LaneList({ lanes, setLanes, disabled, noun = 'run' }: { lanes: LaneConfig[]; setLanes: (l: LaneConfig[]) => void; disabled?: boolean; noun?: string }) {
  const add = () => {
    const used = new Set(lanes.map((l) => l.algorithmId));
    const next = ['fc', 'dlx', 'sat', 'mac', 'hybrid', 'algorithm-x', 'mrv', 'naive'].find((id) => !used.has(id)) ?? 'fc';
    setLanes([...lanes, newLane(next, Math.max(0, ...lanes.map((l) => l.key)) + 1)]);
  };
  return (
    <div className="space-y-3">
      <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-4">
        {lanes.map((l, i) => (
          <LaneEditor
            key={l.key}
            lane={l}
            index={i}
            disabled={disabled}
            onChange={(n) => setLanes(lanes.map((x) => (x.key === l.key ? n : x)))}
            onRemove={lanes.length > 1 ? () => setLanes(lanes.filter((x) => x.key !== l.key)) : undefined}
          />
        ))}
      </div>
      <Button size="sm" variant="ghost" disabled={disabled || lanes.length >= MAX_LANES} onClick={add}>
        Add a {noun} ({lanes.length} of {MAX_LANES})
      </Button>
    </div>
  );
}
