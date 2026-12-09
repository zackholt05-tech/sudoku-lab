/// <reference lib="webworker" />
/**
 * Engine worker entry: generation, hints, analysis and import assessment run
 * here so the board stays responsive.
 */
import { serveHandlers } from './protocol';
import { engineHandlers } from './engine-handlers';

serveHandlers(self as unknown as DedicatedWorkerGlobalScope, engineHandlers);
