/**
 * Completion summary: frozen active time, accuracy, mistakes and assistance,
 * a record comparison only when the result qualifies (unassisted first
 * attempt on a rated puzzle), and links into Review and Analytics.
 */
'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Button, Metric } from '@/components/ui/primitives';
import { ratingLabelText } from '@/domain/deductions/rating';
import { formatDuration } from '@/domain/sessions/clock';
import { type SessionMetrics, computeSessionMetrics } from '@/domain/metrics/session-metrics';
import { INELIGIBLE_TEXT, comparisonEligibility } from '@/domain/metrics/eligibility';
import { DIFFICULTY_NAME } from '@/domain/sudoku/puzzle';
import type { SessionController } from '@/state/session-controller';
import { useApp } from '@/state/app-store';

interface RecordInfo {
  qualified: boolean;
  reason?: string;
  previousBest: number | null;
}

export function CompletionPanel({ controller, onNewGame, onRestart }: { controller: SessionController; onNewGame: () => void; onRestart: () => void }) {
  const backend = useApp((s) => s.storage.backend);
  const stallMs = useApp((s) => s.prefs.stallThresholdSec) * 1000;
  const [summary, setSummary] = useState<SessionMetrics | null>(null);
  const [record, setRecord] = useState<RecordInfo | null>(null);
  const state = controller.state;
  const label = controller.puzzle.rating?.label ?? null;
  const labelName = label ? DIFFICULTY_NAME[label] : '';
  const assisted = state.assistance.hintsApplied > 0 || state.assistance.reveals > 0;

  useEffect(() => {
    if (!backend) return;
    let cancelled = false;
    void (async () => {
      await controller.flush();
      const stored = await backend.readSession(controller.sessionId);
      if (cancelled || !stored || !('record' in stored)) return;
      setSummary(computeSessionMetrics(stored.record, stored.events, stallMs));
      const { sessions } = await backend.listSessions();
      const mine = comparisonEligibility(stored.record);
      const reason = mine.eligible ? undefined : INELIGIBLE_TEXT[mine.reason];
      const peers = sessions.filter((s) => {
        if (s.id === controller.sessionId) return false;
        const e = comparisonEligibility(s);
        return e.eligible && mine.eligible && e.cohort === mine.cohort;
      });
      const previousBest = peers.length ? Math.min(...peers.map((s) => s.elapsedActiveMs)) : null;
      setRecord({ qualified: !reason, reason, previousBest });
    })();
    return () => {
      cancelled = true;
    };
  }, [backend, controller, label, stallMs]);

  const time = state.elapsedActiveMs;
  return (
    <section aria-label="Puzzle complete" className="rounded-lg border border-ok/40 bg-panel">
      <header className="flex items-center justify-between border-b border-line px-4 py-2.5">
        <h2 className="label-instrument text-ok">Solved</h2>
        <span className="font-mono text-[11px] text-fg-3">
          {ratingLabelText(controller.puzzle.rating)} · attempt {controller.attempt}
        </span>
      </header>
      <div className="grid grid-cols-2 gap-4 p-4">
        <Metric label="Active time" value={formatDuration(time)} />
        <Metric label="Accuracy" value={summary?.accuracy == null ? '—' : `${Math.round(summary.accuracy * 100)}`} unit={summary?.accuracy == null ? undefined : '%'} />
        <Metric label="Mistakes" value={summary ? summary.mistakes : '—'} />
        <Metric label="Hints applied" value={state.assistance.hintsApplied} hint={state.assistance.reveals ? `${state.assistance.reveals} revealed` : undefined} />
      </div>
      <div className="border-t border-line px-4 py-3 text-sm">
        {assisted ? <p className="mb-1 text-warn">Assisted completion.</p> : null}
        {record ? (
          record.qualified ? (
            record.previousBest === null ? (
              <p className="text-fg-2">First unassisted {labelName} completion: this sets your record.</p>
            ) : time < record.previousBest ? (
              <p className="text-ok">New {labelName} record. Previous best {formatDuration(record.previousBest)}.</p>
            ) : (
              <p className="text-fg-2">
                Your {labelName} record is {formatDuration(record.previousBest)} ({formatDuration(time - record.previousBest)} faster).
              </p>
            )
          ) : (
            <p className="text-fg-3">{record.reason}</p>
          )
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2 border-t border-line px-4 py-3">
        <Link href={`/review/?session=${controller.sessionId}`} className="inline-flex h-10 items-center rounded-md border border-line px-3.5 text-sm hover:border-line-strong">
          Review this game
        </Link>
        <Link href="/analytics/" className="inline-flex h-10 items-center rounded-md border border-line px-3.5 text-sm hover:border-line-strong">
          Analytics
        </Link>
        <span className="flex-1" />
        <Button onClick={onRestart}>Replay puzzle</Button>
        <Button variant="primary" onClick={onNewGame}>
          New game
        </Button>
      </div>
    </section>
  );
}
