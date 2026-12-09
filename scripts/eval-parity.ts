/**
 * Browser-decode parity: one-shot masked predictions of every released model
 * on a whole cohort of the launch corpus, decoded by the app's TypeScript
 * code under onnxruntime-web, compared with the Python evaluation of the
 * same cohort (public/models/results/<plan>.json). Cell accuracy is pooled
 * over unresolved cells, as in Python; exact match counts puzzles whose
 * every unresolved cell is right.
 *
 * Each run handles one cohort and merges it into
 * public/models/results/parity-<plan>.json, so no run takes long.
 *
 * Usage: npx tsx scripts/eval-parity.ts --cohort test
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodeBoard } from '../src/domain/sudoku/core';
import { decode } from '../src/ml/decode';
import { arg, environment, loadCorpus, loadManifest, loadReleased } from './neural-node';

const cohort = arg('--cohort', 'test');
const modelsDir = arg('--models', 'public/models');

async function main(): Promise<void> {
  const manifest = loadManifest(modelsDir);
  const { records, sha256 } = loadCorpus(arg('--corpus', 'research/data/launch-1/corpus.jsonl'), manifest);
  const python = JSON.parse(readFileSync(join(modelsDir, 'results', `${manifest.plan}.json`), 'utf8'));
  const models = await loadReleased(manifest, modelsDir);
  const puzzles = records.filter((r) => r.split === cohort);
  if (!puzzles.length) throw new Error(`no puzzles in cohort ${cohort}`);
  const t0 = performance.now();
  const results: Record<string, unknown> = {};
  for (const m of models) {
    let correct = 0;
    let empty = 0;
    let exact = 0;
    for (const rec of puzzles) {
      const givens = decodeBoard(rec.givens);
      const solution = decodeBoard(rec.solution);
      const d = decode(givens, await m.logits(givens), 'masked');
      let all = true;
      for (let i = 0; i < 81; i++) {
        if (givens[i]) continue;
        empty++;
        if (d.board[i] === solution[i]) correct++;
        else all = false;
      }
      if (all) exact++;
    }
    const py = python.models[m.entry.id].cohorts[cohort];
    results[m.entry.id] = {
      browser: { cellAccuracy: correct / empty, correctCells: correct, unresolvedCells: empty, exactMatch: exact / puzzles.length, exactPuzzles: exact },
      python: { cellAccuracy: py.cellAccuracyMasked.value, exactMatch: py.exactMatchMasked.value, exactPuzzles: py.exactMatchMasked.k, puzzles: py.puzzles },
      cellAccuracyDifference: correct / empty - py.cellAccuracyMasked.value,
    };
    console.log(`${m.entry.id}: browser ${(correct / empty).toFixed(4)} python ${py.cellAccuracyMasked.value.toFixed(4)}; exact ${exact} vs ${py.exactMatchMasked.k} (${((performance.now() - t0) / 1000).toFixed(0)} s)`);
  }
  const file = join(modelsDir, 'results', `parity-${manifest.plan}.json`);
  const prev = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { cohorts: {} };
  const out = {
    format: 'parity-results-1',
    plan: manifest.plan,
    method: 'One-shot masked argmax (first maximum on ties) of every released model, decoded by src/ml/decode.ts, on every puzzle of the cohort; compared with the Python evaluation of the same puzzles (PyTorch on the training GPU).',
    corpus: { id: manifest.models[0].datasetVersion, sha256 },
    cohorts: { ...prev.cohorts, [cohort]: { puzzles: puzzles.length, environment: environment(['src/ml', 'scripts']), models: results } },
  };
  writeFileSync(file, `${JSON.stringify(out, null, 1)}\n`);
  console.log(`wrote ${file} in ${((performance.now() - t0) / 1000).toFixed(0)} s`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
