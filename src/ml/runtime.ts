/**
 * ONNX Runtime Web, as the neural worker uses it. Only the worker imports
 * this file, so Play and the other modules never download the runtime.
 *
 * - WebAssembly CPU backend, one thread: multi-threading needs cross-origin
 *   isolation, which this static site does not require.
 * - The runtime's .wasm is emitted by the bundler with a content hash
 *   (found through import.meta.url), so it is cached until it changes.
 * - A model is fetched, its byte count and SHA-256 are checked against the
 *   manifest, and only then is a session created. Input and output names
 *   and shapes are checked against the manifest too.
 */

import * as ort from 'onnxruntime-web/wasm';
import type { Board } from '@/domain/sudoku/core';
import { type FeatureSchema, encodeCells } from './features';
import type { ModelEntry } from './manifest';

export const RUNTIME_BACKEND = 'wasm (CPU, 1 thread)';

let configured = false;
function configure(): void {
  if (configured) return;
  ort.env.wasm.numThreads = 1;
  configured = true;
}

export function runtimeVersion(): string {
  return `onnxruntime-web ${ort.env.versions.web ?? ort.env.versions.common}`;
}

/** The model file could not be downloaded, or it differs from the manifest. */
export class ModelUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ModelUnavailableError';
  }
}

const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');

/** Download a model and check its size and SHA-256 against the manifest. */
export async function fetchModel(entry: ModelEntry, onProgress?: (loaded: number, total: number) => void): Promise<Uint8Array> {
  let res: Response;
  try {
    res = await fetch(entry.artifact);
  } catch {
    throw new ModelUnavailableError('The model file could not be downloaded. Check the connection and try again.');
  }
  if (!res.ok) throw new ModelUnavailableError(`The model file could not be downloaded (HTTP ${res.status}).`);
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  if (res.body) {
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      loaded += value.length;
      onProgress?.(loaded, entry.bytes);
    }
  } else {
    const b = new Uint8Array(await res.arrayBuffer());
    chunks.push(b);
    loaded = b.length;
    onProgress?.(loaded, entry.bytes);
  }
  const bytes = new Uint8Array(loaded);
  let o = 0;
  for (const c of chunks) {
    bytes.set(c, o);
    o += c.length;
  }
  if (bytes.length !== entry.bytes) throw new ModelUnavailableError(`The downloaded model has ${bytes.length} bytes; the manifest says ${entry.bytes}. It was not run.`);
  const sha = hex(await crypto.subtle.digest('SHA-256', bytes));
  if (sha !== entry.sha256) throw new ModelUnavailableError('The downloaded model does not match its published SHA-256 checksum. It was not run.');
  return bytes;
}

export interface LoadedModel {
  entry: ModelEntry;
  session: ort.InferenceSession;
  initMs: number;
}

export async function createSession(entry: ModelEntry, bytes: Uint8Array): Promise<LoadedModel> {
  configure();
  const t0 = performance.now();
  let session: ort.InferenceSession;
  try {
    session = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  } catch (err) {
    throw new ModelUnavailableError(`The runtime could not open the model: ${err instanceof Error ? err.message : String(err)}`);
  }
  const initMs = performance.now() - t0;
  const outputs = entry.outputs.map((o) => o.name);
  if (session.inputNames.join() !== 'cells' || session.outputNames.join() !== outputs.join()) {
    await session.release();
    throw new ModelUnavailableError(`The model's inputs and outputs (${session.inputNames.join()} → ${session.outputNames.join()}) differ from the manifest.`);
  }
  return { entry, session, initMs };
}

export interface OutputTensor {
  dims: number[];
  data: Float32Array;
}

/** Run a model on a board; returns every output named in the manifest. */
export async function runModel(model: LoadedModel, board: Board): Promise<Record<string, OutputTensor>> {
  const { entry, session } = model;
  const x = encodeCells(board, entry.inputSchema as FeatureSchema);
  const res = await session.run({ cells: new ort.Tensor('float32', x, entry.inputShape) });
  const out: Record<string, OutputTensor> = {};
  for (const spec of entry.outputs) {
    const t = res[spec.name];
    if (!t || t.dims.join() !== spec.shape.join()) throw new Error(`Output ${spec.name} has shape ${t?.dims.join('×')}; expected ${spec.shape.join('×')}.`);
    out[spec.name] = { dims: [...t.dims], data: Float32Array.from(t.data as Float32Array) };
  }
  return out;
}
