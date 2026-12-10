// Copies the ONNX Runtime WebAssembly files into public/ort so they are served
// (and cached for offline use) next to the app. Runs before dev and build.
import fs from 'node:fs';
import path from 'node:path';

const src = path.resolve('node_modules/onnxruntime-web/dist');
const dst = path.resolve('public/ort');
fs.mkdirSync(dst, { recursive: true });
for (const f of ['ort-wasm-simd-threaded.wasm', 'ort-wasm-simd-threaded.mjs']) {
  fs.copyFileSync(path.join(src, f), path.join(dst, f));
}
console.log('onnxruntime wasm copied to public/ort');
