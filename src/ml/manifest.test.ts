import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ModelManifestSchema, primaryOutput } from './manifest';

const fixture = JSON.parse(readFileSync('tests/fixtures/models/manifest.json', 'utf8'));

describe('model manifest', () => {
  it('accepts the manifest the research import step writes', () => {
    const m = ModelManifestSchema.parse(fixture);
    expect(m.models.map((e) => e.family).sort()).toEqual(['cnn', 'gnn', 'mlp', 'policy', 'rrn', 'transformer']);
    expect(primaryOutput(m.models.find((e) => e.family === 'policy')!)).toBe('action_logits');
  });

  it('rejects artifacts outside a plain path and malformed hashes', () => {
    const bad = structuredClone(fixture);
    bad.models[0].artifact = 'https://example.com/x.onnx';
    expect(ModelManifestSchema.safeParse(bad).success).toBe(false);
    const bad2 = structuredClone(fixture);
    bad2.models[0].sha256 = 'abc';
    expect(ModelManifestSchema.safeParse(bad2).success).toBe(false);
  });
});
