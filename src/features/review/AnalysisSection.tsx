/**
 * Logical analysis of the selected action (deduce-1 / review-1): what the
 * deduction engine found on the board just before it, how the action relates
 * to that evidence, ranked alternatives, and the state at the start of a
 * long gap. Claims stay at the level the evidence supports.
 */
'use client';

import type { ActionAnalysis, Proof, RankedDeduction, Verdict } from '@/domain/analysis/retrospective';
import { ENGINE_VERSION } from '@/domain/deductions/engine';
import { TECHNIQUE_BY_ID, type TechniqueId } from '@/domain/deductions/types';
import { cellLabel } from '@/domain/sudoku/core';
import { fmtMs } from '@/components/charts/frame';
import type { DecisionPoint } from '@/domain/analysis/retrospective';

export const techName = (t: TechniqueId) => TECHNIQUE_BY_ID[t]?.name ?? t;

export const RANKING_RULE =
  'Ranked by technique tier, then the engine’s technique order, then candidate reduction (largest first), then the first affected cell. Candidate reduction counts the candidates a deduction would remove, including those a placement removes from its cell and its peers; a larger reduction is not necessarily a better move for a person.';

function proofText(p: Proof, what: 'placement' | 'removal'): string {
  switch (p.level) {
    case 'constraint':
      return 'The digit was already excluded by a placed digit in its row, column or box (basic constraint).';
    case 'single':
      return `${what === 'placement' ? 'Placed by' : 'Justified by'} a single deduction available on this board: ${techName(p.deduction.technique)}.`;
    case 'chain':
      return `Proven within ${p.steps} step${p.steps === 1 ? '' : 's'} of the canonical logical solve from this board (${p.techniques.map(techName).join(', ')}), but not by any single deduction available here.`;
    case 'unproven':
      return what === 'placement'
        ? 'Matches the verified solution, but the supported techniques do not prove it from this board. This does not mean it was a guess.'
        : 'Consistent with the verified solution (the digit is not this cell’s solution), but the supported techniques do not prove the removal from this board.';
  }
}

export function verdictText(v: Verdict, kind: DecisionPoint['kind']): string {
  switch (v.kind) {
    case 'observed':
      return 'Observed only: erase, undo and redo are not classified.';
    case 'assisted':
      return 'Assisted move (hint or reveal): observed only, not classified.';
    case 'note-added':
      return v.legal ? 'Added a legal candidate.' : 'Added a digit already excluded by a placed digit in its row, column or box.';
    case 'invalid-state':
      return `Not analysed: ${v.reason}`;
    case 'incorrect':
      return `Differs from the verified solution${v.conflicts.length ? ` and repeats the digit in ${v.conflicts.map(cellLabel).join(', ')}` : ' (no repeated digit in its row, column or box)'}.`;
    case 'removed-solution-digit':
      return 'Removed this cell’s solution digit from its notes.';
    case 'supported':
      return proofText(v.proof, kind === 'place' ? 'placement' : 'removal');
  }
}

interface Props {
  point: DecisionPoint | undefined;
  result: ActionAnalysis | undefined;
  running: boolean;
  highlighted: RankedDeduction | null;
  onHighlight: (d: RankedDeduction | null) => void;
}

export function AnalysisSection({ point, result, running, highlighted, onHighlight }: Props) {
  if (!point)
    return <p className="text-[13px] text-fg-3">Only placements, erasures, notes, hints, reveals, undo and redo are analysed; select one of those events.</p>;
  if (!result) return <p className="text-[13px] text-fg-3">{running ? 'Analysing this action…' : 'Not analysed yet. Resume the analysis to include it.'}</p>;
  const v = result.verdict;
  const evidence = v.kind === 'supported' && v.proof.level === 'single' ? v.proof.deduction : null;
  const valid = result.validity === 'valid';
  return (
    <div className="space-y-3 text-[13px]">
      <p className="text-fg" data-testid="analysis-verdict">
        {verdictText(v, point.kind)}
      </p>
      {evidence ? <DeductionItem d={evidence} active={highlighted === evidence} onToggle={onHighlight} label="Show evidence" /> : null}
      {valid ? (
        <div>
          <p className="text-fg-2">
            {result.available === 0
              ? 'No supported deduction was open on the board before this action.'
              : `${result.available}${result.truncated ? '+' : ''} deduction opportunit${result.available === 1 ? 'y was' : 'ies were'} open before this action; simplest: ${techName(result.simplest!)}. Other opportunities are not mistakes.`}
            {result.truncated ? ' (Listing stopped at the engine’s limit.)' : ''}
          </p>
          {result.alternatives.length ? (
            <ol className="mt-2 space-y-1.5" aria-label="Ranked opportunities">
              {result.alternatives.map((d, i) => (
                <li key={i}>
                  <DeductionItem d={d} active={highlighted === d} onToggle={onHighlight} label="Show" />
                </li>
              ))}
            </ol>
          ) : null}
        </div>
      ) : result.validity === 'solved' ? null : (
        <p className="text-fg-3">No deductions are listed for a board without a valid completion.</p>
      )}
      {result.stall ? (
        <div className="rounded-md border border-line px-3 py-2">
          <div className="label-instrument mb-1">Long gap</div>
          <p className="text-fg-2">
            {fmtMs(result.stall.gapMs)} of active time before this action ({fmtMs(result.stall.excessMs)} beyond the threshold).{' '}
            {valid
              ? result.available
                ? `At the start of the gap, ${result.available} deduction opportunit${result.available === 1 ? 'y was' : 'ies were'} open; the simplest was ${techName(result.simplest!)}.`
                : 'At the start of the gap, no supported deduction opportunity was open.'
              : ''}
            {result.stall.pausedDuring ? ' The game was paused during this interval; paused time is not counted.' : ''}
          </p>
        </div>
      ) : null}
      <p className="text-[11px] leading-relaxed text-fg-3">
        Engine {ENGINE_VERSION}, analysis {result.version}, on the local legal candidates of the board before the action (not the player’s notes). {RANKING_RULE} None of this shows how the move was
        actually found.
      </p>
    </div>
  );
}

function DeductionItem({ d, active, onToggle, label }: { d: RankedDeduction; active: boolean; onToggle: (d: RankedDeduction | null) => void; label: string }) {
  return (
    <div className="flex items-start gap-2">
      <button
        type="button"
        aria-pressed={active}
        onClick={() => onToggle(active ? null : d)}
        className="shrink-0 rounded-md border border-line px-2 py-0.5 text-[12px] text-fg-2 hover:text-fg aria-pressed:border-accent aria-pressed:text-fg"
      >
        {active ? 'Hide' : label}
      </button>
      <span className="min-w-0 text-fg-2">
        <span className="text-fg">{techName(d.technique)}</span> · {d.explanation} <span className="font-mono text-fg-3 num-tabular">(−{d.reduction})</span>
      </span>
    </div>
  );
}
