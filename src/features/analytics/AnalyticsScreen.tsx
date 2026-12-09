/**
 * Analytics module: local solve history turned into measured feedback.
 * Every figure comes from stored sessions under the active filters; with no
 * history, nothing is plotted.
 */
'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { applyFilter } from '@/domain/metrics/aggregate';
import { METRICS_VERSION } from '@/domain/metrics/session-metrics';
import { Button, EmptyState, ErrorState, LoadingState } from '@/components/ui/primitives';
import { downloadText, toCsv } from '@/lib/download';
import { useHistory } from '@/features/history/useHistory';
import { HistoryNotices } from '@/features/history/HistoryNotices';
import { ActivitySection } from './ActivitySection';
import { CharacteristicsSection } from './CharacteristicsSection';
import { type AnalyticsFilter, DEFAULT_FILTER, cohortRows, exportRows, toHistoryFilter, totals } from './derive';
import { ResetHistoryDialog } from '@/features/history/ResetHistory';
import { FilterBar } from './FilterBar';
import { Overview, type WindowN } from './Overview';
import { SessionSection } from './SessionSection';
import { SpatialSection } from './SpatialSection';
import { TrendSection } from './TrendSection';

export function AnalyticsScreen() {
  const router = useRouter();
  const history = useHistory();
  const [filter, setFilter] = useState<AnalyticsFilter>(DEFAULT_FILTER);
  const [window, setWindow] = useState<WindowN>(10);
  const [confirmReset, setConfirmReset] = useState(false);
  const all = useMemo(() => history.data?.entries ?? [], [history.data]);
  const today = new Date().toISOString().slice(0, 10);
  const entries = useMemo(() => applyFilter(all, toHistoryFilter(filter, today)), [all, filter, today]);
  const rows = useMemo(() => cohortRows(entries, window), [entries, window]);
  const t = useMemo(() => totals(entries), [entries]);
  const ratingVersions = useMemo(() => uniq(all.map((e) => e.record.puzzle.rating?.version)), [all]);
  const techniques = useMemo(() => uniq(all.map((e) => e.record.puzzle.rating?.hardestTechnique ?? undefined)), [all]);

  const open = (id: string, seq?: number) => router.push(`/review/?session=${encodeURIComponent(id)}${seq !== undefined ? `&event=${seq}` : ''}`);

  const exportAs = (kind: 'csv' | 'json') => {
    const data = exportRows(entries, history.stallMs);
    const stamp = new Date().toISOString().slice(0, 10);
    if (kind === 'csv') downloadText(toCsv(data), `sudoku-lab-analytics-${stamp}.csv`, 'text/csv');
    else
      downloadText(
        JSON.stringify(
          {
            format: 'sudoku-lab-analytics',
            metricsVersion: METRICS_VERSION,
            exportedAt: new Date().toISOString(),
            stallThresholdMs: history.stallMs,
            filter,
            cohorts: rows.map((r) => ({ cohort: r.cohort, n: r.stats.n, stats: r.stats, best: r.best, recent: r.recent, window, change: r.change })),
            sessions: data,
          },
          null,
          2,
        ),
        `sudoku-lab-analytics-${stamp}.json`,
        'application/json',
      );
  };

  if (history.status === 'error' && !history.data)
    return (
      <Shell>
        <ErrorState title="History could not be loaded">{history.error}</ErrorState>
      </Shell>
    );
  if (!history.data)
    return (
      <Shell>
        <LoadingState label={history.progress ? `Computing metrics… ${history.progress[0]} of ${history.progress[1]} sessions` : 'Loading history…'} />
      </Shell>
    );

  const { unreadable, legacy } = history.data;
  const resetButton = (
    <Button size="sm" variant="ghost" onClick={() => setConfirmReset(true)}>
      Reset history
    </Button>
  );
  const resetDialog = <ResetHistoryDialog open={confirmReset} onClose={() => setConfirmReset(false)} />;
  if (!all.length)
    return (
      <Shell actions={legacy || unreadable.length ? resetButton : undefined}>
        <HistoryNotices unreadable={unreadable} legacy={legacy} />
        <EmptyState title="No solve history yet" action={<Link href="/play/" className="text-sm text-accent underline-offset-2 hover:underline">Play a puzzle</Link>}>
          Analytics is built from the games you play on this device. After your first completion you will see solve time, accuracy, move latency, stalls and where
          on the board you spent your time. Personal bests and trends appear once you have completed unassisted, first-attempt games.
        </EmptyState>
        {resetDialog}
      </Shell>
    );

  return (
    <Shell
      actions={
        <div className="flex gap-2">
          <Button size="sm" variant="ghost" onClick={() => exportAs('csv')} disabled={!entries.length}>
            Export CSV
          </Button>
          <Button size="sm" variant="ghost" onClick={() => exportAs('json')} disabled={!entries.length}>
            Export JSON
          </Button>
          {resetButton}
        </div>
      }
    >
      <FilterBar value={filter} onChange={setFilter} ratingVersions={ratingVersions} techniques={techniques} shown={entries.length} total={all.length} />
      <HistoryNotices unreadable={unreadable} legacy={legacy} />
      <div className={history.status === 'loading' ? 'opacity-60 transition-opacity' : 'transition-opacity'} aria-busy={history.status === 'loading'}>
        {entries.length ? (
          <div className="space-y-6">
            <Overview totals={t} rows={rows} window={window} onWindow={setWindow} />
            <ActivitySection entries={entries} />
            <TrendSection rows={rows} window={window} onOpen={(id) => open(id)} />
            <SpatialSection entries={entries} />
            <SessionSection entries={entries} stallMs={history.stallMs} onOpen={open} />
            <CharacteristicsSection entries={entries} onOpen={(id) => open(id)} />
            <p className="text-[12px] text-fg-3 num-tabular">
              Metric definitions: {METRICS_VERSION}, stall threshold {history.stallMs / 1000} s (change it in Settings). Dates are UTC.
            </p>
          </div>
        ) : (
          <EmptyState title="No sessions match these filters" action={<Button size="sm" onClick={() => setFilter(DEFAULT_FILTER)}>Reset filters</Button>} />
        )}
      </div>
      {resetDialog}
    </Shell>
  );
}

function Shell({ children, actions }: { children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-[1400px] space-y-4 px-4 py-5 sm:px-6">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h1 className="font-display text-[22px] font-medium tracking-[-0.01em] text-fg">Analytics</h1>
          <p className="text-[13px] text-fg-3">Measured from the games stored on this device.</p>
        </div>
        {actions}
      </div>
      {children}
    </div>
  );
}

const uniq = (xs: (string | undefined | null)[]): string[] => [...new Set(xs.filter((x): x is string => !!x))].sort();
