// Keeps this device's photos in step with the family cloud (see cloud.ts):
// - photos added here are uploaded; photos added elsewhere are downloaded; deletions follow;
// - a "maker" device (phone, computer) runs the neural network for photos that have no
//   outlines yet and uploads them, so the slow tablet only downloads a ready picture.
import {
  cloudOn,
  deleteRow,
  downloadFile,
  isMaker,
  listRemote,
  putRow,
  setRowLines,
  uploadFile,
  type RemotePhoto,
} from './cloud';
import { addPhoto, deletePhoto, getLines, getPhoto, LINES_VERSION, listPhotos, saveLines, type Lines, type Photo } from './storage';
import { maskFromAlpha, modelSize, smoothColors, UPSCALE } from './coloring/colors';
import { computeLines } from './coloring/compute';

/** Local-only pictures that never go to the cloud. */
const localOnly = (id: string) => id === 'demo' || id.startsWith('b:');
const linesFile = `lines-${LINES_VERSION}.png`;

export interface SyncState {
  busy: boolean;
  /** Short status for parents, e.g. "Готую розмальовку 2 з 5". */
  text: string;
  error?: string;
}
let state: SyncState = { busy: false, text: '' };
const listeners = new Set<(s: SyncState) => void>();
export const syncState = () => state;
export function onSync(f: (s: SyncState) => void) {
  listeners.add(f);
  return () => listeners.delete(f);
}
function report(s: Partial<SyncState>) {
  state = { ...state, ...s };
  listeners.forEach((f) => f(state));
}
/** Called whenever the set of photos on this device changed. */
let changed: () => void = () => {};
export const onPhotosChanged = (f: () => void) => (changed = f);

let running: Promise<void> | null = null;
let again = false;

/** Run a sync now (or once more after the one in progress). Never throws. */
export function sync(): Promise<void> {
  if (!cloudOn()) return Promise.resolve();
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      try {
        await syncOnce();
        report({ error: undefined });
      } catch (err) {
        console.warn('sync failed', err);
        report({ error: navigator.onLine ? 'Не вдалося зв’язатися з хмарою' : 'Немає інтернету' });
      }
    } while (again);
    report({ busy: false, text: '' });
    running = null;
  })();
  return running;
}

async function syncOnce() {
  report({ busy: true, text: 'Синхронізую…' });
  const remote = await listRemote();
  const byId = new Map(remote.map((r) => [r.id, r]));
  const local = await listPhotos();
  const localIds = new Set(local.map((p) => p.id));
  let dirty = false;

  // Removed on another device.
  for (const p of local) {
    if (p.cloud && !byId.has(p.id)) {
      await deletePhoto(p.id);
      dirty = true;
    }
  }
  // Added here (also before this device joined, or while offline): upload.
  const toUpload = local.filter((p) => !p.cloud && !localOnly(p.id));
  for (const [i, p] of toUpload.entries()) {
    report({ text: `Вивантажую фото ${i + 1} з ${toUpload.length}` });
    await uploadPhoto(p);
  }
  // Added on another device: download.
  const toDownload = remote.filter((r) => !localIds.has(r.id));
  for (const [i, r] of toDownload.entries()) {
    report({ text: `Завантажую фото ${i + 1} з ${toDownload.length}` });
    const [full, thumb] = await Promise.all([downloadFile(r.id, 'full.jpg'), downloadFile(r.id, 'thumb.jpg')]);
    await addPhoto({ id: r.id, created: r.created, w: r.w, h: r.h, full, thumb, cloud: true });
    dirty = true;
    changed();
  }
  if (dirty) changed();

  // Finished outlines made elsewhere: download them now, so colouring opens at once (and offline).
  const ready = remote.filter((r) => r.lines === LINES_VERSION);
  for (const [i, r] of ready.entries()) {
    if (await getLines(r.id)) continue;
    report({ text: `Завантажую розмальовку ${i + 1} з ${ready.length}` });
    await fetchLines(r);
  }

  // A maker device prepares outlines that nobody has made yet.
  if (isMaker()) {
    const todo = (await listRemote()).filter((r) => r.lines !== LINES_VERSION);
    for (const [i, r] of todo.entries()) {
      report({ text: `Готую розмальовку ${i + 1} з ${todo.length}` });
      const photo = await getPhoto(r.id);
      if (!photo) continue;
      let lines = await getLines(r.id);
      if (!lines) {
        lines = await computeLines(photo.full);
        await saveLines(r.id, lines);
      }
      await shareLines(r.id, lines);
    }
  }
}

