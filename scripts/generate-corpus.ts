/**
 * Generate a research corpus (format corpus-1) from a JSON config.
 *
 * Usage: npx tsx scripts/generate-corpus.ts research/config/corpus-launch-1.json [--out <dir>]
 *
 * Writes research/data/<id>/corpus.jsonl (git-ignored; reproducible from the
 * config) and research/manifests/<id>.json (committed): the config, versions,
 * achieved counts and distributions, and SHA-256 hashes of the corpus file and
 * of its split assignment. The manifest holds no timestamps or machine details,
 * so regenerating on any machine must reproduce it byte for byte. With --out,
 * both files go to that directory instead (used for small test fixtures).
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CORPUS_VERSIONS, type CorpusConfig, generateCorpus, splitLines } from '../src/domain/generator/corpus';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const configPath = process.argv[2];
if (!configPath) {
  console.error('Usage: npx tsx scripts/generate-corpus.ts <config.json>');
  process.exit(2);
}
const config = JSON.parse(readFileSync(configPath, 'utf8')) as CorpusConfig;
if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(config.id)) throw new Error(`Bad corpus id: ${config.id}`);

const t0 = performance.now();
const { records, stats } = generateCorpus(config, (stage, done, total) => {
  process.stdout.write(`\r${stage}: ${done}/${total}   `);
});
process.stdout.write('\n');

const jsonl = records.map((r) => JSON.stringify(r)).join('\n') + '\n';
const sha = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
const outArg = process.argv.indexOf('--out');
const outDir = outArg > 0 ? process.argv[outArg + 1] : null;
const dataDir = outDir ?? join(root, 'research', 'data', config.id);
const manifestDir = outDir ?? join(root, 'research', 'manifests');
mkdirSync(dataDir, { recursive: true });
writeFileSync(join(dataDir, 'corpus.jsonl'), jsonl);

const manifest = {
  id: config.id,
  versions: CORPUS_VERSIONS,
  config,
  file: 'corpus.jsonl',
  records: records.length,
  sha256: sha(jsonl),
  splitHash: sha(splitLines(records)),
  stats,
};
writeFileSync(join(manifestDir, `${config.id}.json`), JSON.stringify(manifest, null, 2) + '\n');
console.log(`${records.length} records in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
console.log(JSON.stringify(stats.bySplit));
console.log(`sha256 ${manifest.sha256}\nsplit  ${manifest.splitHash}`);
