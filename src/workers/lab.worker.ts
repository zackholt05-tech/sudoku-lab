/// <reference lib="webworker" />
/**
 * Laboratory worker entry: solver experiments and benchmarks run here, apart
 * from the engine and analysis workers, so a long search never delays play.
 */
import { serveHandlers } from './protocol';
import { labHandlers } from './lab-handlers';

serveHandlers(self as unknown as DedicatedWorkerGlobalScope, labHandlers);
