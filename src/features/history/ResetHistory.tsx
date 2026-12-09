/**
 * Reset history: the confirm dialog shared by Analytics and Settings. It
 * offers an export first, then runs `resetHistory`, which stops the game in
 * every open tab before deleting anything (see storage/reset.ts).
 */
'use client';

import { useState } from 'react';
import { Dialog } from '@/components/ui/Dialog';
import { Button } from '@/components/ui/primitives';
import { downloadText } from '@/lib/download';
import { useApp } from '@/state/app-store';
import type { Backend } from '@/storage/db';
import { exportSessions } from '@/storage/repository';
import { resetHistory } from '@/storage/reset';

/** Download every stored session as a JSON file that Import can read back; returns how many. */
export async function downloadSessionsExport(backend: Backend): Promise<number> {
  const bundle = await exportSessions(backend);
  downloadText(JSON.stringify(bundle), `sudoku-lab-export-${new Date().toISOString().slice(0, 10)}.json`, 'application/json');
  return bundle.sessions.length;
}

export function ResetHistoryDialog({ open, onClose, onReset }: { open: boolean; onClose: () => void; onReset?: (deleted: number) => void }) {
  const backend = useApp((s) => s.storage.backend);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const close = () => {
    if (busy) return;
    setMsg(null);
    onClose();
  };

  async function exportFirst() {
    if (!backend) return;
    const n = await downloadSessionsExport(backend);
    setMsg(`Exported ${n} ${n === 1 ? 'session' : 'sessions'}.`);
  }

  async function run() {
    if (!backend) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await resetHistory(backend);
      if (r.ok) {
        onReset?.(r.deleted);
        onClose();
      } else setMsg(r.reason);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'History could not be reset.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={close}
      title="Reset all history?"
      footer={
        <>
          <button type="button" onClick={close} disabled={busy} className="h-10 border border-line px-3.5 text-sm text-fg-2 hover:text-fg disabled:opacity-50">
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void run()}
            disabled={busy || !backend}
            className="h-10 border border-err/50 bg-err-surface px-3.5 text-sm font-medium text-err disabled:opacity-50"
          >
            {busy ? 'Resetting…' : 'Reset history'}
          </button>
        </>
      }
    >
      <div className="space-y-3 text-sm text-fg-2">
        <p>
          This permanently deletes every Sudoku Lab game stored in this browser, with its replays and analytics, and the summary imported from Sudoku Space. A
          game in progress ends and a new puzzle starts. Your settings are kept.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm" onClick={() => void exportFirst()} disabled={busy || !backend}>
            Export a copy first
          </Button>
          {msg ? (
            <span role="status" className="text-[13px] text-fg-2">
              {msg}
            </span>
          ) : null}
        </div>
      </div>
    </Dialog>
  );
}
