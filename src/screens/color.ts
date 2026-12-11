import type { Route, Screen } from '../router';
import { getLines, getPaint, getPhoto, saveLines, savePaint, type Lines } from '../storage';
import { clearFill, fillRegion, fillScratch, grow } from '../coloring/lineart';
import { pickSound, unlockAudio } from '../fx';
import { isBuiltin } from '../builtin/pictures';
import { builtinLines } from '../builtin/render';
import { computeLines } from '../coloring/compute';
import { cloudOn, isMaker } from '../cloud';
import { shareLines, tryCloudLines } from '../sync';

/** Brush sizes are defined for a page of this size. */
const WORK_MAX = 1152;
const COLORS = [
  '#E53935', '#FB8C00', '#FDD835', '#7CB342',
  '#2E7D32', '#29B6F6', '#1E5FD0', '#8E24AA',
  '#F06292', '#FFCC99', '#8D6E63', '#424242',
];
/** Brush diameters at WORK_MAX resolution. */
const SIZES = [12, 28, 56];
const UNDO_MAX = 12;

type Tool = 'fill' | 'brush' | 'eraser';

export const colorScreen: Screen<Extract<Route, { s: 'color' }>> = (root, route, nav) => {
  let disposed = false;
  const disposers: (() => void)[] = [];

  root.innerHTML = `
    <div class="color-screen">
      <div class="stage"><canvas class="paint"></canvas><canvas class="lines"></canvas></div>
      <div class="toolbar">
        <div class="row">
          <button class="btn-round home" aria-label="Додому">🏠</button>
          <button class="btn-round undo" aria-label="Назад">↩️</button>
        </div>
        <div class="row">
          <button class="btn-round tool" data-tool="fill" aria-label="Заливка">🪣</button>
          <button class="btn-round tool" data-tool="brush" aria-label="Пензель">🖌️</button>
          <button class="btn-round tool" data-tool="eraser" aria-label="Гумка">🧽</button>
        </div>
        <div class="row sizes">
          ${SIZES.map((_, i) => `<button class="btn-round size" data-size="${i}"><i style="width:${10 + i * 13}px;height:${10 + i * 13}px"></i></button>`).join('')}
        </div>
        <div class="palette">
          ${COLORS.map((c) => `<button class="swatch" data-color="${c}" style="background:${c}"></button>`).join('')}
        </div>
        <div class="row">
          <button class="btn-round save" aria-label="Зберегти картинку">💾</button>
          <button class="btn-round clear hold" aria-label="Очистити (потримай)">🗑️</button>
        </div>
      </div>
      <div class="busy"><span>🎨</span><p class="busy-text hidden">Готую розмальовку…</p>
        <button class="dlg-btn make-here hidden">Готувати на цьому пристрої (довго)</button></div>
    </div>`;
  const stage = root.querySelector<HTMLDivElement>('.stage')!;
  const paint = root.querySelector<HTMLCanvasElement>('canvas.paint')!;
  const linesCv = root.querySelector<HTMLCanvasElement>('canvas.lines')!;
  const busy = root.querySelector<HTMLDivElement>('.busy')!;
  root.querySelector('.home')!.addEventListener('click', () => nav.home());

  (async () => {
    const photo = await getPhoto(route.id);
    if (disposed) return;
    if (!photo) return nav.home();
    let lines: Lines | null | undefined = isBuiltin(photo.id) ? builtinLines(photo.id) : await getLines(photo.id);
    if (!lines) {
      const text = root.querySelector<HTMLParagraphElement>('.busy-text')!;
      text.classList.remove('hidden');
      // Made on another device already?
      if (cloudOn()) lines = await tryCloudLines(photo.id).catch(() => null);
      // A slow tablet waits for the phone instead of running the neural network itself.
      if (!lines && cloudOn() && !isMaker()) {
        text.textContent = 'Розмальовка ще готується на телефоні 📱';
        lines = await waitForCloud(photo.id);
        if (disposed) return;
        text.textContent = 'Готую розмальовку…';
      }
      if (!lines) {
        lines = await computeLines(photo.full);
        if (disposed) return;
        await saveLines(photo.id, lines);
        shareLines(photo.id, lines).catch(console.warn);
      }
    }
    const saved = await getPaint(photo.id);
    if (disposed) return;
    await start(photo.id, lines, saved);
    busy.classList.add('hidden');
  })();

  /** Poll the cloud until the outlines are ready, or until "make it here" is pressed (→ null). */
  function waitForCloud(id: string): Promise<Lines | null> {
    const here = root.querySelector<HTMLButtonElement>('.make-here')!;
    here.classList.remove('hidden');
    return new Promise((resolve) => {
      let timer = 0;
      const done = (l: Lines | null) => {
        clearTimeout(timer);
        here.classList.add('hidden');
        resolve(l);
      };
      here.addEventListener('click', () => done(null), { once: true });
      const poll = async () => {
        if (disposed) return done(null);
        // A stuck request must not stop the waiting for good.
        const l = await Promise.race([
          tryCloudLines(id).catch(() => null),
          new Promise<null>((r) => setTimeout(() => r(null), 30_000)),
        ]);
        if (l) return done(l);
        timer = window.setTimeout(poll, 10_000);
      };
      timer = window.setTimeout(poll, 10_000);
      disposers.push(() => clearTimeout(timer));
    });
  }

  async function start(photoId: string, { w, h, mask, alpha, colors }: Lines, saved: Blob | undefined) {
    for (const c of [paint, linesCv]) {
      c.width = w;
      c.height = h;
    }
    const pg = paint.getContext('2d', { willReadFrequently: true })!;
    pg.fillStyle = '#fff';
    pg.fillRect(0, 0, w, h);
    if (saved) {
      const b = await createImageBitmap(saved);
      pg.drawImage(b, 0, 0, w, h);
      b.close();
    }
    const lg = linesCv.getContext('2d')!;
    const li = lg.createImageData(w, h);
    for (let i = 0; i < alpha.length; i++) {
      if (!alpha[i]) continue;
      li.data[i * 4] = li.data[i * 4 + 1] = li.data[i * 4 + 2] = 40;
      li.data[i * 4 + 3] = alpha[i];
    }
    // The bucket sees lines a bit thicker, so small gaps in a stroke don't let paint leak.
    // Drawn pictures have closed, clean lines and need no gap tolerance.
    const gap = isBuiltin(photoId) ? 1 : Math.max(2, Math.round(Math.max(w, h) / 400));
    const barrier = grow(mask, w, h, gap);
    const scratch = fillScratch(w * h);
    lg.putImageData(li, 0, 0);

    // ---------- toolbar ----------
    let tool: Tool = 'fill';
    let color = COLORS[0];
    let size = 1;
    const sizesRow = root.querySelector<HTMLDivElement>('.sizes')!;
    const toolbar = root.querySelector<HTMLDivElement>('.toolbar')!;
    const refresh = () => {
      toolbar.style.setProperty('--cur', color);
      root.querySelectorAll<HTMLElement>('.tool').forEach((b) => b.classList.toggle('active', b.dataset.tool === tool));
      root.querySelectorAll<HTMLElement>('.size').forEach((b) => b.classList.toggle('active', Number(b.dataset.size) === size));
      root.querySelectorAll<HTMLElement>('.swatch').forEach((b) => b.classList.toggle('active', b.dataset.color === color));
      sizesRow.classList.toggle('invisible', tool === 'fill');
    };
    root.querySelectorAll<HTMLElement>('.tool').forEach((b) =>
      b.addEventListener('click', () => ((tool = b.dataset.tool as Tool), refresh())),
    );
    root.querySelectorAll<HTMLElement>('.size').forEach((b) =>
      b.addEventListener('click', () => ((size = Number(b.dataset.size)), refresh())),
    );
    root.querySelectorAll<HTMLElement>('.swatch').forEach((b) =>
      b.addEventListener('click', () => {
        color = b.dataset.color!;
        if (tool === 'eraser') tool = 'fill';
        refresh();
      }),
    );
    refresh();

    // ---------- undo & saving ----------
    // Undo keeps only the changed rectangle, not the whole picture (cheap on a weak tablet).
    interface Patch {
      x: number;
      y: number;
      img: ImageData;
    }
    const undo: Patch[] = [];
    const pushPatch = (src: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number) => {
      const x = Math.max(0, Math.floor(x0));
      const y = Math.max(0, Math.floor(y0));
      const pw = Math.min(w, Math.ceil(x1) + 1) - x;
      const ph = Math.min(h, Math.ceil(y1) + 1) - y;
      if (pw <= 0 || ph <= 0) return;
      undo.push({ x, y, img: src.getImageData(x, y, pw, ph) });
      if (undo.length > UNDO_MAX) undo.shift();
    };
    const pushUndo = () => pushPatch(pg, 0, 0, w - 1, h - 1);
    root.querySelector('.undo')!.addEventListener('click', () => {
      const last = undo.pop();
      if (!last) return;
      pg.putImageData(last.img, last.x, last.y);
      scheduleSave();
    });
    // Clearing wipes the whole picture, so it needs a hold (a tap just wiggles the bin).
    const clearBtn = root.querySelector<HTMLButtonElement>('.clear')!;
    holdButton(clearBtn, () => {
      pushUndo();
      pg.fillStyle = '#fff';
      pg.fillRect(0, 0, w, h);
      scheduleSave();
    });
    root.querySelector('.save')!.addEventListener('click', () => {
      const out = document.createElement('canvas');
      out.width = w;
      out.height = h;
      const og = out.getContext('2d')!;
      og.drawImage(paint, 0, 0);
      og.drawImage(linesCv, 0, 0);
      out.toBlob((b) => {
        if (!b) return;
        const a = document.createElement('a');
        a.href = URL.createObjectURL(b);
        a.download = `rozmalovka-${new Date().toISOString().slice(0, 10)}.png`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      }, 'image/png');
    });

    let saveTimer = 0;
    const saveNow = () => {
      clearTimeout(saveTimer);
      saveTimer = 0;
      paint.toBlob((b) => b && savePaint(photoId, b), 'image/png');
    };
    const scheduleSave = () => {
      clearTimeout(saveTimer);
      saveTimer = window.setTimeout(saveNow, 1500);
    };
    disposers.push(() => saveTimer && saveNow());

    // ---------- layout ----------
    const layout = () => {
      const r = stage.getBoundingClientRect();
      const s = Math.min(r.width / w, r.height / h);
      for (const c of [paint, linesCv]) {
        c.style.width = `${w * s}px`;
        c.style.height = `${h * s}px`;
        c.style.left = `${(r.width - w * s) / 2}px`;
        c.style.top = `${(r.height - h * s) / 2}px`;
      }
    };
    const ro = new ResizeObserver(layout);
    ro.observe(stage);
    disposers.push(() => ro.disconnect());

    // ---------- painting ----------
    const toWork = (e: PointerEvent): [number, number] => {
      const r = paint.getBoundingClientRect();
      return [((e.clientX - r.left) / r.width) * w, ((e.clientY - r.top) / r.height) * h];
    };

    function fillAt(x: number, y: number) {
      let xi = Math.floor(x);
      let yi = Math.floor(y);
      // Tapped on (or right next to) a line: use the nearest open spot.
      if (barrier[yi * w + xi]) {
        let found = false;
        for (let r = 1; r <= gap * 4 && !found; r++)
          for (let dy = -r; dy <= r && !found; dy++)
            for (let dx = -r; dx <= r && !found; dx++) {
              const xx = xi + dx;
              const yy = yi + dy;
              if (xx >= 0 && yy >= 0 && xx < w && yy < h && !barrier[yy * w + xx]) ((xi = xx), (yi = yy), (found = true));
            }
        if (!found) return;
      }
      const f = fillRegion(mask, barrier, colors, w, h, xi, yi, gap, scratch);
      if (!f) return;
      // Work only on the filled area's rectangle.
      const bw = f.x1 - f.x0 + 1;
      const img = pg.getImageData(f.x0, f.y0, bw, f.y1 - f.y0 + 1);
      undo.push({ x: f.x0, y: f.y0, img: new ImageData(new Uint8ClampedArray(img.data), bw, img.height) });
      if (undo.length > UNDO_MAX) undo.shift();
      const [r, g, b] = [1, 3, 5].map((o) => parseInt(color.slice(o, o + 2), 16));
      const d = img.data;
      const q = scratch.queue;
      for (let k = 0; k < f.count; k++) {
        const i = q[k];
        const x = i % w;
        const o = (((i - x) / w - f.y0) * bw + (x - f.x0)) * 4;
        d[o] = r;
        d[o + 1] = g;
        d[o + 2] = b;
        d[o + 3] = 255;
      }
      clearFill(scratch, f.count);
      pg.putImageData(img, f.x0, f.y0);
      pickSound();
      scheduleSave();
    }

    /** A little ring at the tap, so the child sees where the paint went. */
    function ripple(e: PointerEvent) {
      const r = stage.getBoundingClientRect();
      const el = document.createElement('i');
      el.className = 'ripple';
      el.style.left = `${e.clientX - r.left}px`;
      el.style.top = `${e.clientY - r.top}px`;
      el.style.setProperty('--c', color);
      stage.append(el);
      setTimeout(() => el.remove(), 600);
    }

    let active: number | null = null;
    let last: [number, number] = [0, 0];
    // Picture before the current stroke (for undo) and the stroke's bounding box.
    const before = document.createElement('canvas');
    before.width = w;
    before.height = h;
    const bg = before.getContext('2d', { willReadFrequently: true })!;
    let box = [0, 0, 0, 0];
    const strokeThrough = (pts: [number, number][]) => {
      if (!pts.length) return;
      const lw = (SIZES[size] * Math.max(w, h)) / WORK_MAX;
      pg.strokeStyle = tool === 'eraser' ? '#fff' : color;
      pg.lineWidth = lw;
      pg.lineCap = pg.lineJoin = 'round';
      pg.beginPath();
      pg.moveTo(last[0], last[1]);
      for (const [x, y] of pts) {
        pg.lineTo(x, y);
        box = [Math.min(box[0], x - lw), Math.min(box[1], y - lw), Math.max(box[2], x + lw), Math.max(box[3], y + lw)];
      }
      pg.stroke();
      last = pts[pts.length - 1];
    };

    stage.addEventListener('pointerdown', (e) => {
      unlockAudio();
      if (active !== null) return; // one finger at a time; ignore palms
      const [x, y] = toWork(e);
      if (x < 0 || y < 0 || x >= w || y >= h) return;
      if (tool === 'fill') {
        ripple(e);
        return fillAt(x, y);
      }
      active = e.pointerId;
      try {
        stage.setPointerCapture(e.pointerId);
      } catch {
        /* synthetic pointer */
      }
      bg.clearRect(0, 0, w, h);
      bg.drawImage(paint, 0, 0);
      box = [x, y, x, y];
      last = [x, y];
      strokeThrough([[x + 0.01, y]]);
    });
    stage.addEventListener('pointermove', (e) => {
      if (e.pointerId !== active) return;
      const evs = e.getCoalescedEvents?.() ?? [];
      strokeThrough((evs.length ? evs : [e]).map(toWork));
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== active) return;
      active = null;
      pushPatch(bg, box[0], box[1], box[2], box[3]);
      scheduleSave();
    };
    stage.addEventListener('pointerup', end);
    stage.addEventListener('pointercancel', end);
  }

  return () => {
    disposed = true;
    disposers.forEach((f) => f());
  };
};

const HOLD_MS = 900;

/** Runs action only after the button is held for HOLD_MS; a short tap wiggles it instead. */
function holdButton(btn: HTMLButtonElement, action: () => void) {
  let raf = 0;
  let t0 = 0;
  const stop = () => {
    cancelAnimationFrame(raf);
    raf = 0;
    btn.style.setProperty('--p', '0');
  };
  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    try {
      btn.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic pointer */
    }
    t0 = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / HOLD_MS);
      btn.style.setProperty('--p', String(p));
      if (p >= 1) {
        stop();
        action();
        navigator.vibrate?.(40);
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  });
  const release = () => {
    if (!raf) return;
    stop();
    btn.classList.remove('wiggle');
    void btn.offsetWidth; // restart the animation
    btn.classList.add('wiggle');
  };
  btn.addEventListener('pointerup', release);
  btn.addEventListener('pointercancel', stop);
}