async function uploadPhoto(p: Photo) {
  await uploadFile(p.id, 'full.jpg', p.full);
  await uploadFile(p.id, 'thumb.jpg', p.thumb);
  const lines = await getLines(p.id);
  if (lines) await uploadFile(p.id, linesFile, await encodeLines(lines));
  await putRow({ id: p.id, created: p.created, w: p.w, h: p.h, lines: lines ? LINES_VERSION : null });
  await addPhoto({ ...p, cloud: true });
}

/** Upload outlines made on this device (e.g. a maker opened the colouring first). */
export async function shareLines(id: string, lines: Lines) {
  if (!cloudOn() || localOnly(id)) return;
  const p = await getPhoto(id);
  if (!p?.cloud) return; // will be uploaded with its photo
  await uploadFile(id, linesFile, await encodeLines(lines));
  await setRowLines(id, LINES_VERSION);
}

/** Outlines for one photo, if another device has made them. */
export async function fetchLines(r: Pick<RemotePhoto, 'id'>): Promise<Lines | null> {
  const photo = await getPhoto(r.id);
  if (!photo) return null;
  const lines = await decodeLines(await downloadFile(r.id, linesFile), photo);
  await saveLines(r.id, lines);
  return lines;
}

/** Are this photo's outlines ready in the cloud? Fetches them if so. */
export async function tryCloudLines(id: string): Promise<Lines | null> {
  if (!cloudOn() || localOnly(id)) return null;
  const r = (await listRemote()).find((x) => x.id === id);
  return r?.lines === LINES_VERSION ? fetchLines(r) : null;
}

/** Delete a photo here and, if it is shared, everywhere. */
export async function removePhoto(id: string) {
  const p = await getPhoto(id);
  if (p?.cloud && cloudOn()) await deleteRow(id);
  await deletePhoto(id);
}

// ---------- outline transfer format ----------
// Only the line darkness travels (as a grey PNG, a few hundred KB). The bucket mask and the
// photo colours are cheap to rebuild on the receiving device.

async function encodeLines({ w, h, alpha }: Lines): Promise<Blob> {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  const img = g.createImageData(w, h);
  for (let i = 0; i < alpha.length; i++) {
    const v = 255 - alpha[i];
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('toBlob failed'))), 'image/png'));
}

async function decodeLines(png: Blob, photo: Photo): Promise<Lines> {
  const bmp = await createImageBitmap(png);
  const W = bmp.width;
  const H = bmp.height;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(bmp, 0, 0);
  bmp.close();
  const d = g.getImageData(0, 0, W, H).data;
  const alpha = new Uint8Array(W * H);
  for (let i = 0; i < alpha.length; i++) alpha[i] = 255 - d[i * 4];

  // Photo colours at the same size the maker used.
  const pb = await createImageBitmap(photo.full);
  const [w, h] = modelSize(pb.width, pb.height);
  c.width = w;
  c.height = h;
  g.imageSmoothingQuality = 'high';
  g.drawImage(pb, 0, 0, w, h);
  pb.close();
  const rgba = g.getImageData(0, 0, w, h).data;
  const colors = smoothColors(rgba, w, h, W, H);
  if (Math.round(w * UPSCALE) !== W || Math.round(h * UPSCALE) !== H) console.warn('outline size mismatch', W, H, w, h);
  return { w: W, h: H, mask: maskFromAlpha(alpha), alpha, colors };
}
