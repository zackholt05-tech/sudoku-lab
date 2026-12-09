/**
 * Neural worker client (one per page, created on first use). The handler
 * types are imported as types only, and the inline fallback loads the
 * handlers on demand, so ONNX Runtime never enters the page bundle. A
 * search that ignores a cancel for 1.5 s is terminated and respawned
 * (which also frees its sessions).
 */
import { WorkerClient } from './client';
import type { NeuralHandlers } from './neural-handlers';

let client: WorkerClient<NeuralHandlers> | null = null;

const lazy =
  <K extends keyof NeuralHandlers>(kind: K) =>
  async (...args: Parameters<NeuralHandlers[K]>) => {
    const { neuralHandlers } = await import('./neural-handlers');
    return (neuralHandlers[kind] as (...a: Parameters<NeuralHandlers[K]>) => ReturnType<NeuralHandlers[K]>)(...args);
  };

const inline = { load: lazy('load'), infer: lazy('infer'), greedy: lazy('greedy'), search: lazy('search'), release: lazy('release') } as unknown as NeuralHandlers;

export function neural(): WorkerClient<NeuralHandlers> {
  client ??= new WorkerClient<NeuralHandlers>(
    typeof Worker === 'undefined' ? null : () => new Worker(new URL('./neural.worker.ts', import.meta.url), { type: 'module', name: 'neural' }),
    inline,
    1500,
  );
  return client;
}
