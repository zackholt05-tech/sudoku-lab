/**
 * Model registry and loading state for the Neural Lab page. The manifest is
 * fetched once and validated; models load in the neural worker on demand,
 * with download progress. Every run calls `ensureModel` first: the worker
 * answers at once when the model is already open, and opens it again if a
 * hard cancel replaced the worker (which frees its sessions).
 */
'use client';

import { useEffect } from 'react';
import { create } from 'zustand';
import { type ModelEntry, type ModelManifest, ModelManifestSchema } from '@/ml/manifest';
import { neural } from '@/workers/neural-client';
import type { LoadInfo } from '@/workers/neural-handlers';

export type ModelLoad =
  | { status: 'idle' }
  | { status: 'loading'; done: number; total: number; phase: 'download' | 'initialize' }
  | { status: 'ready'; info: LoadInfo }
  | { status: 'failed'; message: string };

type ManifestState = { status: 'loading' } | { status: 'ready'; manifest: ModelManifest } | { status: 'failed'; message: string };

interface NeuralStore {
  manifest: ManifestState;
  models: Record<string, ModelLoad>;
  /** First measured download of the runtime binary in this page. */
  runtime: LoadInfo['runtimeTransfer'];
  runtimeVersion: string | null;
  /** The visitor agreed to downloads on this page despite Save-Data. */
  downloadsAllowed: boolean;
}

export const useNeural = create<NeuralStore>(() => ({ manifest: { status: 'loading' }, models: {}, runtime: null, runtimeVersion: null, downloadsAllowed: false }));

const setModel = (id: string, s: ModelLoad) => useNeural.setState((st) => ({ models: { ...st.models, [id]: s } }));

let manifestPromise: Promise<ModelManifest> | null = null;

/** Fetch and validate the registry once per page. */
export function loadManifest(): Promise<ModelManifest> {
  manifestPromise ??= (async () => {
    try {
      const res = await fetch('/models/manifest.json', { cache: 'no-cache' });
      if (!res.ok) throw new Error(`The model registry could not be downloaded (HTTP ${res.status}).`);
      const parsed = ModelManifestSchema.safeParse(await res.json());
      if (!parsed.success) throw new Error('The model registry is malformed, so no model was loaded.');
      useNeural.setState({ manifest: { status: 'ready', manifest: parsed.data } });
      return parsed.data;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      useNeural.setState({ manifest: { status: 'failed', message } });
      manifestPromise = null;
      throw err;
    }
  })();
  return manifestPromise;
}

export function useManifest(): ManifestState {
  useEffect(() => {
    loadManifest().catch(() => {});
  }, []);
  return useNeural((s) => s.manifest);
}

const inflight = new Map<string, Promise<LoadInfo>>();

/** Make sure a model is open in the worker (downloading and verifying it the first time). */
export function ensureModel(entry: ModelEntry): Promise<LoadInfo> {
  const running = inflight.get(entry.id);
  if (running) return running;
  const first = useNeural.getState().models[entry.id]?.status !== 'ready';
  if (first) setModel(entry.id, { status: 'loading', done: 0, total: entry.bytes, phase: 'download' });
  const p = neural()
    .request('load', { entry }, { onProgress: (pr) => first && setModel(entry.id, { status: 'loading', done: pr.done, total: pr.total ?? entry.bytes, phase: pr.label === 'initialize' ? 'initialize' : 'download' }) })
    .then((info) => {
      setModel(entry.id, { status: 'ready', info });
      const st = useNeural.getState();
      if (!st.runtime && info.runtimeTransfer) useNeural.setState({ runtime: info.runtimeTransfer });
      if (!st.runtimeVersion) useNeural.setState({ runtimeVersion: info.runtime });
      return info;
    })
    .catch((err: unknown) => {
      setModel(entry.id, { status: 'failed', message: err instanceof Error ? err.message : String(err) });
      throw err;
    })
    .finally(() => inflight.delete(entry.id));
  inflight.set(entry.id, p);
  return p;
}

const IDLE: ModelLoad = { status: 'idle' };
export const useModelLoad = (id: string): ModelLoad => useNeural((s) => s.models[id] ?? IDLE);

/** The visitor asked the browser to save data: load nothing until asked. */
export function prefersSaveData(): boolean {
  if (typeof navigator === 'undefined') return false;
  const c = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return c?.saveData === true;
}

/** One opt-in for the whole page: once the visitor agrees, every section may download. */
export function allowDownloads(): void {
  useNeural.setState({ downloadsAllowed: true });
}

/** Whether a section may download the runtime and models without asking first. */
export function useDownloadsAllowed(): boolean {
  const allowed = useNeural((s) => s.downloadsAllowed);
  return allowed || !prefersSaveData();
}
