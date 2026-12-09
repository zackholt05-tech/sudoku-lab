/**
 * Worker protocol shared by the engine, lab and neural workers.
 *
 * Every request carries an id, a kind, a protocol version and a payload.
 * Workers answer with zero or more progress/trace messages and exactly one
 * terminal message (result, error or cancel-ack). Clients drop responses for
 * ids they no longer track, so stale results never reach the UI.
 *
 * Two ways to end a request early:
 * - cancel (`__cancel`): the caller no longer wants the answer; the worker
 *   acknowledges and any result is dropped.
 * - stop (`__stop`): the caller wants whatever the handler has so far (a
 *   partial solver trace, the benchmark runs completed). Handlers that poll
 *   `stopRequested()` return a result as usual; others are unaffected.
 */

export const PROTOCOL_VERSION = 1;

export interface WorkerRequest {
  id: number;
  kind: string;
  version: typeof PROTOCOL_VERSION;
  payload: unknown;
}

export interface CancelMessage {
  id: number;
  kind: '__cancel' | '__stop';
}

export interface Progress {
  done: number;
  total?: number;
  label?: string;
}

export type WorkerResponse =
  | { id: number; type: 'progress'; progress: Progress }
  | { id: number; type: 'trace'; trace: unknown }
  | { id: number; type: 'result'; result: unknown }
  | { id: number; type: 'error'; error: string }
  | { id: number; type: 'cancel-ack' };

export interface HandlerContext {
  progress(p: Progress): void;
  trace(t: unknown): void;
  /** True once the client asked to cancel; long handlers poll this. */
  cancelled(): boolean;
  /** True once the client asked the handler to finish early and return what it has. */
  stopRequested(): boolean;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Handler = (payload: any, ctx: HandlerContext) => unknown;
export type HandlerMap = Record<string, Handler>;

export class CancelledError extends Error {
  constructor() {
    super('Cancelled');
    this.name = 'CancelledError';
  }
}

/** Install a handler map as the message loop of a dedicated worker. */
export function serveHandlers(scope: { onmessage: ((ev: MessageEvent) => void) | null; postMessage(m: unknown): void }, handlers: HandlerMap): void {
  const cancelled = new Set<number>();
  const stopped = new Set<number>();
  scope.onmessage = (ev: MessageEvent<WorkerRequest | CancelMessage>) => {
    const msg = ev.data;
    if (msg.kind === '__cancel') {
      cancelled.add(msg.id);
      return;
    }
    if (msg.kind === '__stop') {
      stopped.add(msg.id);
      return;
    }
    const req = msg as WorkerRequest;
    const post = (m: WorkerResponse) => scope.postMessage(m);
    if (req.version !== PROTOCOL_VERSION) {
      post({ id: req.id, type: 'error', error: `Unsupported protocol version ${String(req.version)}.` });
      return;
    }
    const handler = handlers[req.kind];
    if (!handler) {
      post({ id: req.id, type: 'error', error: `Unknown request kind "${req.kind}".` });
      return;
    }
    const ctx: HandlerContext = {
      progress: (progress) => post({ id: req.id, type: 'progress', progress }),
      trace: (trace) => post({ id: req.id, type: 'trace', trace }),
      cancelled: () => cancelled.has(req.id),
      stopRequested: () => stopped.has(req.id),
    };
    Promise.resolve()
      .then(() => handler(req.payload, ctx))
      .then(
        (result) => post(cancelled.has(req.id) ? { id: req.id, type: 'cancel-ack' } : { id: req.id, type: 'result', result }),
        (err: unknown) =>
          post(
            err instanceof CancelledError || cancelled.has(req.id)
              ? { id: req.id, type: 'cancel-ack' }
              : { id: req.id, type: 'error', error: err instanceof Error ? err.message : String(err) },
          ),
      )
      .finally(() => {
        cancelled.delete(req.id);
        stopped.delete(req.id);
      });
  };
}
