import { describe, expect, it } from 'vitest';
import { WorkerClient, isCancelled } from './client';
import { NEW_GAME_MAX_ATTEMPTS, engineHandlers } from './engine-handlers';
import { SEEDED_MAX_ATTEMPTS, seededPuzzle } from '@/domain/generator/daily';
import { generatePuzzle } from '@/domain/generator/generator';
import { type HandlerContext, type HandlerMap, serveHandlers } from './protocol';
import { labHandlers } from './lab-handlers';
import { GOLDEN } from '@/domain/solvers/golden';
import { decodeBoard, encodeBoard } from '@/domain/sudoku/core';

const P = '530070000600195000098000060800060003400803001700020006060000280000419005000080079';

/** In-process Worker stand-in that runs the real message loop. */
class LoopbackWorker {
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onerror: ((ev: ErrorEvent) => void) | null = null;
  terminated = false;
  private scope: { onmessage: ((ev: MessageEvent) => void) | null; postMessage(m: unknown): void };
  constructor(handlers: HandlerMap) {
    this.scope = {
      onmessage: null,
      postMessage: (m) => queueMicrotask(() => !this.terminated && this.onmessage?.({ data: m } as MessageEvent)),
    };
    serveHandlers(this.scope, handlers);
  }
  postMessage(m: unknown) {
    queueMicrotask(() => !this.terminated && this.scope.onmessage?.({ data: m } as MessageEvent));
  }
  terminate() {
    this.terminated = true;
  }
}

function withWorker<H extends HandlerMap>(handlers: H) {
  const g = globalThis as { Worker?: unknown };
  const had = 'Worker' in g;
  g.Worker = LoopbackWorker;
  const spawned: LoopbackWorker[] = [];
  const client = new WorkerClient<H>(() => {
    const w = new LoopbackWorker(handlers);
    spawned.push(w);
    return w as unknown as Worker;
  }, handlers, 30);
  return {
    client,
    spawned,
    restore: () => {
      if (!had) delete g.Worker;
    },
  };
}

describe('engine handlers', () => {
  it('returns a placement hint chain', () => {
    const h = engineHandlers.hint({ values: P });
    expect(h.kind).toBe('chain');
  });

  it('assesses imports with precise messages', () => {
    const ok = engineHandlers.assess({ text: P.replace(/0/g, '.') });
    expect(ok.ok && ok.playable).toBe(true);
    expect(ok.ok && ok.record.rating?.label).toBe('easy');
    const multi = engineHandlers.assess({ text: '0'.repeat(81) });
    expect(multi.ok && multi.playable).toBe(false);
    const bad = engineHandlers.assess({ text: 'abc' });
    expect(bad.ok).toBe(false);
    const conflict = engineHandlers.assess({ text: '55' + '0'.repeat(79) });
    expect(conflict.ok && conflict.conflicts).toEqual([0, 1]);
  });

  it('a generated new game is reproduced by its seed (same attempt cap as seeded generation)', () => {
    expect(NEW_GAME_MAX_ATTEMPTS).toBe(SEEDED_MAX_ATTEMPTS);
    // Clock-free: the new-game search (attempt-capped) finds the same puzzle the seeded path returns.
    for (const [target, seed] of [['hard', 3], ['expert', 11]] as const) {
      const g = generatePuzzle({ target, seed, maxAttempts: NEW_GAME_MAX_ATTEMPTS });
      expect(g).not.toBeNull();
      expect(seededPuzzle(target, seed).givens).toBe(g!.record.givens);
    }
  });

  it('produces identical seeded puzzles', () => {
    expect(engineHandlers.seeded({ target: 'medium', seed: 5 }).givens).toBe(engineHandlers.seeded({ target: 'medium', seed: 5 }).givens);
  });

  it('analyzes a board with a wrong digit as not completable', () => {
    const b = decodeBoard(P);
    b[2] = 1; // legal locally, wrong globally
    expect(engineHandlers.analyze({ values: encodeBoard(b) }).completable).toBe(false);
  });
});

