import type { Lines } from '../storage';
import type { LineArtRequest, LineArtResult } from './lineart.worker';
import { modelSize } from './colors';

/** Detail copy for redrawing faces up close. */
const DETAIL_MAX = 2048;

/** Build the outlines off the main thread. */
export async function computeLines(blob: Blob): Promise<Lines> {
  const bmp = await createImageBitmap(blob);
  // Always work at the same size: small photos are enlarged too, so lines keep the same
  // thickness relative to the picture. The model wants sides divisible by 8.
  const [w, h] = modelSize(bmp.width, bmp.height);
  const s = w / bmp.width;
  const draw = (cw: number, ch: number) => {
    const c = document.createElement('canvas');
    c.width = cw;
    c.height = ch;
    const g = c.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(bmp, 0, 0, cw, ch);
    return g.getImageData(0, 0, cw, ch).data;
  };
  const data = draw(w, h);
  // A more detailed copy for redrawing faces up close.
  const hs = Math.max(s, Math.min(1, DETAIL_MAX / Math.max(bmp.width, bmp.height)));
  const hw = Math.round(bmp.width * hs);
  const hh = Math.round(bmp.height * hs);
  const hi = draw(hw, hh);
  bmp.close();
  const worker = new Worker(new URL('../coloring/lineart.worker.ts', import.meta.url), { type: 'module' });
  try {
    return await new Promise<LineArtResult>((res, rej) => {
      worker.onmessage = (e) => res(e.data);
      worker.onerror = rej;
      worker.postMessage({ rgba: data, w, h, hi, hw, hh } satisfies LineArtRequest, [data.buffer, hi.buffer]);
    });
  } finally {
    worker.terminate();
  }
}

