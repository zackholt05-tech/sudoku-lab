/// <reference lib="webworker" />
/**
 * Analysis worker entry: Review's retrospective analysis and Information's
 * candidate measures, kept apart from the engine worker so a long analysis
 * never delays hints or generation.
 */
import { serveHandlers } from './protocol';
import { analysisHandlers } from './analysis-handlers';

serveHandlers(self as unknown as DedicatedWorkerGlobalScope, analysisHandlers);
