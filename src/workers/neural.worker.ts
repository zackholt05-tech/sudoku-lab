/// <reference lib="webworker" />
/**
 * Neural worker entry: ONNX Runtime Web and every model session live here,
 * so inference, greedy decoding and guided search never block the page.
 */
import { serveHandlers } from './protocol';
import { neuralHandlers } from './neural-handlers';

serveHandlers(self as unknown as DedicatedWorkerGlobalScope, neuralHandlers);
