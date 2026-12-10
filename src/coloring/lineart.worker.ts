/// <reference lib="webworker" />
// Turns a photo into colouring-page lines with the "Informative Drawings" line-art model
// (MIT, Chan et al. 2022), run on-device with ONNX Runtime Web. Faces (found with UltraFace,
// MIT) are redrawn up close so the child stays recognisable, then everything is "inked" into
// bold colouring-book lines. Falls back to the simple colour-region algorithm if the model can't run.
import * as ort from 'onnxruntime-web/wasm';
import { makeLineArt } from './lineart';
import { DEFAULT_INK, inkLines, type InkOptions } from './ink';
import { findFaces, type Box } from './faces';

export interface LineArtRequest {
  /** Photo at model size (sides divisible by 8). */
  rgba: Uint8ClampedArray;
  w: number;
  h: number;
  /** The same photo in more detail, used to redraw faces up close. */
  hi: Uint8ClampedArray;
  hw: number;
  hh: number;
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
/** Bold "ink" for the whole picture. */
const PAGE_INK: InkOptions = { ...DEFAULT_INK, draw: 0.86, merge: 1.6, level: 0.2, minStroke: 0.0005 };
/** Finer ink for faces, so nose and mouth survive. */
const FACE_INK: InkOptions = { ...DEFAULT_INK, draw: 0.88, merge: 1.6, level: 0.18, minStroke: 0.0004 };
/** Faces are redrawn at this size (long side). */
const FACE_SIZE = 512;
/** Face lines get thinner when shrunk back into the page; darken them by this much. */
const FACE_BOOST = 2.2;
/** How much around the detected face box to redraw (hair, ears, chin). */
const FACE_PAD = 1.7;
const MAX_FACES = 3;
/** Display darkness above which a pixel stops the paint bucket. */
const MASK_LEVEL = 110;

let lineSession: Promise<ort.InferenceSession> | null = null;
let faceSession: Promise<ort.InferenceSession> | null = null;

self.onmessage = async (e: MessageEvent<LineArtRequest>) => {
  const { rgba, w, h } = e.data;
  let result: LineArtResult;
  try {
    result = await modelLines(e.data);
  } catch (err) {
    console.warn('line-art model failed, using fallback', err);
    const mask = makeLineArt(rgba, w, h);
    result = { w, h, mask, alpha: mask.map((v) => v * 255), colors: smoothColors(rgba, w, h, w, h) };
  }
  (self as unknown as Worker).postMessage(result, [result.mask.buffer, result.alpha.buffer, result.colors.buffer]);
};

async function lineModel(rgba: Uint8ClampedArray, w: number, h: number): Promise<Float32Array> {
  lineSession ??= ort.InferenceSession.create(`${base}models/lineart.onnx`, { executionProviders: ['wasm'] });
  const s = await lineSession;
  const n = w * h;
  const input = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    input[i] = rgba[i * 4] / 255;
    input[n + i] = rgba[i * 4 + 1] / 255;
    input[2 * n + i] = rgba[i * 4 + 2] / 255;
  }
  const out = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, h, w]) });
  return out[s.outputNames[0]].data as Float32Array;
}

async function faces(rgba: Uint8ClampedArray, w: number, h: number): Promise<Box[]> {
  try {
    faceSession ??= ort.InferenceSession.create(`${base}models/faces.onnx`, { executionProviders: ['wasm'] });
    const s = await faceSession;
    const found = await findFaces(rgba, w, h, async (input) => {
      const r = await s.run({ input: new ort.Tensor('float32', input, [1, 3, 240, 320]) });
      return { scores: r.scores.data as Float32Array, boxes: r.boxes.data as Float32Array };
    });
    return found.slice(0, MAX_FACES);
  } catch (err) {
    console.warn('face finder failed, drawing without it', err);
    return [];
  }
}

