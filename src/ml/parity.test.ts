import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

describe('browser runtime parity', () => {
  it('fixture models give PyTorch outputs in onnxruntime-web with TypeScript features', () => {
    const out = execFileSync('npx', ['tsx', 'scripts/verify-models.ts', '--models', 'tests/fixtures/models', '--parity', 'tests/fixtures/models/parity'], {
      encoding: 'utf8',
    });
    expect(out).toMatch(/all 6 models match their parity fixtures/);
  });
});
