/**
 * Laboratory worker client (one per page, created lazily). Experiments yield
 * every few milliseconds; a benchmark run is synchronous until it finishes,
 * so a worker that ignores a cancel for 1.5 s is terminated and respawned.
 */
import { WorkerClient } from './client';
import { type LabHandlers, labHandlers } from './lab-handlers';

let client: WorkerClient<LabHandlers> | null = null;

export function lab(): WorkerClient<LabHandlers> {
  client ??= new WorkerClient<LabHandlers>(
    typeof Worker === 'undefined' ? null : () => new Worker(new URL('./lab.worker.ts', import.meta.url), { type: 'module', name: 'laboratory' }),
    labHandlers,
    1500,
  );
  return client;
}
