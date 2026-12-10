import type { Lines, Photo } from '../storage';
import { BUILTIN_PREFIX, PIC_H, PIC_W, PICTURES, drawPicture, pictureOf } from './pictures';

const PUZZLE_W = 1600;
const PUZZLE_H = Math.round((PUZZLE_W * PIC_H) / PIC_W);
/** Colouring page size (matches photo pages: long side 1152). */
const PAGE_W = 1152;
const PAGE_H = Math.round((PAGE_W * PIC_H) / PIC_W);
/** Line darkness above which a pixel stops the paint bucket. */
const MASK_LEVEL = 110;

export const builtinIds = () => PICTURES.map((p) => BUILTIN_PREFIX + p.id);

const photos = new Map<string, Promise<Photo | undefined>>();

/** The coloured picture as a Photo (for puzzles), rendered once per session. */
export function builtinPhoto(id: string): Promise<Photo | undefined> {
  let p = photos.get(id);
  if (!p) {
    p = render(id);
    photos.set(id, p);
  }
  return p;
}

async function render(id: string): Promise<Photo | undefined> {
  const pic = pictureOf(id);
  if (!pic) return undefined;
  const c = document.createElement('canvas');
  c.width = PUZZLE_W;
  c.height = PUZZLE_H;
  drawPicture(c.getContext('2d')!, pic, PUZZLE_W, PUZZLE_H, 'color');
  const full = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('toBlob'))), 'image/jpeg', 0.92));
  return { id, created: 0, w: PUZZLE_W, h: PUZZLE_H, full, thumb: full };
}

/** Draw a small coloured preview into a canvas (gallery tiles). */
export function drawThumb(c: HTMLCanvasElement, id: string, w = 480) {
  const pic = pictureOf(id);
  if (!pic) return;
  c.width = w;
  c.height = Math.round((w * PIC_H) / PIC_W);
  drawPicture(c.getContext('2d')!, pic, c.width, c.height, 'color');
}

/** The outline page, made straight from the vector shapes. */
export function builtinLines(id: string): Lines | undefined {
  const pic = pictureOf(id);
  if (!pic) return undefined;
  const c = document.createElement('canvas');
  c.width = PAGE_W;
  c.height = PAGE_H;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  drawPicture(g, pic, PAGE_W, PAGE_H, 'line');
  const { data } = g.getImageData(0, 0, PAGE_W, PAGE_H);
  const n = PAGE_W * PAGE_H;
  const alpha = new Uint8Array(n);
  const mask = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const lum = (data[i * 4] * 77 + data[i * 4 + 1] * 150 + data[i * 4 + 2] * 29) >> 8;
    const a = Math.min(255, Math.round(((255 - lum) * 255) / 205));
    alpha[i] = a;
    mask[i] = a > MASK_LEVEL ? 1 : 0;
  }
  // A drawing has no photo colours: the bucket follows the lines only.
  const colors = new Uint8Array(n * 3).fill(255);
  return { w: PAGE_W, h: PAGE_H, mask, alpha, colors };
}
