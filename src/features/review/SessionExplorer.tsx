/**
 * Review's session explorer: every stored session with its state, difficulty,
 * duration, assistance and accuracy; sortable, filterable and searchable by
 * session or puzzle ID. Opening a row starts its replay.
 */
'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import type { HistoryEntry } from '@/domain/metrics/aggregate';
import { isAssisted, latestActiveSession } from '@/domain/sessions/session';
import { DIFFICULTY_LABELS, DIFFICULTY_NAME, type DifficultyLabel } from '@/domain/sudoku/puzzle';
import { ConfirmDialog } from '@/components/ui/Dialog';
import { EmptyState, cx } from '@/components/ui/primitives';
import { LABEL_COLOR, fmtMs, fmtPct } from '@/components/charts/frame';
import { selectClass } from '@/features/analytics/FilterBar';

type SortKey = 'date' | 'status' | 'difficulty' | 'time' | 'accuracy' | 'mistakes';
const STATUS: Record<string, string> = { completed: 'Completed', abandoned: 'Abandoned', active: 'In progress' };
const LABEL_ORDER: Record<string, number> = { easy: 1, medium: 2, hard: 3, expert: 4 };

function sortValue(e: HistoryEntry, k: SortKey): number | string {
  const r = e.record;
  switch (k) {
    case 'date':
      return r.updatedAt;
    case 'status':
      return r.status;
    case 'difficulty':
      return LABEL_ORDER[r.puzzle.rating?.label ?? ''] ?? 9;
    case 'time':
      return r.elapsedActiveMs;
    case 'accuracy':
      return e.metrics?.accuracy ?? -1;
    case 'mistakes':
      return e.metrics?.mistakes ?? -1;
  }
}

export function assistanceText(e: HistoryEntry): string {
  const a = e.record.assistance;
  if (!isAssisted(e.record)) return a.hintRequests ? `Unassisted (${a.hintRequests} hint ${a.hintRequests === 1 ? 'request' : 'requests'})` : 'Unassisted';
  const parts = [a.hintsApplied ? `${a.hintsApplied} hint${a.hintsApplied === 1 ? '' : 's'}` : '', a.reveals ? `${a.reveals} reveal${a.reveals === 1 ? '' : 's'}` : ''];
  return parts.filter(Boolean).join(', ');
}