describe('worker client', () => {
  const handlers = {
    echo: (p: { v: number }, ctx: { progress(x: { done: number }): void }) => {
      ctx.progress({ done: 1 });
      return p.v * 2;
    },
    slow: async (p: { v: number }, ctx: { cancelled(): boolean }) => {
      for (let i = 0; i < 20; i++) {
        if (ctx.cancelled()) throw new (await import('./protocol')).CancelledError();
        await new Promise((r) => setTimeout(r, 5));
      }
      return p.v;
    },
    hang: () => new Promise(() => {}),
    boom: () => {
      throw new Error('kaput');
    },
  };

  it('delivers results and progress through the real message loop', async () => {
    const { client, restore } = withWorker(handlers);
    const progress: unknown[] = [];
    expect(await client.request('echo', { v: 21 }, { onProgress: (p) => progress.push(p) })).toBe(42);
    expect(progress).toEqual([{ done: 1 }]);
    await expect(client.request('boom', {})).rejects.toThrow('kaput');
    restore();
  });

  it('cancels the previous request on the same channel (stale drop)', async () => {
    const { client, restore } = withWorker(handlers);
    const first = client.request('slow', { v: 1 }, { latest: 'hint' });
    const second = client.request('slow', { v: 2 }, { latest: 'hint' });
    await expect(first).rejects.toSatisfy(isCancelled);
    expect(await second).toBe(2);
    restore();
  });

  it('respawns a worker that ignores cancellation', async () => {
    const { client, spawned, restore } = withWorker(handlers);
    const ctl = new AbortController();
    const p = client.request('hang', {}, { signal: ctl.signal });
    ctl.abort();
    await expect(p).rejects.toSatisfy(isCancelled);
    expect(spawned[0].terminated).toBe(true);
    expect(await client.request('echo', { v: 3 })).toBe(6);
    expect(spawned).toHaveLength(2);
    restore();
  });

  it('runs inline when workers are unavailable', async () => {
    const client = new WorkerClient(null, handlers);
    expect(await client.request('echo', { v: 4 })).toBe(8);
  });

  const stoppable = {
    partial: async (_: unknown, ctx: { stopRequested(): boolean; cancelled(): boolean }) => {
      let n = 0;
      while (!ctx.stopRequested()) {
        if (ctx.cancelled()) throw new (await import('./protocol')).CancelledError();
        n++;
        await new Promise((r) => setTimeout(r, 2));
      }
      return { stopped: true, n };
    },
  };

  it('returns a partial result on stop, while cancel still drops it', async () => {
    for (const make of [() => withWorker(stoppable), () => ({ client: new WorkerClient(null, stoppable), restore: () => {} })]) {
      const { client, restore } = make();
      const stop = new AbortController();
      const p = client.request('partial', {}, { stopSignal: stop.signal });
      await new Promise((r) => setTimeout(r, 15));
      stop.abort();
      const r = await p;
      expect(r.stopped).toBe(true);
      expect(r.n).toBeGreaterThan(0);
      const cancel = new AbortController();
      const q = client.request('partial', {}, { signal: cancel.signal });
      cancel.abort();
      await expect(q).rejects.toSatisfy(isCancelled);
      restore();
    }
  });
});

describe('laboratory handlers', () => {
  const hard = GOLDEN.find((f) => f.id === 'rated-hard')!;
  const config = { algorithmId: 'fc', options: {}, seed: 1, budget: { maxMs: 10_000, maxTraceEvents: 100_000 } };
  const ctx = (over: Partial<HandlerContext> = {}): HandlerContext => ({ progress: () => {}, trace: () => {}, cancelled: () => false, stopRequested: () => false, ...over });

  it('returns a traced, indexed run with its search tree', async () => {
    const r = await labHandlers.solve({ givens: hard.givens, config, trace: true }, ctx());
    expect(r.result.status).toBe('solved');
    expect(r.trace!.recorded).toBeGreaterThan(0);
    expect(r.index!.backtracks.length).toBe(r.result.metrics.backtracks);
    expect(r.tree!.total).toBe(r.result.metrics.nodes);
    const headless = await labHandlers.solve({ givens: hard.givens, config, trace: false }, ctx());
    expect(headless.trace).toBeUndefined();
    expect(headless.result.metrics).toEqual(r.result.metrics);
  });

  it('validates requests at the boundary', async () => {
    await expect(labHandlers.solve({ givens: 'nope', config, trace: true }, ctx())).rejects.toThrow();
    await expect(labHandlers.solve({ givens: hard.givens, config: { ...config, algorithmId: 'magic' }, trace: false }, ctx())).rejects.toThrow('Unknown algorithm');
  });

  it('runs every planned benchmark run and stops early on request', async () => {
    const spec = { puzzles: [{ id: hard.id, label: hard.label, givens: hard.givens }], configs: [config, { ...config, algorithmId: 'dlx' }], warmups: 1, repeats: 2, seed: 5 };
    const full = await labHandlers.benchmark(spec, ctx());
    expect(full.records).toHaveLength(6);
    expect(full.stopped).toBe(false);
    expect(full.records.filter((x) => x.warmup)).toHaveLength(2);
    expect(full.environment.timerResolutionMs).toBeGreaterThan(0);
    let calls = 0;
    const partial = await labHandlers.benchmark(spec, ctx({ stopRequested: () => ++calls > 3 }));
    expect(partial.stopped).toBe(true);
    expect(partial.records).toHaveLength(3);
  });
});
