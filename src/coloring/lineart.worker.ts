/// <reference lib="webworker" />
// Turns a photo into colouring-page lines with the "Informative Drawings" line-art model
// (MIT, Chan et al. 2022), run on-device with ONNX Runtime Web. Falls back to the simple
// colour-region algorithm if the model can't run.
import * as ort from 'onnxruntime-web/wasm';
import { makeLineArt } from './lineart';

export interface LineArtRequest {
  rgba: Uint8ClampedArray;
  w: number;
  h: number;
}
export interface LineArtResult {
  w: number;
  h: number;
  /** 1 = line, used to keep the paint bucket inside areas. */
  mask: Uint8Array;
  /** 0–255 darkness of the drawn lines, for display. */
  alpha: Uint8Array;
  /** Smoothed photo colours, RGB per pixel, same size. */
  colors: Uint8Array;
}

const base = new URL(import.meta.env.BASE_URL, self.location.origin).href;
ort.env.wasm.wasmPaths = `${base}ort/`;
ort.env.wasm.numThreads = 1; // GitHub Pages can't enable cross-origin isolation for threads

/** The model output is upscaled by this much for smoother lines. */
const UPSCALE = 1.5;
/** Model output below this counts as a line for the paint bucket. */
const FILL_THRESHOLD = 0.82;
/** Model output below this is drawn (lighter strokes fade in). */
const DRAW_THRESHOLD = 0.92;

let session: Promise<ort.InferenceSession> | null = null;

self.onmessage = async (e: MessageEvent<LineArtRequest>) => {
  const { rgba, w, h } = e.data;
  let result: LineArtResult;
  try {
    result = await modelLines(rgba, w, h);
  } catch (err) {
    console.warn('line-art model failed, using fallback', err);
    const mask = makeLineArt(rgba, w, h);
    result = { w, h, mask, alpha: mask.map((v) => v * 255), colors: smoothColors(rgba, w, h, w, h) };
  }
  (self as unknown as Worker).postMessage(result, [result.mask.buffer, result.alpha.buffer, result.colors.buffer]);
};

async function modelLines(rgba: Uint8ClampedArray, w: number, h: number): Promise<LineArtResult> {
  session ??= ort.InferenceSession.create(`${base}models/lineart.onnx`, { executionProviders: ['wasm'] });
  const s = await session;
  const n = w * h;
  const input = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    input[i] = rgba[i * 4] / 255;
    input[n + i] = rgba[i * 4 + 1] / 255;
    input[2 * n + i] = rgba[i * 4 + 2] / 255;
  }
  const out = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, h, w]) });
  const g0 = out[s.outputNames[0]].data as Float32Array;

  const W = Math.round(w * UPSCALE);
  const H = Math.round(h * UPSCALE);
  const g = upscale(g0, w, h, W, H);
  const N = W * H;

  // Drop specks: keep only line strokes of a reasonable size.
  const strokes = new Uint8Array(N);
  for (let i = 0; i < N; i++) strokes[i] = g[i] < DRAW_THRESHOLD ? 1 : 0;
  removeSmall(strokes, W, H, Math.round(0.00006 * N));
  const keep = dilate(strokes, W, H, 1);

  const mask = new Uint8Array(N);
  const alpha = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    if (!keep[i]) continue;
    if (g[i] < FILL_THRESHOLD) mask[i] = 1;
    // Contrast boost: model strokes are pencil-grey, colouring lines should be bold.
    alpha[i] = Math.round(255 * Math.min(1, Math.max(0, (0.93 - g[i]) / 0.45)));
  }
  return { w: W, h: H, mask, alpha, colors: smoothColors(rgba, w, h, W, H) };
}

/** Blur the photo (to ignore texture and noise) and resize it to the page size. */
function smoothColors(rgba: Uint8ClampedArray, w: number, h: number, W: number, H: number): Uint8Array {
  const out = new Uint8Array(W * H * 3);
  const r = Math.max(2, Math.round(Math.max(w, h) / 250));
  for (let c = 0; c < 3; c++) {
    const ch = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) ch[i] = rgba[i * 4 + c];
    for (let pass = 0; pass < 2; pass++) boxBlur(ch, w, h, r);
    const big = upscale(ch, w, h, W, H);
    for (let i = 0; i < W * H; i++) out[i * 3 + c] = big[i];
  }
  return out;
}

function boxBlur(a: Float32Array, w: number, h: number, r: number) {
  const tmp = new Float32Array(Math.max(w, h));
  const win = 2 * r + 1;
  const cl = (v: number, hi: number) => (v < 0 ? 0 : v > hi ? hi : v);
  for (let y = 0; y < h; y++) {
    const o = y * w;
    let s = 0;
    for (let k = -r; k <= r; k++) s += a[o + cl(k, w - 1)];
    for (let x = 0; x < w; x++) {
      tmp[x] = s / win;
      s += a[o + cl(x + r + 1, w - 1)] - a[o + cl(x - r, w - 1)];
    }
    a.set(tmp.subarray(0, w), o);
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += a[cl(k, h - 1) * w + x];
    for (let y = 0; y < h; y++) {
      tmp[y] = s / win;
      s += a[cl(y + r + 1, h - 1) * w + x] - a[cl(y - r, h - 1) * w + x];
    }
    for (let y = 0; y < h; y++) a[y * w + x] = tmp[y];
  }
}

function upscale(src: Float32Array, w: number, h: number, W: number, H: number) {
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const sy = Math.min(h - 1, Math.max(0, ((y + 0.5) * h) / H - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(h - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < W; x++) {
      const sx = Math.min(w - 1, Math.max(0, ((x + 0.5) * w) / W - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(w - 1, x0 + 1);
      const fx = sx - x0;
      out[y * W + x] =
        src[y0 * w + x0] * (1 - fx) * (1 - fy) +
        src[y0 * w + x1] * fx * (1 - fy) +
        src[y1 * w + x0] * (1 - fx) * fy +
        src[y1 * w + x1] * fx * fy;
    }
  }
  return out;
}

function removeSmall(m: Uint8Array, w: number, h: number, min: number) {
  const seen = new Uint8Array(m.length);
  const q = new Int32Array(m.length);
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || seen[s]) continue;
    let hd = 0;
    let tl = 0;
    q[tl++] = s;
    seen[s] = 1;
    while (hd < tl) {
      const i = q[hd++];
      const x = i % w;
      const y = (i - x) / w;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const j = yy * w + xx;
          if (m[j] && !seen[j]) ((seen[j] = 1), (q[tl++] = j));
        }
    }
    if (tl < min) for (let k = 0; k < tl; k++) m[q[k]] = 0;
  }
}

function dilate(src: Uint8Array, w: number, h: number, r: number) {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!src[y * w + x]) continue;
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx >= 0 && yy >= 0 && xx < w && yy < h) out[yy * w + xx] = 1;
        }
    }
  return out;
}