export function SessionExplorer({ entries, onOpen, onDelete }: { entries: HistoryEntry[]; onOpen: (id: string) => void; onDelete: (id: string) => Promise<void> }) {
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'date', dir: -1 });
  const [status, setStatus] = useState('');
  const [label, setLabel] = useState('');
  const [query, setQuery] = useState('');
  const [pendingDelete, setPendingDelete] = useState<HistoryEntry | null>(null);
  const latestActive = useMemo(
    () => latestActiveSession(entries.map((e) => e.record))?.id,
    [entries],
  );

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries
      .filter((e) => !status || e.record.status === status)
      .filter((e) => !label || (e.record.puzzle.rating?.label ?? 'unrated') === label)
      .filter((e) => !q || e.record.id.toLowerCase().includes(q) || e.record.puzzle.id.toLowerCase().includes(q))
      .sort((a, b) => {
        const va = sortValue(a, sort.key);
        const vb = sortValue(b, sort.key);
        return (va < vb ? -1 : va > vb ? 1 : 0) * sort.dir || b.record.updatedAt.localeCompare(a.record.updatedAt);
      });
  }, [entries, status, label, query, sort]);

  const header = (key: SortKey, text: string, numeric = false) => (
    <th scope="col" aria-sort={sort.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'} className={cx('px-3 py-2 font-medium', numeric ? 'text-right' : 'text-left')}>
      <button
        type="button"
        className="inline-flex items-center gap-1 hover:text-fg"
        onClick={() => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : key === 'date' ? -1 : 1 }))}
      >
        {text}
        <span aria-hidden className="w-2 text-[9px]">
          {sort.key === key ? (sort.dir === 1 ? '▲' : '▼') : ''}
        </span>
      </button>
    </th>
  );

  return (
    <section aria-labelledby="explorer-h" className="rounded-lg border border-line bg-panel">
      <header className="flex flex-wrap items-end gap-3 border-b border-line px-4 py-3">
        <h2 id="explorer-h" className="label-instrument mr-auto self-center">
          Sessions
        </h2>
        <label className="flex flex-col gap-1">
          <span className="label-instrument">Search</span>
          <input
            type="search"
            placeholder="Session or puzzle ID"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className={cx(selectClass, 'w-52 font-mono')}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="label-instrument">Status</span>
          <select className={selectClass} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Any</option>
            <option value="completed">Completed</option>
            <option value="abandoned">Abandoned</option>
            <option value="active">In progress</option>
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="label-instrument">Difficulty</span>
          <select className={selectClass} value={label} onChange={(e) => setLabel(e.target.value)}>
            <option value="">Any</option>
            {DIFFICULTY_LABELS.map((l) => (
              <option key={l} value={l}>
                {DIFFICULTY_NAME[l]}
              </option>
            ))}
            <option value="unrated">Unrated</option>
          </select>
        </label>
        <span className="self-center font-mono text-[12px] text-fg-3 num-tabular" aria-live="polite">
          {rows.length} of {entries.length}
        </span>
      </header>
      {rows.length ? (
        <div className="relative overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-[13px]">
            <caption className="sr-only">Stored sessions. Column headers sort the table.</caption>
            <thead className="text-[11px] text-fg-3">
              <tr>
                {header('date', 'Last played')}
                {header('status', 'Status')}
                {header('difficulty', 'Difficulty')}
                {header('time', 'Active time', true)}
                <th scope="col" className="px-3 py-2 text-left font-medium">
                  Assistance
                </th>
                {header('accuracy', 'Accuracy', true)}
                {header('mistakes', 'Mistakes', true)}
                <th scope="col" className="px-3 py-2 text-left font-medium">
                  Puzzle
                </th>
                <th scope="col" className="px-3 py-2">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((e) => {
                const r = e.record;
                const l = r.puzzle.rating?.label as DifficultyLabel | undefined;
                return (
                  <tr key={r.id} className="border-t border-line hover:bg-elevated/60">
                    <td className="px-3 py-2 font-mono whitespace-nowrap num-tabular">
                      <button type="button" className="text-left text-fg underline-offset-2 hover:underline" onClick={() => onOpen(r.id)} aria-label={`Replay session ${r.id}`}>
                        {r.updatedAt.slice(0, 16).replace('T', ' ')}
                      </button>
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      {STATUS[r.status]}
                      {r.attempt > 1 ? <span className="ml-1.5 text-[11px] text-fg-3">attempt {r.attempt}</span> : null}
                      {r.legacy ? <span className="ml-1.5 rounded-sm border border-line px-1 text-[10px] text-fg-3" title={r.legacy.note}>migrated</span> : null}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      {l ? (
                        <span className="flex items-center gap-1.5">
                          <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: LABEL_COLOR[l] }} />
                          {DIFFICULTY_NAME[l]}
                        </span>
                      ) : (
                        <span className="text-fg-3">Unrated</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right font-mono num-tabular">{fmtMs(r.elapsedActiveMs)}</td>
                    <td className="px-3 py-2 whitespace-nowrap text-fg-2">{assistanceText(e)}</td>
                    <td className="px-3 py-2 text-right font-mono num-tabular">{e.metrics ? fmtPct(e.metrics.accuracy) : '—'}</td>
                    <td className="px-3 py-2 text-right font-mono num-tabular">{e.metrics ? e.metrics.mistakes : '—'}</td>
                    <td className="px-3 py-2 font-mono text-[12px] text-fg-3">{r.puzzle.id.slice(0, 12)}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      {r.id === latestActive ? (
                        <Link href="/" className="mr-3 text-[12px] text-accent underline-offset-2 hover:underline">
                          Resume
                        </Link>
                      ) : null}
                      {r.status !== 'active' ? (
                        <button type="button" className="text-[12px] text-fg-3 hover:text-err" onClick={() => setPendingDelete(e)} aria-label={`Delete session ${r.id}`}>
                          Delete
                        </button>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="p-4">
          <EmptyState title="No sessions match" />
        </div>
      )}
      <ConfirmDialog
        open={pendingDelete !== null}
        title="Delete this session?"
        confirmLabel="Delete session"
        danger
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          const id = pendingDelete!.record.id;
          setPendingDelete(null);
          void onDelete(id);
        }}
      >
        {pendingDelete ? (
          <>
            The session from {pendingDelete.record.updatedAt.slice(0, 10)} ({STATUS[pendingDelete.record.status].toLowerCase()}, {fmtMs(pendingDelete.record.elapsedActiveMs)}) and its full
            event history will be removed from this device. Export it first if you want to keep a copy. This cannot be undone.
          </>
        ) : null}
      </ConfirmDialog>
    </section>
  );
}
