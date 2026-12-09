/**
 * Session-level view of the retrospective analysis: progress with stop and
 * resume, how placements and note removals relate to the available evidence,
 * and the simplest technique that was available before each placement.
 */
'use client';

import { TECHNIQUES, type TechniqueId } from '@/domain/deductions/types';
import { Button } from '@/components/ui/primitives';
import { techName } from './AnalysisSection';
import type { SessionAnalysis } from './useSessionAnalysis';

const PLACEMENT_TEXT = {
  single: 'Placed by a single available deduction',
  chain: 'Proven within the logical solve',
  unproven: 'Correct, not proven by supported techniques',
  incorrect: 'Incorrect',
  invalid: 'Board had no valid completion',
} as const;
const REMOVAL_TEXT = {
  constraint: 'Basic constraint',
  single: 'Single available deduction',
  chain: 'Proven within the logical solve',
  unproven: 'Consistent, not proven',
  'solution-digit': 'Removed the solution digit',
  invalid: 'Board had no valid completion',
} as const;

export function AnalysisPanel({ a }: { a: SessionAnalysis }) {
  const s = a.summary;
  const partial = a.done < a.total;
  const placements = Object.values(s.placements).reduce((x, y) => x + y, 0);
  const removals = Object.values(s.noteRemovals).reduce((x, y) => x + y, 0);
  const order: (TechniqueId | 'none' | 'invalid')[] = [...TECHNIQUES.map((t) => t.id), 'none', 'invalid'];
  const dist = order.map((k) => [k, s.simplestBeforePlacement[k] ?? 0] as const).filter(([, n]) => n > 0);
  const maxN = Math.max(1, ...dist.map(([, n]) => n));
  return (
    <div className="space-y-3 text-[13px]">
      <div className="flex flex-wrap items-center gap-2">
        <div role="status" className="flex-1 text-fg-2">
          {a.status === 'running'
            ? `Analysing ${a.done} of ${a.total} actions…`
            : a.status === 'done'
              ? `All ${a.total} actions analysed.`
              : a.status === 'stopped'
                ? `Stopped after ${a.done} of ${a.total} actions.`
                : `Analysis failed after ${a.done} of ${a.total} actions: ${a.error}`}
        </div>
        {a.status === 'running' ? (
          <Button size="sm" variant="ghost" onClick={a.stop}>
            Stop
          </Button>
        ) : partial ? (
          <Button size="sm" variant="ghost" onClick={a.resume}>
            Resume
          </Button>
        ) : null}
      </div>
      {a.status === 'running' ? (
        <progress className="h-1 w-full accent-[var(--accent)]" max={a.total} value={a.done} aria-label="Analysis progress" />
      ) : null}
      {partial && a.done ? <p className="text-[11px] text-fg-3">Partial: the counts below cover the {a.done} actions analysed so far.</p> : null}
      <Group title={`Placements (${placements})`}>
        {(Object.keys(PLACEMENT_TEXT) as (keyof typeof PLACEMENT_TEXT)[]).map((k) => (
          <Count key={k} k={PLACEMENT_TEXT[k]} n={s.placements[k]} />
        ))}
      </Group>
      <Group title={`Note removals (${removals})`}>
        {(Object.keys(REMOVAL_TEXT) as (keyof typeof REMOVAL_TEXT)[]).map((k) => (
          <Count key={k} k={REMOVAL_TEXT[k]} n={s.noteRemovals[k]} />
        ))}
      </Group>
      <Group title={`Long gaps (${s.stalls.count})`}>
        <Count k="A single was open at the start" n={s.stalls.withSingleAvailable} />
      </Group>
      {dist.length ? (
        <figure>
          <figcaption className="mb-1.5 label-instrument">Simplest opportunity open before each placement</figcaption>
          <table className="w-full text-[12px]">
            <tbody>
              {dist.map(([k, n]) => (
                <tr key={k}>
                  <th scope="row" className="w-40 py-0.5 pr-2 text-left font-normal text-fg-2">
                    {k === 'none' ? 'None available' : k === 'invalid' ? 'Board invalid' : techName(k)}
                  </th>
                  <td className="py-0.5">
                    <span className="flex items-center gap-2">
                      <span className="h-2 rounded-r-[3px]" style={{ width: `${(70 * n) / maxN}%`, background: 'var(--viz-cat-1)' }} aria-hidden />
                      <span className="font-mono text-fg num-tabular">{n}</span>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1 text-[11px] text-fg-3">Availability on the local legal candidates before the move; it does not show which technique was used.</p>
        </figure>
      ) : null}
    </div>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h4 className="label-instrument mb-1">{title}</h4>
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-[12px]">{children}</dl>
    </div>
  );
}

function Count({ k, n }: { k: string; n: number }) {
  return (
    <>
      <dt className="text-fg-2">{k}</dt>
      <dd className="text-right font-mono text-fg num-tabular">{n}</dd>
    </>
  );
}
