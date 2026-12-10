import { createStore, get, set, del, values } from 'idb-keyval';

const photoStore = createStore('pazzle-photos', 'photos');
const stateStore = createStore('pazzle-state', 'kv');

export interface Photo {
  id: string;
  created: number;
  w: number;
  h: number;
  full: Blob;
  thumb: Blob;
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

export const getPhoto = (id: string) => get<Photo>(id, photoStore);
export const addPhoto = (p: Photo) => set(p.id, p, photoStore);

export async function deletePhoto(id: string) {
  await del(id, photoStore);
  const pr = await getProgress();
  if (pr?.photoId === id) await clearProgress();
}

export const getProgress = () => get<Progress>('progress', stateStore);
export const saveProgress = (p: Progress) => set('progress', p, stateStore);
export const clearProgress = () => del('progress', stateStore);

/** Ask the browser not to evict our data when storage runs low. */
export async function requestPersist() {
  try {
    await navigator.storage?.persist?.();
  } catch {
    /* not supported */
  }
}
