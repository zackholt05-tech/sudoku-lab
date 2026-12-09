/**
 * React access to local solve history with metrics. Reloads when stored
 * sessions change (debounced, since an active game persists often) or the
 * stall threshold changes; keeps the previous result visible while reloading.
 */
'use client';

import { useEffect, useState } from 'react';
import { useApp } from '@/state/app-store';
import { type HistoryLoad, loadHistory } from '@/state/history';

export interface HistoryState {
  status: 'loading' | 'ready' | 'error';
  data: HistoryLoad | null;
  error: string | null;
  progress: [number, number] | null;
  stallMs: number;
}

const RELOAD_DEBOUNCE_MS = 400;

export function useHistory(): HistoryState {
  const sessionsVersion = useApp((s) => s.sessionsVersion);
  const stallMs = useApp((s) => s.prefs.stallThresholdSec) * 1000;
  const prefsLoaded = useApp((s) => s.prefsLoaded);
  const [state, setState] = useState<HistoryState>({ status: 'loading', data: null, error: null, progress: null, stallMs });

  useEffect(() => {
    if (!prefsLoaded) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      setState((s) => ({ ...s, status: 'loading', progress: null }));
      try {
        const backend = await useApp.getState().initStorage();
        const data = await loadHistory(backend, stallMs, {
          signal: ctrl.signal,
          onProgress: (done, total) => total > 40 && setState((s) => ({ ...s, progress: [done, total] })),
        });
        if (!ctrl.signal.aborted) setState({ status: 'ready', data, error: null, progress: null, stallMs });
      } catch (err) {
        if (ctrl.signal.aborted) return;
        setState((s) => ({ ...s, status: 'error', error: err instanceof Error ? err.message : String(err), progress: null }));
      }
    }, sessionsVersion === 0 ? 0 : RELOAD_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [sessionsVersion, stallMs, prefsLoaded]);

  return state;
}
