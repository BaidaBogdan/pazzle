// Shared by the line-art worker and the main thread: a device that downloads finished outlines
// from the cloud only needs to recompute the cheap parts (photo colours, the bucket mask).

/** The model output is upscaled by this much for smoother lines. */
export const UPSCALE = 1.5;
/** Longest side of the image fed to the line-art model. */
export const MODEL_MAX = 768;
/** Display darkness above which a pixel stops the paint bucket. */
export const MASK_LEVEL = 110;

/** Model-size dimensions for a photo (sides divisible by 8; small photos are enlarged). */
export function modelSize(pw: number, ph: number): [number, number] {
  const s = MODEL_MAX / Math.max(pw, ph);
  return [Math.max(8, Math.round((pw * s) / 8) * 8), Math.max(8, Math.round((ph * s) / 8) * 8)];
}

export function maskFromAlpha(alpha: Uint8Array): Uint8Array {
  const mask = new Uint8Array(alpha.length);
  for (let i = 0; i < alpha.length; i++) mask[i] = alpha[i] > MASK_LEVEL ? 1 : 0;
  return mask;
}

/** Blur the photo (to ignore texture and noise) and resize it to the page size. */
export function smoothColors(rgba: Uint8ClampedArray, w: number, h: number, W: number, H: number): Uint8Array {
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

export function upscale(src: Float32Array, w: number, h: number, W: number, H: number) {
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
