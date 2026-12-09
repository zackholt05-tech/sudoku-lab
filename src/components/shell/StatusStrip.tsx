/** Status strip: only real state (persistence backend, puzzle, mode, pending writes). */
'use client';

import { useApp } from '@/state/app-store';

export function StatusStrip() {
  const storage = useApp((s) => s.storage);
  const status = useApp((s) => s.status);
  const persist =
    storage.status !== 'ready' ? 'opening storage' : storage.backend?.kind === 'indexeddb' ? 'saved locally (IndexedDB)' : 'not persisted (memory)';
  return (
    <footer className="hidden h-7 items-center gap-5 border-t border-line px-4 font-mono text-[11px] text-fg-3 md:flex" aria-label="Status">
      <span className="flex items-center gap-1.5">
        <span
          className={`h-1.5 w-1.5 rounded-full ${storage.backend?.kind === 'indexeddb' ? 'bg-ok' : storage.status === 'ready' ? 'bg-warn' : 'bg-fg-3'}`}
          aria-hidden
        />
        {persist}
      </span>
      {status.puzzleId ? <span>puzzle {status.puzzleId}</span> : null}
      {status.mode ? <span>{status.mode}</span> : null}
      {status.readOnly ? <span className="text-warn">read-only: open in another tab</span> : null}
      {status.unsaved ? <span className="text-warn">{status.unsaved} unsaved</span> : null}
      <span className="ml-auto">local-only · no network required</span>
    </footer>
  );
}
