import { createStore, get, set, del, keys, values } from 'idb-keyval';
import { isBuiltin } from './builtin/pictures';
import { builtinPhoto } from './builtin/render';

const photoStore = createStore('pazzle-photos', 'photos');
const stateStore = createStore('pazzle-state', 'kv');

export interface Photo {
  id: string;
  created: number;
  w: number;
  h: number;
  full: Blob;
  thumb: Blob;
  /** Shared through the family cloud. */
  cloud?: boolean;
}

export interface Progress {
  photoId: string;
  rows: number;
  cols: number;
  seed: number;
  /** g = group id: pieces joined together share it. Absent in older saves. */
  pieces: { x: number; y: number; placed: boolean; g?: number }[];
}

export async function listPhotos(): Promise<Photo[]> {
  const all = await values<Photo>(photoStore);
  return all.sort((a, b) => b.created - a.created);
}

/** A stored photo, or one of the built-in pictures (ids starting with "b:"). */
export const getPhoto = (id: string) => (isBuiltin(id) ? builtinPhoto(id) : get<Photo>(id, photoStore));
export const addPhoto = (p: Photo) => set(p.id, p, photoStore);

export async function deletePhoto(id: string) {
  await del(id, photoStore);
  const ks = (await keys(stateStore)) as string[];
  await Promise.all(ks.filter((k) => typeof k === 'string' && k.endsWith(`:${id}`)).map((k) => del(k, stateStore)));
  const pr = await getProgress();
  if (pr?.photoId === id) await clearProgress();
}

/** Delete every uploaded photo (with its colouring and puzzle progress). The demo picture stays. */
export async function deleteAllPhotos(keep: string[] = ['demo']): Promise<number> {
  const ids = ((await keys(photoStore)) as string[]).filter((id) => !keep.includes(id));
  for (const id of ids) await deletePhoto(id);
  return ids.length;
}

export const getProgress = () => get<Progress>('progress', stateStore);
export const saveProgress = (p: Progress) => set('progress', p, stateStore);
export const clearProgress = () => del('progress', stateStore);

// ---------- colouring ----------
/** Bump the version when the line-art algorithm changes so outlines are regenerated. */
export const LINES_VERSION = 'v5';
const linesKey = (id: string) => `lines:${LINES_VERSION}:${id}`;
const paintKey = (id: string) => `paint:${id}`;

export interface Lines {
  w: number;
  h: number;
  /** 1 = line pixel (bounds the paint bucket). */
  mask: Uint8Array;
  /** 0–255 line darkness for display. */
  alpha: Uint8Array;
  /** Smoothed photo colours (RGB per pixel): the bucket also stops where the photo changes colour. */
  colors: Uint8Array;
}

export const getLines = (id: string) => get<Lines>(linesKey(id), stateStore);

/** Drop outlines made by older versions of the line-art algorithm (they'd never be read again). */
export async function pruneOldLines() {
  const current = linesKey('');
  const ks = (await keys(stateStore)) as string[];
  await Promise.all(
    ks.filter((k) => typeof k === 'string' && k.startsWith('lines:') && !k.startsWith(current)).map((k) => del(k, stateStore)),
  );
}
export const saveLines = (id: string, l: Lines) => set(linesKey(id), l, stateStore);
export const getPaint = (id: string) => get<Blob>(paintKey(id), stateStore);
export const savePaint = (id: string, b: Blob) => set(paintKey(id), b, stateStore);

/** Photo ids that have a started colouring. */
export async function paintedIds(): Promise<Set<string>> {
  const ks = (await keys(stateStore)) as string[];
  return new Set(ks.filter((k) => typeof k === 'string' && k.startsWith('paint:')).map((k) => k.slice(6)));
}

/** Ask the browser not to evict our data when storage runs low. */
export async function requestPersist() {
  try {
    await navigator.storage?.persist?.();
  } catch {
    /* not supported */
  }
}
