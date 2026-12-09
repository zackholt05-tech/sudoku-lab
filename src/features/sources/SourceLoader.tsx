/**
 * Loads one puzzle source and renders its children with the load state.
 * Key it by the source so a new source remounts it; an unmount aborts the
 * load. Shared by the Laboratory and the Neural Lab.
 */
'use client';

import { type ReactNode, useEffect, useState } from 'react';
import { isCancelled } from '@/workers/client';
import { SourceError, type PuzzleSource, loadSource } from './load';
import type { SourceSpec } from './spec';

export type SourceLoad = { status: 'loading' } | { status: 'failed'; title: string; message: string } | { status: 'ready'; source: PuzzleSource };

/** Loads one source (remounted per source) and renders its children with the load state. */
export function SourceLoader({ spec, children }: { spec: SourceSpec; children: (load: SourceLoad) => ReactNode }) {
  const [initial] = useState(spec);
  const [load, setLoad] = useState<SourceLoad>({ status: 'loading' });
  useEffect(() => {
    const ctrl = new AbortController();
    loadSource(initial, ctrl.signal)
      .then((source) => setLoad({ status: 'ready', source }))
      .catch((err: unknown) => {
        if (isCancelled(err) || ctrl.signal.aborted) return;
        if (err instanceof SourceError) setLoad({ status: 'failed', title: err.title, message: err.message });
        else setLoad({ status: 'failed', title: 'This source could not be opened', message: err instanceof Error ? err.message : String(err) });
      });
    return () => ctrl.abort();
  }, [initial]);
  return <>{children(load)}</>;
}
