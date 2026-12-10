import type { Photo } from './storage';

const FULL_MAX = 2048;
const THUMB_MAX = 480;

function toBlob(c: HTMLCanvasElement, q = 0.9): Promise<Blob> {
  return new Promise((res, rej) =>
    c.toBlob((b) => (b ? res(b) : rej(new Error('toBlob failed'))), 'image/jpeg', q),
  );
}

async function resized(src: CanvasImageSource & { width: number; height: number }, max: number) {
  const s = Math.min(1, max / Math.max(src.width, src.height));
  const w = Math.round(src.width * s);
  const h = Math.round(src.height * s);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, w, h);
  return { blob: await toBlob(c), w, h };
}

/** Downscale a picked file and build a thumbnail. Keeps EXIF orientation. */
export async function processFile(file: Blob): Promise<Photo> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const full = await resized(bmp, FULL_MAX);
    const thumb = await resized(bmp, THUMB_MAX);
    return {
      id: crypto.randomUUID(),
      created: Date.now(),
      w: full.w,
      h: full.h,
      full: full.blob,
      thumb: thumb.blob,
    };
  } finally {
    bmp.close();
  }
}

/** A colourful built-in picture so the app is playable before any photo is added. */
export async function makeDemoPhoto(): Promise<Photo> {
  const W = 1600;
  const H = 1200;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#7fd3f7');
  sky.addColorStop(1, '#d9f3ff');
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);
  // sun
  g.fillStyle = '#ffd23f';
  g.beginPath();
  g.arc(1300, 230, 130, 0, Math.PI * 2);
  g.fill();
  // hills
  g.fillStyle = '#7bc96f';
  g.beginPath();
  g.ellipse(400, 1250, 800, 450, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#5fb35a';
  g.beginPath();
  g.ellipse(1300, 1300, 800, 420, 0, 0, Math.PI * 2);
  g.fill();
  // house
  g.fillStyle = '#ff8a5b';
  g.fillRect(560, 640, 380, 300);
  g.fillStyle = '#c0392b';
  g.beginPath();
  g.moveTo(520, 650);
  g.lineTo(750, 440);
  g.lineTo(980, 650);
  g.closePath();
  g.fill();
  g.fillStyle = '#8e5b3a';
  g.fillRect(710, 780, 90, 160);
  g.fillStyle = '#fff6e9';
  g.fillRect(600, 690, 80, 70);
  g.fillRect(830, 690, 80, 70);
  // balloons
  const balloons: [number, number, string][] = [
    [250, 300, '#e74c3c'],
    [380, 220, '#9b59b6'],
    [1100, 520, '#3498db'],
    [1450, 640, '#f1c40f'],
  ];
  for (const [x, y, col] of balloons) {
    g.strokeStyle = '#555';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(x, y + 80);
    g.quadraticCurveTo(x + 20, y + 160, x, y + 240);
    g.stroke();
    g.fillStyle = col;
    g.beginPath();
    g.ellipse(x, y, 62, 80, 0, 0, Math.PI * 2);
    g.fill();
  }
  // flowers
  for (let i = 0; i < 9; i++) {
    const x = 120 + i * 170;
    const y = 1080 - (i % 2) * 40;
    g.fillStyle = ['#ff6fa1', '#fff', '#ffd23f'][i % 3];
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      g.beginPath();
      g.arc(x + Math.cos(a) * 26, y + Math.sin(a) * 26, 20, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = '#ff8a5b';
    g.beginPath();
    g.arc(x, y, 16, 0, Math.PI * 2);
    g.fill();
  }
  const full = await toBlob(c);
  const thumb = await resized(c, THUMB_MAX);
  return { id: 'demo', created: 0, w: W, h: H, full, thumb: thumb.blob };
}
