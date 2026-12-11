/**
 * Photo → colouring-page outlines.
 *
 * The photo is smoothed, its colours reduced to a few clusters (k-means), speckles and tiny
 * regions are merged away, and the borders between the remaining regions become the lines.
 * Because lines are region borders, every area is closed — so the paint bucket stays inside.
 */
export interface LineArtOptions {
  /** Number of colour clusters: more = more areas to colour. */
  k: number;
  /** Regions smaller than this fraction of the picture are merged into a neighbour. */
  minArea: number;
}

export const DEFAULT_LINE_ART: LineArtOptions = { k: 8, minArea: 0.0025 };

/** Returns a mask (1 = line) of size w×h. */
export function makeLineArt(rgba: Uint8ClampedArray, w: number, h: number, opt = DEFAULT_LINE_ART): Uint8Array {
  const n = w * h;
  const ch = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) ch[c][i] = rgba[i * 4 + c];

  const radius = Math.max(2, Math.round(Math.max(w, h) / 320));
  for (const a of ch) for (let pass = 0; pass < 3; pass++) boxBlur(a, w, h, radius);

  const labels = kmeans(ch, n, opt.k);
  for (let pass = 0; pass < 3; pass++) majority(labels, w, h, opt.k);
  const minArea = Math.round(opt.minArea * n);
  for (let pass = 0; pass < 3; pass++) mergeSmall(labels, w, h, opt.k, minArea);

  // Region borders → lines.
  const edge = new Uint8Array(n);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if ((x < w - 1 && labels[i] !== labels[i + 1]) || (y < h - 1 && labels[i] !== labels[i + w])) edge[i] = 1;
    }
  }
  // Thicken to ~3px and frame the picture.
  const thick = Math.max(1, Math.round(Math.max(w, h) / 900));
  const mask = dilate(edge, w, h, thick);
  const frame = thick + 1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) if (x < frame || y < frame || x >= w - frame || y >= h - frame) mask[y * w + x] = 1;
  return mask;
}

function boxBlur(a: Float32Array, w: number, h: number, r: number) {
  const tmp = new Float32Array(Math.max(w, h));
  const win = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    const o = y * w;
    let s = 0;
    for (let k = -r; k <= r; k++) s += a[o + clamp(k, 0, w - 1)];
    for (let x = 0; x < w; x++) {
      tmp[x] = s / win;
      s += a[o + clamp(x + r + 1, 0, w - 1)] - a[o + clamp(x - r, 0, w - 1)];
    }
    for (let x = 0; x < w; x++) a[o + x] = tmp[x];
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += a[clamp(k, 0, h - 1) * w + x];
    for (let y = 0; y < h; y++) {
      tmp[y] = s / win;
      s += a[clamp(y + r + 1, 0, h - 1) * w + x] - a[clamp(y - r, 0, h - 1) * w + x];
    }
    for (let y = 0; y < h; y++) a[y * w + x] = tmp[y];
  }
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

function kmeans(ch: Float32Array[], n: number, k: number): Uint8Array {
  const step = Math.max(1, Math.floor(n / 30000));
  const samples: number[] = [];
  for (let i = 0; i < n; i += step) samples.push(i);
  const dist = (i: number, c: number[]) =>
    (ch[0][i] - c[0]) ** 2 + (ch[1][i] - c[1]) ** 2 + (ch[2][i] - c[2]) ** 2;

  // k-means++ initialisation (deterministic pseudo-random so results are stable).
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const pick = (i: number) => [ch[0][i], ch[1][i], ch[2][i]];
  const centers: number[][] = [pick(samples[Math.floor(rnd() * samples.length)])];
  const best = new Float64Array(samples.length).fill(Infinity);
  while (centers.length < k) {
    let total = 0;
    const c = centers[centers.length - 1];
    for (let s = 0; s < samples.length; s++) {
      best[s] = Math.min(best[s], dist(samples[s], c));
      total += best[s];
    }
    let t = rnd() * total;
    let chosen = samples.length - 1;
    for (let s = 0; s < samples.length; s++) if ((t -= best[s]) <= 0) ((chosen = s), (s = samples.length));
    centers.push(pick(samples[chosen]));
  }

  const nearest = (i: number) => {
    let bi = 0;
    let bd = Infinity;
    for (let c = 0; c < k; c++) {
      const d = dist(i, centers[c]);
      if (d < bd) ((bd = d), (bi = c));
    }
    return bi;
  };
  for (let iter = 0; iter < 10; iter++) {
    const sum = Array.from({ length: k }, () => [0, 0, 0, 0]);
    for (const i of samples) {
      const c = nearest(i);
      sum[c][0] += ch[0][i];
      sum[c][1] += ch[1][i];
      sum[c][2] += ch[2][i];
      sum[c][3]++;
    }
    for (let c = 0; c < k; c++) if (sum[c][3]) centers[c] = [sum[c][0] / sum[c][3], sum[c][1] / sum[c][3], sum[c][2] / sum[c][3]];
  }
  const labels = new Uint8Array(n);
  for (let i = 0; i < n; i++) labels[i] = nearest(i);
  return labels;
}

