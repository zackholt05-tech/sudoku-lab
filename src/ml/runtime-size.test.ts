import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { ORT_WASM_BYTES, ORT_WASM_FILE, ORT_WASM_GZIP_BYTES } from './runtime-size';

describe('runtime size label', () => {
  it('matches the installed ONNX Runtime binary', () => {
    const wasm = readFileSync(`node_modules/onnxruntime-web/dist/${ORT_WASM_FILE}`);
    expect(wasm.length).toBe(ORT_WASM_BYTES);
    // Compressors differ by a few kilobytes; the label is rounded to 0.1 MB.
    expect(Math.abs(gzipSync(wasm, { level: 6 }).length / ORT_WASM_GZIP_BYTES - 1)).toBeLessThan(0.02);
  });
});
