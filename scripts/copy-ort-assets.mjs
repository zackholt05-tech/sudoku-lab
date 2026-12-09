/**
 * Copies the ONNX Runtime Web WebAssembly runtime into public/ort/ so the
 * neural worker can load it from the same origin. The files are build
 * artifacts (about 15 MB) and are git-ignored; this runs before dev and build.
 */
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'node_modules', 'onnxruntime-web', 'dist');
const dest = join(root, 'public', 'ort');
const files = ['ort-wasm-simd-threaded.wasm', 'ort-wasm-simd-threaded.mjs'];

mkdirSync(dest, { recursive: true });
for (const f of files) {
  const from = join(src, f);
  if (!existsSync(from)) {
    console.error(`copy-ort-assets: missing ${from}; reinstall dependencies.`);
    process.exit(1);
  }
  const to = join(dest, f);
  if (!existsSync(to) || statSync(to).size !== statSync(from).size) copyFileSync(from, to);
}
console.log(`copy-ort-assets: ${files.length} files ready in public/ort/`);
