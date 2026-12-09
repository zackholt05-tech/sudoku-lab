/**
 * Neural worker handlers. Loaded sessions stay in this worker, keyed by
 * model id, until released.
 *
 * - `load`: download (with progress), verify and open a model;
 * - `infer`: one forward pass on a board, every exported output;
 * - `greedy`: greedy masked decoding with the model in the loop;
 * - `search`: exact MRV + forward-checking search with ascending, LCV or
 *   model value order (the model order needs a loaded model);
 * - `release`: free a session.
 *
 * Boards are checked before inference: a conflict or an empty cell with no
 * candidates is rejected rather than passed to the model.
 */

import { decodeBoard } from '@/domain/sudoku/core';
import { checkInput, greedyDecode } from '@/ml/decode';
import { ModelEntrySchema, type ModelEntry, primaryOutput } from '@/ml/manifest';
import { type LoadedModel, type OutputTensor, RUNTIME_BACKEND, createSession, fetchModel, runModel, runtimeVersion } from '@/ml/runtime';
import { type SearchBudget, type ValueOrder, guidedSearch } from '@/ml/search';
import type { HandlerContext } from './protocol';

const sessions = new Map<string, LoadedModel>();

export interface LoadInfo {
  id: string;
  /** Milliseconds to download and verify (0 when already loaded). */
  fetchMs: number;
  initMs: number;
  runtime: string;
  backend: string;
  /** The runtime binary's download as this worker's resource timing saw it (null if not exposed). */
  runtimeTransfer: { encodedBytes: number; decodedBytes: number; fromCache: boolean } | null;
}

/** Resource timing for the ONNX Runtime .wasm (sizes are 0 where the browser does not expose them). */
function runtimeTransfer(): LoadInfo['runtimeTransfer'] {
  const e = performance.getEntriesByType('resource').find((r) => /ort-wasm[^/]*\.wasm/.test(r.name)) as PerformanceResourceTiming | undefined;
  if (!e || !e.decodedBodySize) return null;
  return { encodedBytes: e.encodedBodySize, decodedBytes: e.decodedBodySize, fromCache: e.transferSize === 0 };
}

function loaded(id: string): LoadedModel {
  const m = sessions.get(id);
  if (!m) throw new Error(`Model ${id} is not loaded.`);
  return m;
}

function board(givens: string) {
  const b = decodeBoard(givens);
  const check = checkInput(b);
  if (!check.ok) throw new Error(check.message);
  return b;
}

export const neuralHandlers = {
  async load(payload: { entry: ModelEntry }, ctx: HandlerContext): Promise<LoadInfo> {
    const entry = ModelEntrySchema.parse(payload.entry);
    const have = sessions.get(entry.id);
    if (have && have.entry.sha256 === entry.sha256)
      return { id: entry.id, fetchMs: 0, initMs: have.initMs, runtime: runtimeVersion(), backend: RUNTIME_BACKEND, runtimeTransfer: runtimeTransfer() };
    const t0 = performance.now();
    const bytes = await fetchModel(entry, (done, total) => ctx.progress({ done, total, label: 'download' }));
    const fetchMs = performance.now() - t0;
    ctx.progress({ done: entry.bytes, total: entry.bytes, label: 'initialize' });
    const model = await createSession(entry, bytes);
    await have?.session.release();
    sessions.set(entry.id, model);
    return { id: entry.id, fetchMs, initMs: model.initMs, runtime: runtimeVersion(), backend: RUNTIME_BACKEND, runtimeTransfer: runtimeTransfer() };
  },

  async infer(payload: { id: string; givens: string }): Promise<{ outputs: Record<string, OutputTensor>; ms: number }> {
    const model = loaded(payload.id);
    const b = board(payload.givens);
    const t0 = performance.now();
    const outputs = await runModel(model, b);
    return { outputs, ms: performance.now() - t0 };
  },

  async greedy(payload: { id: string; givens: string }, ctx: HandlerContext) {
    const model = loaded(payload.id);
    const out = primaryOutput(model.entry);
    return greedyDecode(board(payload.givens), async (b) => (await runModel(model, b))[out].data, { cancelled: ctx.cancelled });
  },

  async search(payload: { id: string | null; givens: string; order: ValueOrder; budget: SearchBudget }, ctx: HandlerContext) {
    const b = board(payload.givens);
    const model = payload.order === 'model' && payload.id ? loaded(payload.id) : null;
    const out = model ? primaryOutput(model.entry) : '';
    return guidedSearch(b, payload.order, {
      budget: payload.budget,
      cancelled: ctx.cancelled,
      scorer: model ? async (state) => (await runModel(model, state))[out].data : undefined,
    });
  },

  async release(payload: { id: string }): Promise<boolean> {
    const m = sessions.get(payload.id);
    if (!m) return false;
    sessions.delete(payload.id);
    await m.session.release();
    return true;
  },
};

export type NeuralHandlers = typeof neuralHandlers;
