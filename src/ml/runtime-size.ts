/**
 * Size of ONNX Runtime Web's WebAssembly binary (onnxruntime-web 1.31.1,
 * ort-wasm-simd-threaded.wasm), the bulk of the Neural Lab's first
 * download. Pinned here so the page can label the download before it
 * starts; runtime-size.test.ts fails if the installed file differs. The
 * transferred size depends on the server's compression (`gzip -6` is
 * shown); the page reports the measured transfer once
 * the runtime has loaded.
 */
export const ORT_WASM_FILE = 'ort-wasm-simd-threaded.wasm';
export const ORT_WASM_BYTES = 14_848_852;
export const ORT_WASM_GZIP_BYTES = 3_809_564;