async function modelLines({ rgba, w, h, hi, hw, hh }: LineArtRequest): Promise<LineArtResult> {
  const W = Math.round(w * UPSCALE);
  const H = Math.round(h * UPSCALE);
  const g = upscale(await lineModel(rgba, w, h), w, h, W, H);
  const alpha = inkLines(g, W, H, PAGE_INK).alpha;

  for (const f of await faces(rgba, w, h)) {
    // Square-ish area around the face, in model-size pixels, kept inside the photo.
    const side = Math.max(f.w, f.h) * FACE_PAD;
    const cx = f.x + f.w / 2;
    const cy = f.y + f.h / 2 - f.h * 0.05;
    const x0 = Math.max(0, cx - side / 2);
    const y0 = Math.max(0, cy - side / 2);
    const x1 = Math.min(w, cx + side / 2);
    const y1 = Math.min(h, cy + side / 2);
    if (x1 - x0 < 8 || y1 - y0 < 8) continue;
    // Redraw that area from the detailed photo at a big size.
    const sc = FACE_SIZE / Math.max(x1 - x0, y1 - y0);
    const fw = Math.max(8, Math.round(((x1 - x0) * sc) / 8) * 8);
    const fh = Math.max(8, Math.round(((y1 - y0) * sc) / 8) * 8);
    const k = hw / w;
    const crop = resampleRGBA(hi, hw, hh, x0 * k, y0 * k, (x1 - x0) * k, (y1 - y0) * k, fw, fh);
    const face = inkLines(await lineModel(crop, fw, fh), fw, fh, FACE_INK).alpha;
    pasteFace(alpha, W, H, face, fw, fh, x0 * UPSCALE, y0 * UPSCALE, (x1 - x0) * UPSCALE, (y1 - y0) * UPSCALE);
  }

  const mask = new Uint8Array(W * H);
  for (let i = 0; i < mask.length; i++) mask[i] = alpha[i] > MASK_LEVEL ? 1 : 0;
  return { w: W, h: H, mask, alpha, colors: smoothColors(rgba, w, h, W, H) };
}

/** Put face lines into the page inside an ellipse; at its rim keep both, so lines join up. */
function pasteFace(page: Uint8Array, W: number, H: number, face: Uint8Array, fw: number, fh: number, bx: number, by: number, bw: number, bh: number) {
  const sx = fw / bw;
  const sy = fh / bh;
  for (let y = Math.max(0, Math.floor(by)); y < Math.min(H, Math.ceil(by + bh)); y++)
    for (let x = Math.max(0, Math.floor(bx)); x < Math.min(W, Math.ceil(bx + bw)); x++) {
      const u = (x - bx) / bw;
      const v = (y - by) / bh;
      const r = Math.hypot(u - 0.5, v - 0.5) * 2;
      if (r >= 1) continue;
      // Average the face pixels that fall in this page pixel, then darken (lines got thinner).
      const fx0 = Math.floor((x - bx) * sx);
      const fy0 = Math.floor((y - by) * sy);
      const fx1 = Math.max(fx0 + 1, Math.ceil((x + 1 - bx) * sx));
      const fy1 = Math.max(fy0 + 1, Math.ceil((y + 1 - by) * sy));
      let sum = 0;
      let cnt = 0;
      for (let j = fy0; j < fy1; j++)
        for (let i = fx0; i < fx1; i++) {
          sum += face[Math.min(fh - 1, Math.max(0, j)) * fw + Math.min(fw - 1, Math.max(0, i))];
          cnt++;
        }
      const fa = Math.min(255, Math.round((sum / cnt) * FACE_BOOST));
      const o = y * W + x;
      page[o] = r < 0.75 ? fa : Math.max(page[o], fa);
    }
}

/** Bilinear crop + resize of an RGBA image. */
function resampleRGBA(src: Uint8ClampedArray, w: number, h: number, x0: number, y0: number, cw: number, ch: number, W: number, H: number) {
  const out = new Uint8ClampedArray(W * H * 4);
  // When shrinking a lot, average a few samples so the crop doesn't alias.
  const n = Math.max(1, Math.min(4, Math.round(cw / W)));
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          const sx = Math.min(w - 1, Math.max(0, x0 + ((x + (i + 0.5) / n) * cw) / W - 0.5));
          const sy = Math.min(h - 1, Math.max(0, y0 + ((y + (j + 0.5) / n) * ch) / H - 0.5));
          const ix = Math.floor(sx);
          const iy = Math.floor(sy);
          const ix1 = Math.min(w - 1, ix + 1);
          const iy1 = Math.min(h - 1, iy + 1);
          const fx = sx - ix;
          const fy = sy - iy;
          const p = (xx: number, yy: number, c: number) => src[(yy * w + xx) * 4 + c];
          const bl = (c: number) => p(ix, iy, c) * (1 - fx) * (1 - fy) + p(ix1, iy, c) * fx * (1 - fy) + p(ix, iy1, c) * (1 - fx) * fy + p(ix1, iy1, c) * fx * fy;
          r += bl(0);
          g += bl(1);
          b += bl(2);
        }
      const o = (y * W + x) * 4;
      out[o] = r / (n * n);
      out[o + 1] = g / (n * n);
      out[o + 2] = b / (n * n);
      out[o + 3] = 255;
    }
  return out;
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
