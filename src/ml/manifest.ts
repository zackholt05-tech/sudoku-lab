/**
 * The published model registry (public/models/manifest.json), written by the
 * research import step (research/src/sudoku_research/import_outputs.py).
 * The browser validates it before listing or loading any model; a model is
 * only run after its bytes match the recorded SHA-256.
 */
import { z } from 'zod';
import { FEATURE_SCHEMAS } from './features';

export const MODEL_FAMILIES = ['mlp', 'cnn', 'gnn', 'rrn', 'transformer', 'policy'] as const;
export type ModelFamily = (typeof MODEL_FAMILIES)[number];

export const OUTPUT_SCHEMAS = [
  '81x9-logits-v1',
  'rounds-81x9-logits-v1',
  'layers-heads-81x81-attention-v1',
  '81x9-action-logits-v1',
  'scalar-value-v1',
] as const;
export type OutputSchema = (typeof OUTPUT_SCHEMAS)[number];

const OutputSpec = z.object({
  name: z.string().min(1),
  schema: z.enum(OUTPUT_SCHEMAS),
  shape: z.array(z.number().int().positive()),
});

const Interval = z.object({ value: z.number().nullable(), lo: z.number().nullable().optional(), hi: z.number().nullable().optional() }).passthrough();

export const ModelEntrySchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/),
  family: z.enum(MODEL_FAMILIES),
  title: z.string(),
  version: z.string(),
  status: z.enum(['released', 'experimental', 'test-fixture']),
  description: z.string(),
  artifact: z.string().regex(/^\/[A-Za-z0-9._/-]+\.onnx$/),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  bytes: z.number().int().positive(),
  compressedBytes: z.number().int().positive(),
  inputSchema: z.enum(FEATURE_SCHEMAS as [string, ...string[]]),
  inputShape: z.tuple([z.literal(1), z.literal(81), z.number().int().positive()]),
  outputs: z.array(OutputSpec).min(1),
  parameters: z.number().int().positive(),
  architecture: z.record(z.string(), z.unknown()),
  architectureConfig: z.string(),
  datasetVersion: z.string(),
  datasetSha256: z.string().regex(/^[0-9a-f]{64}$/),
  splitHash: z.string().regex(/^[0-9a-f]{64}$/),
  trainPuzzles: z.number().int().nonnegative(),
  training: z
    .object({
      plan: z.string(),
      seed: z.number().int(),
      seedsTrained: z.array(z.number().int()),
      selection: z.object({ metric: z.string(), value: z.number() }).passthrough(),
      trainSeconds: z.number(),
      environment: z.record(z.string(), z.unknown()),
    })
    .passthrough(),
  evaluation: z.string(),
  license: z.string(),
  provenance: z.object({ revision: z.string(), sourceSha256: z.string(), trainedAt: z.string() }),
});
export type ModelEntry = z.infer<typeof ModelEntrySchema>;

export const ModelManifestSchema = z.object({
  schemaVersion: z.literal(1),
  plan: z.string(),
  models: z.array(ModelEntrySchema),
});
export type ModelManifest = z.infer<typeof ModelManifestSchema>;

export { Interval as IntervalSchema };

/** The primary per-cell output of a model: `logits` for supervised models, `action_logits` for the policy. */
export function primaryOutput(entry: ModelEntry): string {
  return entry.outputs[0].name;
}

export function hasOutput(entry: ModelEntry, schema: OutputSchema): boolean {
  return entry.outputs.some((o) => o.schema === schema);
}
