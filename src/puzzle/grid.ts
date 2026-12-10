/** Piece counts offered (tuned for a 3–4 year old; extend freely). */
export const COUNTS = [2, 4, 6, 9, 12, 16, 20];

/** Pick rows × cols = n so pieces are as close to square as possible. */
export function gridFor(n: number, w: number, h: number): [rows: number, cols: number] {
  let best: [number, number] = [1, n];
  let bestScore = Infinity;
  for (let r = 1; r <= n; r++) {
    if (n % r) continue;
    const c = n / r;
    const score = Math.abs(Math.log(w / c / (h / r)));
    if (score < bestScore) {
      bestScore = score;
      best = [r, c];
    }
  }
  return best;
}

export function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
