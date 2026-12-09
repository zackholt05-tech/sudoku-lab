/**
 * Shared setup for the Node evaluations of the released models: the
 * manifest, the launch corpus (checked against the manifest's SHA-256) and
 * one onnxruntime-web session per released model, run exactly as the
 * browser runs them (WebAssembly, one thread, the app's feature encoder).
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { cpus, platform, release } from 'node:os';
import { join } from 'node:path';
import * as ort from 'onnxruntime-web';
import type { Board } from '../src/domain/sudoku/core';
import { type FeatureSchema, encodeCells } from '../src/ml/features';
import { type ModelEntry, type ModelManifest, ModelManifestSchema, primaryOutput } from '../src/ml/manifest';

ort.env.wasm.numThreads = 1;

export interface CorpusRecord {
  id: string;
  givens: string;
  solution: string;
  clues: number;
  label: string;
  split: string;
}

export function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : fallback;
}

export function git(args: string[]): string {
  try {
    return execFileSync('git', args, { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

export function loadManifest(modelsDir: string): ModelManifest {
  return ModelManifestSchema.parse(JSON.parse(readFileSync(join(modelsDir, 'manifest.json'), 'utf8')));
}

/** Read the corpus and refuse to run if it is not the one the models were trained on. */
export function loadCorpus(path: string, manifest: ModelManifest): { records: CorpusRecord[]; sha256: string } {
  const raw = readFileSync(path);
  const sha256 = createHash('sha256').update(raw).digest('hex');
  const expected = manifest.models[0].datasetSha256;
  if (sha256 !== expected) throw new Error(`corpus sha256 ${sha256} differs from the manifest's ${expected}`);
  const records = raw
    .toString('utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l) as CorpusRecord);
  return { records, sha256 };
}

export interface NodeModel {
  entry: ModelEntry;
  /** The primary output (81 × 9 logits) for a board. */
  logits: (board: Board) => Promise<Float32Array>;
}

/** One session per released model, in manifest order. */
export async function loadReleased(manifest: ModelManifest, modelsDir: string): Promise<NodeModel[]> {
  const out: NodeModel[] = [];
  for (const entry of manifest.models.filter((m) => m.status === 'released')) {
    const session = await ort.InferenceSession.create(readFileSync(join(modelsDir, entry.artifact.replace(/^\/models\//, ''))), { executionProviders: ['wasm'] });
    const name = primaryOutput(entry);
    out.push({
      entry,
      logits: async (board) => (await session.run({ cells: new ort.Tensor('float32', encodeCells(board, entry.inputSchema as FeatureSchema), entry.inputShape) }))[name].data as Float32Array,
    });
  }
  return out;
}

export function environment(paths: string[]): Record<string, string> {
  const dirty = git(['status', '--porcelain', '--', ...paths]) !== '';
  return {
    runtime: `onnxruntime-web ${ort.env.versions.web} (WebAssembly, 1 thread) under Node ${process.version}`,
    platform: `${platform()} ${release()}`,
    cpu: cpus()[0]?.model ?? 'unknown',
    revision: `${git(['rev-parse', '--short', 'HEAD'])}${dirty ? ' with uncommitted changes' : ''}`,
    measuredAt: new Date().toISOString(),
  };
}
