// Face finding with UltraFace (version-RFB-320, MIT, Linzaer/Ultra-Light-Fast-Generic-Face-Detector-1MB).
// Input [1,3,240,320] (x-127)/128, outputs scores [1,N,2] and boxes [1,N,4] (normalised corners).
// Faces of lying/tilted kids are often sideways, so we also look at the photo turned 90° both ways.

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  score: number;
}

type Run = (input: Float32Array) => Promise<{ scores: Float32Array; boxes: Float32Array }>;

const DW = 320;
const DH = 240;

/** rgba: w×h RGBA pixels. Returns face boxes in photo pixels, best first (non-overlapping). */
export async function findFaces(rgba: Uint8ClampedArray, w: number, h: number, run: Run): Promise<Box[]> {
  // Upright first; sideways turns only when nothing upright was found (they give more false hits).
  const upright = await detect(rgba, w, h, run, [0], 0.8);
  return upright.length ? upright : detect(rgba, w, h, run, [1, 3], 0.9);
}

async function detect(rgba: Uint8ClampedArray, w: number, h: number, run: Run, rots: (0 | 1 | 3)[], minScore: number): Promise<Box[]> {
  const all: Box[] = [];
  const minSide = Math.min(w, h) * 0.05;
  for (const rot of rots) {
    // Size of the turned photo.
    const tw = rot % 2 ? h : w;
    const th = rot % 2 ? w : h;
    // Letterbox it into 320×240 without distortion.
    const s = Math.min(DW / tw, DH / th);
    const ox = (DW - tw * s) / 2;
    const oy = (DH - th * s) / 2;
    const n = DW * DH;
    const inp = new Float32Array(3 * n);
    for (let y = 0; y < DH; y++)
      for (let x = 0; x < DW; x++) {
        const tx = (x + 0.5 - ox) / s;
        const ty = (y + 0.5 - oy) / s;
        let r = 127, g = 127, b = 127;
        if (tx >= 0 && ty >= 0 && tx < tw && ty < th) {
          const [px, py] = fromTurned(tx, ty, rot, w, h);
          const i = (Math.min(h - 1, Math.floor(py)) * w + Math.min(w - 1, Math.floor(px))) * 4;
          r = rgba[i];
          g = rgba[i + 1];
          b = rgba[i + 2];
        }
        const o = y * DW + x;
        inp[o] = (r - 127) / 128;
        inp[n + o] = (g - 127) / 128;
        inp[2 * n + o] = (b - 127) / 128;
      }
    const { scores, boxes } = await run(inp);
    for (let i = 0; i < scores.length / 2; i++) {
      const sc = scores[i * 2 + 1];
      if (sc < minScore) continue;
      // Corners in turned-photo pixels -> back to photo pixels.
      const ax = (boxes[i * 4] * DW - ox) / s;
      const ay = (boxes[i * 4 + 1] * DH - oy) / s;
      const bx = (boxes[i * 4 + 2] * DW - ox) / s;
      const by = (boxes[i * 4 + 3] * DH - oy) / s;
      const [p1x, p1y] = fromTurned(ax, ay, rot, w, h);
      const [p2x, p2y] = fromTurned(bx, by, rot, w, h);
      const x0 = Math.max(0, Math.min(p1x, p2x));
      const y0 = Math.max(0, Math.min(p1y, p2y));
      const x1 = Math.min(w, Math.max(p1x, p2x));
      const y1 = Math.min(h, Math.max(p1y, p2y));
      if (x1 - x0 < minSide || y1 - y0 < minSide) continue;
      all.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0, score: sc });
    }
  }
  // Non-maximum suppression across all turns.
  all.sort((a, b) => b.score - a.score);
  const out: Box[] = [];
  for (const b of all) if (!out.some((o) => iou(o, b) > 0.25)) out.push(b);
  return out;
}

/** Point in the photo turned by rot×90° clockwise -> point in the original photo. */
function fromTurned(x: number, y: number, rot: 0 | 1 | 3, w: number, h: number): [number, number] {
  if (rot === 0) return [x, y];
  if (rot === 1) return [y, h - x]; // turned clockwise: tw=h
  return [w - y, x]; // turned counter-clockwise
}

function iou(a: Box, b: Box): number {
  const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  const i = ix * iy;
  return i / (a.w * a.h + b.w * b.h - i);
}