/** 3×3 majority filter: removes speckles and jagged borders. */
function majority(labels: Uint8Array, w: number, h: number, k: number) {
  const out = labels.slice();
  const count = new Uint8Array(k);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      count.fill(0);
      let bl = labels[y * w + x];
      let bc = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const l = labels[(y + dy) * w + x + dx];
          if (++count[l] > bc) ((bc = count[l]), (bl = l));
        }
      if (bc >= 5) out[y * w + x] = bl;
    }
  }
  labels.set(out);
}

/** Merge connected regions smaller than minArea into their most common neighbour. */
function mergeSmall(labels: Uint8Array, w: number, h: number, k: number, minArea: number) {
  const n = w * h;
  const seen = new Uint8Array(n);
  const queue = new Int32Array(n);
  const nb = new Int32Array(k);
  for (let start = 0; start < n; start++) {
    if (seen[start]) continue;
    const l = labels[start];
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    seen[start] = 1;
    nb.fill(0);
    while (head < tail) {
      const i = queue[head++];
      const x = i % w;
      const y = (i - x) / w;
      const visit = (j: number) => {
        if (labels[j] !== l) nb[labels[j]]++;
        else if (!seen[j]) ((seen[j] = 1), (queue[tail++] = j));
      };
      if (x > 0) visit(i - 1);
      if (x < w - 1) visit(i + 1);
      if (y > 0) visit(i - w);
      if (y < h - 1) visit(i + w);
    }
    if (tail >= minArea) continue;
    let to = l;
    let most = 0;
    for (let c = 0; c < k; c++) if (nb[c] > most) ((most = nb[c]), (to = c));
    for (let q = 0; q < tail; q++) labels[queue[q]] = to;
  }
}

function dilate(src: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!src[y * w + x]) continue;
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx >= 0 && yy >= 0 && xx < w && yy < h && dx * dx + dy * dy <= r * r + r) out[yy * w + xx] = 1;
        }
    }
  return out;
}

/** Thicken a mask by r pixels (square). */
export function grow(src: Uint8Array, w: number, h: number, r: number): Uint8Array {
  return dilate(src, w, h, r);
}

/** Reusable buffers for the paint bucket, so a tap doesn't allocate megabytes on a weak tablet. */
export interface FillScratch {
  /** 1 = pixel in the area; cleared again by the caller via `pixels`. */
  region: Uint8Array;
  queue: Int32Array;
}
export const fillScratch = (n: number): FillScratch => ({ region: new Uint8Array(n), queue: new Int32Array(n) });

