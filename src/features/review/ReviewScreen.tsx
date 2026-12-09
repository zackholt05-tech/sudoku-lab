/**
 * Review module: the session explorer, or the replay of one session when the
 * URL names it (?session=ID[&event=seq]).
 */
'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/primitives';
import { useApp } from '@/state/app-store';
import { HistoryNotices } from '@/features/history/HistoryNotices';
import { useHistory } from '@/features/history/useHistory';
import { ReplayView } from './ReplayView';
import { SessionExplorer } from './SessionExplorer';

export function ReviewScreen() {
  return (
    <div className="mx-auto w-full max-w-[1400px] space-y-4 px-4 py-5 sm:px-6">
      <div>
        <h1 className="font-display text-[22px] font-medium tracking-[-0.01em] text-fg">Review</h1>
        <p className="text-[13px] text-fg-3">Replay any stored game event by event.</p>
      </div>
      <Suspense fallback={<LoadingState label="Loading…" />}>
        <ReviewBody />
      </Suspense>
    </div>
  );
}

function ReviewBody() {
  const params = useSearchParams();
  const router = useRouter();
  const history = useHistory();
  const bumpSessions = useApp((s) => s.bumpSessions);
  const id = params.get('session');
  const ev = params.get('event');
  const open = (sid: string) => router.push(`/review/?session=${encodeURIComponent(sid)}`);

  if (id)
    return (
      <ReplayView
        key={id}
        id={id}
        initialSeq={ev !== null && /^\d+$/.test(ev) ? Number(ev) : null}
        history={history.data?.entries ?? []}
        stallMs={history.stallMs}
        onBack={() => router.push('/review/')}
      />
    );

  if (history.status === 'error' && !history.data) return <ErrorState title="History could not be loaded">{history.error}</ErrorState>;
  if (!history.data) return <LoadingState label={history.progress ? `Loading… ${history.progress[0]} of ${history.progress[1]} sessions` : 'Loading sessions…'} />;
  const { entries, unreadable, legacy } = history.data;
  return (
    <div className="space-y-4">
      <HistoryNotices unreadable={unreadable} legacy={legacy} />
      {entries.length ? (
        <SessionExplorer
          entries={entries}
          onOpen={open}
          onDelete={async (sid) => {
            const backend = await useApp.getState().initStorage();
            await backend.deleteSession(sid);
            bumpSessions();
          }}
        />
      ) : (
        <EmptyState title="No sessions stored yet" action={<Link href="/play/" className="text-sm text-accent underline-offset-2 hover:underline">Play a puzzle</Link>}>
          Every game you play is recorded on this device as a sequence of events. Once you have played, each session can be replayed here move by move.
          {legacy ? ' Sudoku Space kept only summary statistics, so games from before the migration cannot be replayed.' : ''}
        </EmptyState>
      )}
    </div>
  );
}
