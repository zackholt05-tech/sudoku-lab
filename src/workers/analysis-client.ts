/**
 * Shared analysis worker client (one per page, created lazily).
 */
import { WorkerClient } from './client';
import { type AnalysisHandlers, analysisHandlers } from './analysis-handlers';

let client: WorkerClient<AnalysisHandlers> | null = null;

export function analysis(): WorkerClient<AnalysisHandlers> {
  client ??= new WorkerClient<AnalysisHandlers>(
    typeof Worker === 'undefined' ? null : () => new Worker(new URL('./analysis.worker.ts', import.meta.url), { type: 'module', name: 'analysis' }),
    analysisHandlers,
    // Analysis handlers yield after every state, so cooperative cancel is quick;
    // allow longer before a hard restart (which would fail other requests).
    1500,
  );
  return client;
}
