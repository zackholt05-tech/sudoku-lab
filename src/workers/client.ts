/**
 * Typed client for a protocol worker.
 *
 * - `request` returns a promise for the terminal result, with optional
 *   progress/trace callbacks and an AbortSignal.
 * - `latest` names a channel: a new request on the same channel cancels the
 *   previous one, so only the newest answer is ever delivered.
 * - Cancellation is cooperative first; a worker that does not acknowledge
 *   within `hardCancelMs` (e.g. stuck in a long synchronous loop) is
 *   terminated and transparently respawned.
 * - `stopSignal` asks the handler to finish early and resolve with what it
 *   has. A handler that does not answer within `hardStopMs` is cancelled.
 * - Where Worker is unavailable (tests, very old browsers) the same handlers
 *   run inline on the calling thread.
 */

import {
  CancelledError,
  type HandlerContext,
  type HandlerMap,
  PROTOCOL_VERSION,
  type Progress,
  type WorkerResponse,
} from './protocol';

export interface RequestOptions {
  signal?: AbortSignal;
  /** Aborting this asks for an early, partial result instead of a cancellation. */
  stopSignal?: AbortSignal;
  /** Escalate an unanswered stop to a cancel after this long (default 3000 ms). */
  hardStopMs?: number;
  latest?: string;
  onProgress?: (p: Progress) => void;
  onTrace?: (t: unknown) => void;
}

interface Pending {
  resolve(v: unknown): void;
  reject(e: unknown): void;
  opts: RequestOptions;
  cancelTimer?: ReturnType<typeof setTimeout>;
  stopTimer?: ReturnType<typeof setTimeout>;
  cancelled: boolean;
  stopRequested: boolean;
}

type ResultOf<H> = H extends (...args: never[]) => infer R ? Awaited<R> : never;
type PayloadOf<H> = H extends (payload: infer P, ...rest: never[]) => unknown ? P : never;

export class WorkerClient<H extends HandlerMap> {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private channels = new Map<string, number>();

  constructor(
    private readonly factory: (() => Worker) | null,
    private readonly inline: H,
    private readonly hardCancelMs = 250,
  ) {}

  private ensureWorker(): Worker | null {
    if (this.worker || !this.factory || typeof Worker === 'undefined') return this.worker;
    try {
      this.worker = this.factory();
      this.worker.onmessage = (ev: MessageEvent<WorkerResponse>) => this.onMessage(ev.data);
      this.worker.onerror = (ev) => this.failAll(new Error(ev.message || 'The worker crashed.'));
    } catch {
      this.worker = null;
    }
    return this.worker;
  }

  request<K extends keyof H & string>(kind: K, payload: PayloadOf<H[K]>, opts: RequestOptions = {}): Promise<ResultOf<H[K]>> {
    const id = this.nextId++;
    if (opts.latest) {
      const prev = this.channels.get(opts.latest);
      if (prev !== undefined) this.cancel(prev);
      this.channels.set(opts.latest, id);
    }
    return new Promise<ResultOf<H[K]>>((resolve, reject) => {
      const entry: Pending = { resolve: resolve as (v: unknown) => void, reject, opts, cancelled: false, stopRequested: false };
      this.pending.set(id, entry);
      if (opts.signal) {
        if (opts.signal.aborted) {
          this.pending.delete(id);
          reject(new CancelledError());
          return;
        }
        opts.signal.addEventListener('abort', () => this.cancel(id), { once: true });
      }
      opts.stopSignal?.addEventListener('abort', () => this.stop(id), { once: true });
      const w = this.ensureWorker();
      if (w) w.postMessage({ id, kind, version: PROTOCOL_VERSION, payload });
      else void this.runInline(id, kind, payload);
    });
  }

  private async runInline(id: number, kind: string, payload: unknown): Promise<void> {
    const entry = this.pending.get(id);
    if (!entry) return;
    const ctx: HandlerContext = {
      progress: (p) => this.onMessage({ id, type: 'progress', progress: p }),
      trace: (t) => this.onMessage({ id, type: 'trace', trace: t }),
      cancelled: () => this.pending.get(id)?.cancelled ?? true,
      stopRequested: () => this.pending.get(id)?.stopRequested ?? false,
    };
    try {
      await Promise.resolve();
      const handler = this.inline[kind];
      if (!handler) throw new Error(`Unknown request kind "${kind}".`);
      const result = await handler(payload, ctx);
      this.onMessage(ctx.cancelled() ? { id, type: 'cancel-ack' } : { id, type: 'result', result });
    } catch (err) {
      this.onMessage(
        err instanceof CancelledError ? { id, type: 'cancel-ack' } : { id, type: 'error', error: err instanceof Error ? err.message : String(err) },
      );
    }
  }

  /** Ask a request to finish early with a partial result (falls back to cancel if ignored). */
  stop(id: number): void {
    const entry = this.pending.get(id);
    if (!entry || entry.cancelled || entry.stopRequested) return;
    entry.stopRequested = true;
    this.worker?.postMessage({ id, kind: '__stop' });
    entry.stopTimer = setTimeout(() => this.cancel(id), entry.opts.hardStopMs ?? 3000);
  }

  /** Cancel a request; its promise rejects with CancelledError. */
  cancel(id: number): void {
    const entry = this.pending.get(id);
    if (!entry || entry.cancelled) return;
    entry.cancelled = true;
    if (this.worker) {
      this.worker.postMessage({ id, kind: '__cancel' });
      entry.cancelTimer = setTimeout(() => this.respawn(), this.hardCancelMs);
    }
  }

  private onMessage(m: WorkerResponse): void {
    const entry = this.pending.get(m.id);
    if (!entry) return; // stale: dropped
    switch (m.type) {
      case 'progress':
        if (!entry.cancelled) entry.opts.onProgress?.(m.progress);
        return;
      case 'trace':
        if (!entry.cancelled) entry.opts.onTrace?.(m.trace);
        return;
      default:
        this.settle(m.id, entry, m);
    }
  }

  private settle(id: number, entry: Pending, m: WorkerResponse): void {
    if (entry.cancelTimer) clearTimeout(entry.cancelTimer);
    if (entry.stopTimer) clearTimeout(entry.stopTimer);
    this.pending.delete(id);
    if (entry.opts.latest && this.channels.get(entry.opts.latest) === id) this.channels.delete(entry.opts.latest);
    if (entry.cancelled || m.type === 'cancel-ack') entry.reject(new CancelledError());
    else if (m.type === 'result') entry.resolve(m.result);
    else if (m.type === 'error') entry.reject(new Error(m.error));
  }

  /** Terminate a worker that ignored cancellation; fail its other requests so callers can retry. */
  private respawn(): void {
    const w = this.worker;
    this.worker = null;
    w?.terminate();
    this.failAll(new Error('The background task was restarted.'), true);
  }

  private failAll(err: Error, cancelledAsCancelled = false): void {
    for (const [id, entry] of [...this.pending]) {
      this.settle(id, entry, entry.cancelled && cancelledAsCancelled ? { id, type: 'cancel-ack' } : { id, type: 'error', error: err.message });
    }
  }

  dispose(): void {
    this.failAll(new Error('Disposed.'), true);
    this.worker?.terminate();
    this.worker = null;
  }
}

export const isCancelled = (e: unknown): boolean => e instanceof CancelledError;
