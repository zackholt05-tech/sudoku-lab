/**
 * Shared engine worker client (one worker per page, created lazily).
 */
import { WorkerClient } from './client';
import { type EngineHandlers, engineHandlers } from './engine-handlers';

let client: WorkerClient<EngineHandlers> | null = null;

export function engine(): WorkerClient<EngineHandlers> {
  client ??= new WorkerClient<EngineHandlers>(
    typeof Worker === 'undefined' ? null : () => new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module', name: 'engine' }),
    engineHandlers,
  );
  return client;
}
