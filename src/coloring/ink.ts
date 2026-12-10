/**
 * Helpers that make the line-art model's pencil sketch look like a colouring book:
 * smooth the photo first (so carpet, fabric and hair texture don't turn into scribbles),
 * then "ink" the result — merge sketchy strokes, drop short ones, and draw every line
 * at the same, bold width.
 */

export interface InkOptions {
  /** Model output darker than this counts as a stroke (0–1, 1 = white). */
  draw: number;
  /** Blur (px) that merges parallel sketch strokes into one line. */
  merge: number;
  /** Strokes shorter than this fraction of the picture are dropped. */
  minStroke: number;
  /** Final line half-width in px (only with `even`). */
  width: number;
  /** Redraw every line at exactly the same width (loses filled features such as eyes). */
  even: boolean;
  /** Blur level above which merged ink becomes a line (lower = bolder). */
  level: number;
}

export const DEFAULT_INK: InkOptions = { draw: 0.86, merge: 1.6, minStroke: 0.00035, width: 1.6, even: false, level: 0.22 };

/** Edge-preserving smoothing (joint bilateral on brightness) of an RGBA image, in place. */
export function smoothPhoto(rgba: Uint8ClampedArray, w: number, h: number, passes = 2) {
  const r = Math.max(2, Math.round(Math.max(w, h) / 190));
  const ss = r * 0.8;
  const sr = 0.11 * 255;
  const sw: number[] = [];
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) sw.push(Math.exp(-(dx * dx + dy * dy) / (2 * ss * ss)));
  const rk = new Float32Array(256);
  for (let d = 0; d < 256; d++) rk[d] = Math.exp(-(d * d) / (2 * sr * sr));
  const lum = new Uint8Array(w * h);
  const src = new Uint8ClampedArray(rgba.length);
  for (let p = 0; p < passes; p++) {
    src.set(rgba);
    for (let i = 0; i < w * h; i++) lum[i] = (src[i * 4] * 77 + src[i * 4 + 1] * 150 + src[i * 4 + 2] * 29) >> 8;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const c = lum[y * w + x];
        let R = 0;
        let G = 0;
        let B = 0;
        let W = 0;
        let q = 0;
        for (let dy = -r; dy <= r; dy++) {
          const yy = y + dy < 0 ? 0 : y + dy >= h ? h - 1 : y + dy;
          for (let dx = -r; dx <= r; dx++, q++) {
            const xx = x + dx < 0 ? 0 : x + dx >= w ? w - 1 : x + dx;
            const j = yy * w + xx;
            const d = lum[j] - c;
            const wt = sw[q] * rk[d < 0 ? -d : d];
            R += src[j * 4] * wt;
            G += src[j * 4 + 1] * wt;
            B += src[j * 4 + 2] * wt;
            W += wt;
          }
        }
        const o = (y * w + x) * 4;
        rgba[o] = R / W;
        rgba[o + 1] = G / W;
        rgba[o + 2] = B / W;
      }
  }
}