export interface FillResult {
  /** Pixel indices of the area: scratch.queue[0..count). */
  count: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * Paint-bucket area. It spreads from the tap through pixels that are not on a (slightly
 * thickened) line and whose photo colour is close to the colour where the child tapped — so a
 * small gap in a sketchy line doesn't let paint leak into a differently coloured neighbour.
 * The area is then grown back up to the real lines. The area's pixels are left in
 * scratch.queue; call clearFill afterwards.
 */
export function fillRegion(
  mask: Uint8Array,
  barrier: Uint8Array,
  colors: Uint8Array,
  w: number,
  h: number,
  x0: number,
  y0: number,
  gap: number,
  scratch: FillScratch,
  tolerance = 48,
): FillResult | null {
  const start = y0 * w + x0;
  if (barrier[start]) return null;
  const n = w * h;
  const { region, queue } = scratch;
  const sr = colors[start * 3];
  const sg = colors[start * 3 + 1];
  const sb = colors[start * 3 + 2];
  const t2 = tolerance * tolerance;
  let tail = 0;
  queue[tail++] = start;
  region[start] = 1;
  let head = 0;
  while (head < tail) {
    const i = queue[head++];
    const x = i % w;
    for (let k = 0; k < 4; k++) {
      let j: number;
      if (k === 0) {
        if (x === 0) continue;
        j = i - 1;
      } else if (k === 1) {
        if (x === w - 1) continue;
        j = i + 1;
      } else if (k === 2) {
        if (i < w) continue;
        j = i - w;
      } else {
        if (i >= n - w) continue;
        j = i + w;
      }
      if (region[j] || barrier[j]) continue;
      const dr = colors[j * 3] - sr;
      const dg = colors[j * 3 + 1] - sg;
      const db = colors[j * 3 + 2] - sb;
      if (dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11 + (dr - dg) ** 2 * 0.3 + (dg - db) ** 2 * 0.3 > t2) continue;
      region[j] = 1;
      queue[tail++] = j;
    }
  }
  // Grow back up to the real lines (ignoring colour), so paint meets the strokes.
  let from = 0;
  for (let step = 0; step <= gap && from < tail; step++) {
    const to = tail;
    for (let q = from; q < to; q++) {
      const i = queue[q];
      const x = i % w;
      if (x > 0 && !region[i - 1] && !mask[i - 1]) ((region[i - 1] = 1), (queue[tail++] = i - 1));
      if (x < w - 1 && !region[i + 1] && !mask[i + 1]) ((region[i + 1] = 1), (queue[tail++] = i + 1));
      if (i >= w && !region[i - w] && !mask[i - w]) ((region[i - w] = 1), (queue[tail++] = i - w));
      if (i < n - w && !region[i + w] && !mask[i + w]) ((region[i + w] = 1), (queue[tail++] = i + w));
    }
    from = to;
  }
  let bx0 = w;
  let by0 = h;
  let bx1 = 0;
  let by1 = 0;
  for (let q = 0; q < tail; q++) {
    const i = queue[q];
    const x = i % w;
    const y = (i - x) / w;
    if (x < bx0) bx0 = x;
    if (x > bx1) bx1 = x;
    if (y < by0) by0 = y;
    if (y > by1) by1 = y;
  }
  return { count: tail, x0: bx0, y0: by0, x1: bx1, y1: by1 };
}

/** Reset the scratch region after a fill. */
export function clearFill(scratch: FillScratch, count: number) {
  for (let q = 0; q < count; q++) scratch.region[scratch.queue[q]] = 0;
}

/** Pixels reachable from (x0, y0) without crossing a line (scanline flood fill). */
export function regionAt(mask: Uint8Array, w: number, h: number, x0: number, y0: number): Uint8Array | null {
  if (mask[y0 * w + x0]) return null;
  const inside = new Uint8Array(w * h);
  const stack = [y0 * w + x0];
  while (stack.length) {
    const i = stack.pop()!;
    if (inside[i] || mask[i]) continue;
    const y = Math.floor(i / w);
    let l = i;
    let r = i;
    while (l % w > 0 && !mask[l - 1] && !inside[l - 1]) l--;
    while (r % w < w - 1 && !mask[r + 1] && !inside[r + 1]) r++;
    for (let j = l; j <= r; j++) {
      inside[j] = 1;
      if (y > 0 && !mask[j - w] && !inside[j - w]) stack.push(j - w);
      if (y < h - 1 && !mask[j + w] && !inside[j + w]) stack.push(j + w);
    }
  }
  return inside;
}
