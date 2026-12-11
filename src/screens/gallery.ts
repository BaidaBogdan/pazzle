import type { Screen } from '../router';
import { addPhoto, getProgress, listPhotos, paintedIds } from '../storage';
import { cloudConfigured, cloudOn } from '../cloud';
import { onPhotosChanged, onSync, removePhoto, sync, syncState, type SyncState } from '../sync';
import { openCloudDialog } from './cloudDialog';
import { processFile } from '../image';
import { builtinIds, drawThumb } from '../builtin/render';

const LONG_PRESS_MS = 800;
const MODE_KEY = 'mode';
type Mode = 'puzzle' | 'color';

export const galleryScreen: Screen = (root, _route, nav) => {
  let disposed = false;
  let urls: string[] = [];

  root.innerHTML = `
    <div class="gallery">
      <div class="modes">
        <button class="mode" data-mode="puzzle"><span class="ic">🧩</span>Пазли</button>
        <button class="mode" data-mode="color"><span class="ic">🎨</span>Розмальовки</button>
      </div>
      <div class="grid"></div>
      <div class="parents">
        <p class="hint-text">Для батьків: «+» додає фото з галереї, 📷 — знімає нове, а щоб видалити фото — натисніть і потримайте його.</p>
        <div class="parent-btns">
          <button class="cloud-btn">☁️ Сімейна хмара</button>
          <button class="clear-all hidden">🗑️ Видалити всі фото <small>(потримайте)</small></button>
        </div>
        <p class="sync-status"></p>
      </div>
      <div class="busy hidden"><span>📷</span></div>
    </div>`;
  const grid = root.querySelector<HTMLDivElement>('.grid')!;
  const busy = root.querySelector<HTMLDivElement>('.busy')!;

  let mode: Mode = localStorage.getItem(MODE_KEY) === 'color' ? 'color' : 'puzzle';
  const modeBtns = root.querySelectorAll<HTMLButtonElement>('.mode');
  const showMode = () => modeBtns.forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
  modeBtns.forEach((b) =>
    b.addEventListener('click', () => {
      mode = b.dataset.mode as Mode;
      localStorage.setItem(MODE_KEY, mode);
      showMode();
      load();
    }),
  );
  showMode();

  // Family cloud: status line, reload when photos arrive, sync on open.
  const status = root.querySelector<HTMLParagraphElement>('.sync-status')!;
  const showStatus = (st: SyncState) => {
    status.textContent = cloudOn() ? (st.error ? `☁️ ${st.error}` : st.busy ? `☁️ ${st.text}` : '') : '';
  };
  showStatus(syncState());
  const offSync = onSync(showStatus);
  onPhotosChanged(() => !disposed && load());
  root.querySelector('.cloud-btn')!.classList.toggle('hidden', !cloudConfigured());
  root.querySelector('.cloud-btn')!.addEventListener('click', () => openCloudDialog(() => !disposed && load()));
  sync();

  // Parents only: hold, then confirm. A tap just wiggles the button.
  const clearAll = root.querySelector<HTMLButtonElement>('.clear-all')!;
  attachPress(
    clearAll,
    () => {
      clearAll.classList.remove('wiggle');
      void clearAll.offsetWidth;
      clearAll.classList.add('wiggle');
    },
    async () => {
      const n = (await listPhotos()).filter((p) => p.id !== 'demo').length;
      if (!n) return;
      if (!confirm(`Видалити всі завантажені фото (${n})? Розмальовки й прогрес пазлів цих фото теж зникнуть. Це не можна скасувати.`)) return;
      busy.classList.remove('hidden');
      try {
        for (const p of await listPhotos()) if (p.id !== 'demo') await removePhoto(p.id);
      } catch (err) {
        console.error(err);
        alert('Не вдалося видалити все: немає зв’язку з хмарою. Спробуйте пізніше.');
      }
      busy.classList.add('hidden');
      load();
    },
  );

  async function load() {
    const [photos, progress, painted] = await Promise.all([listPhotos(), getProgress(), paintedIds()]);
    if (disposed) return;
    urls.forEach(URL.revokeObjectURL);
    urls = [];
    grid.innerHTML = '';
    clearAll.classList.toggle('hidden', !photos.some((p) => p.id !== 'demo'));

    // Two tiles: Android hides the camera in the picker when `multiple` is set,
    // so the camera gets its own input with `capture`.
    const addTile = (html: string, extra: string, setup: (i: HTMLInputElement) => void) => {
      const add = document.createElement('label');
      add.className = `tile add ${extra}`;
      add.innerHTML = html;
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      input.hidden = true;
      setup(input);
      input.addEventListener('change', () => {
        onFiles(input.files).finally(() => (input.value = ''));
      });
      add.append(input);
      grid.append(add);
    };
    addTile('<span>+</span><small>🖼️</small>', '', (i) => (i.multiple = true));
    addTile('<span>📷</span>', 'camera', (i) => i.setAttribute('capture', 'environment'));

    photos.forEach((p, i) => {
      const url = URL.createObjectURL(p.thumb);
      urls.push(url);
      const tile = document.createElement('button');
      tile.className = 'tile';
      tile.style.setProperty('--i', String(i + 1));
      tile.innerHTML = `<img src="${url}" alt="">`;
      const started = mode === 'puzzle' ? progress?.photoId === p.id : painted.has(p.id);
      if (started) tile.insertAdjacentHTML('beforeend', `<span class="badge">${mode === 'puzzle' ? '▶' : '🎨'}</span>`);
      const open = () => nav.go(mode === 'puzzle' ? { s: 'setup', id: p.id } : { s: 'color', id: p.id });
      attachPress(tile, open, async () => {
        tile.classList.add('deleting');
        // Let the outline paint before the blocking dialog.
        await new Promise((r) => setTimeout(r, 50));
        if (confirm(p.cloud && cloudOn() ? 'Видалити це фото? Воно зникне й на інших пристроях сім’ї.' : 'Видалити це фото?')) {
          try {
            await removePhoto(p.id);
          } catch (err) {
            console.error(err);
            alert('Немає зв’язку з хмарою — спробуйте видалити пізніше.');
          }
          load();
        } else tile.classList.remove('deleting');
      });
      grid.append(tile);
    });

    // Ready-made pictures: always there, can't be deleted.
    const head = document.createElement('div');
    head.className = 'section';
    head.textContent = '⭐ Готові картинки';
    grid.append(head);
    builtinIds().forEach((id, i) => {
      const tile = document.createElement('button');
      tile.className = 'tile ready';
      tile.style.setProperty('--i', String(photos.length + i + 2));
      const c = document.createElement('canvas');
      drawThumb(c, id);
      tile.append(c);
      const started = mode === 'puzzle' ? progress?.photoId === id : painted.has(id);
      if (started) tile.insertAdjacentHTML('beforeend', `<span class="badge">${mode === 'puzzle' ? '▶' : '🎨'}</span>`);
      tile.addEventListener('click', () => nav.go(mode === 'puzzle' ? { s: 'setup', id } : { s: 'color', id }));
      grid.append(tile);
    });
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
    sync();
  }

  load();
  return () => {
    disposed = true;
    offSync();
    onPhotosChanged(() => {});
    urls.forEach(URL.revokeObjectURL);
  };
};

/** Tap → onTap, hold → onLong. A finger that moves (scrolling) cancels both. */
function attachPress(el: HTMLElement, onTap: () => void, onLong: () => void) {
  let timer = 0;
  let long = false;
  let sx = 0;
  let sy = 0;
  let shake = 0;
  const stop = () => {
    clearTimeout(timer);
    clearTimeout(shake);
    el.classList.remove('holding');
  };
  el.addEventListener('pointerdown', (e) => {
    long = false;
    sx = e.clientX;
    sy = e.clientY;
    // Start wiggling a bit before the delete question, so a parent sees the hold works.
    shake = window.setTimeout(() => el.classList.add('holding'), LONG_PRESS_MS * 0.35);
    timer = window.setTimeout(() => {
      long = true;
      el.classList.remove('holding');
      onLong();
    }, LONG_PRESS_MS);
  });
  el.addEventListener('pointermove', (e) => {
    if (Math.hypot(e.clientX - sx, e.clientY - sy) > 12) stop();
  });
  const cancel = stop;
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