/** Model output (0–1, white background) → bold, even colouring lines. */
export function inkLines(g: Float32Array, w: number, h: number, opt: InkOptions = DEFAULT_INK) {
  const n = w * h;
  // 1. Strokes, without specks.
  const strokes = new Uint8Array(n);
  for (let i = 0; i < n; i++) strokes[i] = g[i] < opt.draw ? 1 : 0;
  removeSmall(strokes, w, h, Math.round(opt.minStroke * 0.5 * n));
  // 2. Merge sketchy parallel strokes and round off wobbles: blur the ink, threshold it.
  const ink = new Float32Array(n);
  for (let i = 0; i < n; i++) if (strokes[i]) ink[i] = Math.min(1, (opt.draw - g[i]) / 0.35 + 0.35);
  const soft = gauss(ink, w, h, opt.merge);
  let lines = new Uint8Array(n);
  for (let i = 0; i < n; i++) lines[i] = soft[i] > opt.level ? 1 : 0;
  removeSmall(lines, w, h, Math.round(opt.minStroke * n));
  let mask = lines;
  if (opt.even) {
    // 3. Same width everywhere: thin to a 1px centre line, then draw it with a round pen.
    thin(lines, w, h);
    lines = removeSmallCopy(lines, w, h, Math.round(opt.minStroke * n * 0.15));
    mask = disk(lines, w, h, opt.width);
  }
  // Anti-aliased display version: smooth edges from the soft ink where available.
  const alpha = new Uint8Array(n);
  if (opt.even) {
    const f = new Float32Array(n);
    for (let i = 0; i < n; i++) f[i] = mask[i];
    const aa = gauss(f, w, h, 0.7);
    for (let i = 0; i < n; i++) alpha[i] = Math.round(255 * Math.min(1, aa[i] * 1.6));
  } else {
    const lo = opt.level * 0.6;
    const hi = opt.level * 1.4;
    const keep = disk(mask, w, h, 1.5);
    for (let i = 0; i < n; i++) {
      if (!keep[i]) continue;
      alpha[i] = Math.round(255 * Math.min(1, Math.max(0, (soft[i] - lo) / (hi - lo))));
    }
  }
  return { mask, alpha };
}

export function gauss(src: Float32Array, w: number, h: number, sigma: number) {
  const r = Math.max(1, Math.ceil(sigma * 3));
  const k = new Float32Array(2 * r + 1);
  let t = 0;
  for (let i = -r; i <= r; i++) t += k[i + r] = Math.exp(-(i * i) / (2 * sigma * sigma));
  for (let i = 0; i < k.length; i++) k[i] /= t;
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let i = -r; i <= r; i++) {
        const xx = x + i < 0 ? 0 : x + i >= w ? w - 1 : x + i;
        s += k[i + r] * src[y * w + xx];
      }
      tmp[y * w + x] = s;
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let i = -r; i <= r; i++) {
        const yy = y + i < 0 ? 0 : y + i >= h ? h - 1 : y + i;
        s += k[i + r] * tmp[yy * w + x];
      }
      out[y * w + x] = s;
    }
  return out;
}

/** Zhang–Suen thinning, in place. */
function thin(m: Uint8Array, w: number, h: number) {
  const del: number[] = [];
  for (let changed = true; changed; ) {
    changed = false;
    for (let pass = 0; pass < 2; pass++) {
      del.length = 0;
      for (let y = 1; y < h - 1; y++)
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x;
          if (!m[i]) continue;
          const p2 = m[i - w], p3 = m[i - w + 1], p4 = m[i + 1], p5 = m[i + w + 1];
          const p6 = m[i + w], p7 = m[i + w - 1], p8 = m[i - 1], p9 = m[i - w - 1];
          const b = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
          if (b < 2 || b > 6) continue;
          const a =
            (+(!p2 && p3) + +(!p3 && p4) + +(!p4 && p5) + +(!p5 && p6)) +
            (+(!p6 && p7) + +(!p7 && p8) + +(!p8 && p9) + +(!p9 && p2));
          if (a !== 1) continue;
          if (pass === 0 ? p2 * p4 * p6 || p4 * p6 * p8 : p2 * p4 * p8 || p2 * p6 * p8) continue;
          del.push(i);
        }
      if (del.length) changed = true;
      for (const i of del) m[i] = 0;
    }
  }
}

function disk(src: Uint8Array, w: number, h: number, r: number) {
  const out = new Uint8Array(w * h);
  const R = Math.ceil(r);
  const offs: [number, number][] = [];
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) if (dx * dx + dy * dy <= r * r + 0.5) offs.push([dx, dy]);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!src[y * w + x]) continue;
      for (const [dx, dy] of offs) {
        const xx = x + dx;
        const yy = y + dy;
        if (xx >= 0 && yy >= 0 && xx < w && yy < h) out[yy * w + xx] = 1;
      }
    }
  return out;
}

function removeSmallCopy(m: Uint8Array, w: number, h: number, min: number) {
  const c = m.slice();
  removeSmall(c, w, h, min);
  return c;
}

export function removeSmall(m: Uint8Array, w: number, h: number, min: number) {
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
