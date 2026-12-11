// Family cloud on a free Supabase project, used only to move photos and finished colouring
// outlines from a fast device (a phone) to a slow one (the child's tablet).
//
// Every device of a family shares a long random "family code". Rows in the `photos` table are
// only visible to requests that send the same code in the x-family header (row level security),
// and files live under that code in the storage bucket, so nobody can list or guess them.
// Plain fetch calls keep the app small (no Supabase client library).

const URL_ = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/$/, '') ?? '';
const KEY = (import.meta.env.VITE_SUPABASE_KEY as string | undefined) ?? '';
const BUCKET = 'pazzle';
const FAMILY_KEY = 'family';
const MAKER_KEY = 'maker';

export interface RemotePhoto {
  id: string;
  created: number;
  w: number;
  h: number;
  /** Version of the finished outlines in storage, or null if not made yet. */
  lines: string | null;
}

/** The app was built with a Supabase project. */
export const cloudConfigured = () => !!(URL_ && KEY);

export const getFamily = () => localStorage.getItem(FAMILY_KEY);
export const cloudOn = () => cloudConfigured() && !!getFamily();

export function setFamily(code: string | null) {
  if (code) localStorage.setItem(FAMILY_KEY, code);
  else localStorage.removeItem(FAMILY_KEY);
}

/** 26 random base32 characters (130 bits): impossible to guess. */
export function newFamilyCode(): string {
  const abc = 'abcdefghijkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(26));
  return Array.from(bytes, (b) => abc[b % 32]).join('');
}

export const isValidCode = (c: string) => /^[a-z0-9]{20,64}$/.test(c);

/** Link that connects another device to this family. */
export const joinLink = (code: string) => `${location.origin}${import.meta.env.BASE_URL}#family=${code}`;

/** Pull a family code out of a pasted link or code. */
export function parseCode(text: string): string | null {
  const m = text.trim().match(/family=([a-z0-9]+)/i) ?? text.trim().match(/^([a-z0-9]{20,64})$/i);
  const c = m?.[1].toLowerCase() ?? null;
  return c && isValidCode(c) ? c : null;
}

/**
 * Whether this device makes the colouring outlines (runs the neural network). Default: yes on
 * devices with plenty of memory (phones, computers), no on small tablets. Can be changed.
 */
export function isMaker(): boolean {
  const v = localStorage.getItem(MAKER_KEY);
  if (v !== null) return v === '1';
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return mem === undefined || mem >= 6;
}
export const setMaker = (on: boolean) => localStorage.setItem(MAKER_KEY, on ? '1' : '0');

/**
 * Key headers. A new "sb_publishable_…" key goes only in apikey (it is not a JWT); an old
 * "anon" key (a JWT) is also sent as the bearer token.
 */
function keyHeaders(): Record<string, string> {
  return KEY.startsWith('eyJ') ? { apikey: KEY, Authorization: `Bearer ${KEY}` } : { apikey: KEY };
}

function headers(extra: Record<string, string> = {}): Record<string, string> {
  return { ...keyHeaders(), 'x-family': getFamily() ?? '', ...extra };
}

async function ok(r: Response): Promise<Response> {
  if (!r.ok) throw new Error(`cloud ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r;
}

export async function listRemote(): Promise<RemotePhoto[]> {
  const r = await ok(await fetch(`${URL_}/rest/v1/photos?select=id,created,w,h,lines&order=created.desc`, { headers: headers() }));
  return r.json();
}

export async function putRow(p: Omit<RemotePhoto, 'lines'> & { lines?: string | null }) {
  await ok(
    await fetch(`${URL_}/rest/v1/photos`, {
      method: 'POST',
      headers: headers({ 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' }),
      body: JSON.stringify({ family: getFamily(), ...p }),
    }),
  );
}

export async function setRowLines(id: string, lines: string) {
  await ok(
    await fetch(`${URL_}/rest/v1/photos?id=eq.${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: headers({ 'Content-Type': 'application/json', Prefer: 'return=minimal' }),
      body: JSON.stringify({ lines }),
    }),
  );
}

export async function deleteRow(id: string) {
  await ok(await fetch(`${URL_}/rest/v1/photos?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE', headers: headers() }));
}

const path = (id: string, name: string) => `${getFamily()}/${id}/${name}`;

export async function uploadFile(id: string, name: string, blob: Blob) {
  const r = await fetch(`${URL_}/storage/v1/object/${BUCKET}/${path(id, name)}`, {
    method: 'POST',
    headers: { ...keyHeaders(), 'Content-Type': blob.type || 'application/octet-stream', 'x-upsert': 'false' },
    body: blob,
  });
  // Already uploaded (e.g. a retry after a dropped connection) is fine: files never change.
  if (r.status === 409 || (r.status === 400 && (await r.clone().text()).includes('exists'))) return;
  await ok(r);
}

export async function downloadFile(id: string, name: string): Promise<Blob> {
  const r = await ok(await fetch(`${URL_}/storage/v1/object/public/${BUCKET}/${path(id, name)}`));
  return r.blob();
}
