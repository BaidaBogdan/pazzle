import type { Screen } from '../router';
import { addPhoto, deletePhoto, getProgress, listPhotos } from '../storage';
import { processFile } from '../image';

const LONG_PRESS_MS = 800;

export const galleryScreen: Screen = (root, _route, nav) => {
  let disposed = false;
  let urls: string[] = [];

  root.innerHTML = `
    <div class="gallery">
      <h1>🧩 Пазли</h1>
      <div class="grid"></div>
      <p class="hint-text">Щоб видалити фото — натисни й потримай на ньому.</p>
      <div class="busy hidden"><span>🧩</span></div>
    </div>`;
  const grid = root.querySelector<HTMLDivElement>('.grid')!;
  const busy = root.querySelector<HTMLDivElement>('.busy')!;

  async function load() {
    const [photos, progress] = await Promise.all([listPhotos(), getProgress()]);
    if (disposed) return;
    urls.forEach(URL.revokeObjectURL);
    urls = [];
    grid.innerHTML = '';

    const add = document.createElement('label');
    add.className = 'tile add';
    add.textContent = '+';
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.multiple = true;
    input.hidden = true;
    input.addEventListener('change', () => onFiles(input.files));
    add.append(input);
    grid.append(add);

    for (const p of photos) {
      const url = URL.createObjectURL(p.thumb);
      urls.push(url);
      const tile = document.createElement('button');
      tile.className = 'tile';
      tile.innerHTML = `<img src="${url}" alt="">`;
      if (progress?.photoId === p.id) tile.insertAdjacentHTML('beforeend', '<span class="badge">▶</span>');
      attachPress(tile, () => nav.go({ s: 'setup', id: p.id }), async () => {
        tile.classList.add('deleting');
        // Let the outline paint before the blocking dialog.
        await new Promise((r) => setTimeout(r, 50));
        if (confirm('Видалити це фото з пазлів?')) {
          await deletePhoto(p.id);
          load();
        } else tile.classList.remove('deleting');
      });
      grid.append(tile);
    }
  }

  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    busy.classList.remove('hidden');
    let failed = 0;
    for (const f of Array.from(files)) {
      try {
        await addPhoto(await processFile(f));
      } catch (err) {
        console.error(err);
        failed++;
      }
    }
    busy.classList.add('hidden');
    if (failed) alert(`Не вдалося відкрити ${failed} фото.`);
    load();
  }

  load();
  return () => {
    disposed = true;
    urls.forEach(URL.revokeObjectURL);
  };
};

/** Tap → onTap, hold → onLong. A finger that moves (scrolling) cancels both. */
function attachPress(el: HTMLElement, onTap: () => void, onLong: () => void) {
  let timer = 0;
  let long = false;
  let sx = 0;
  let sy = 0;
  el.addEventListener('pointerdown', (e) => {
    long = false;
    sx = e.clientX;
    sy = e.clientY;
    timer = window.setTimeout(() => {
      long = true;
      onLong();
    }, LONG_PRESS_MS);
  });
  el.addEventListener('pointermove', (e) => {
    if (Math.hypot(e.clientX - sx, e.clientY - sy) > 12) clearTimeout(timer);
  });
  const cancel = () => clearTimeout(timer);
  el.addEventListener('pointerup', cancel);
  el.addEventListener('pointercancel', cancel);
  el.addEventListener('pointerleave', cancel);
  el.addEventListener('click', (e) => {
    if (long) {
      e.preventDefault();
      return;
    }
    onTap();
  });
}
