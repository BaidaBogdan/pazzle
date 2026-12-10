import type { Route, Screen } from '../router';
import { clearProgress, getPhoto, getProgress, saveProgress, type Progress } from '../storage';
import { cutPuzzle, type Cut, type PieceShape } from '../puzzle/cut';
import { gridFor } from '../puzzle/grid';
import { confetti, pickSound, snapSound, unlockAudio, winSound } from '../fx';

type GameRoute = Extract<Route, { s: 'game' }>;

interface Piece extends PieceShape {
  /** Current top-left of the cell, in image pixels (world space). */
  x: number;
  y: number;
  placed: boolean;
  z: number;
  lifted: boolean;
  sprite: HTMLCanvasElement;
  anim?: { fx: number; fy: number; t0: number };
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** How close (fraction of piece size) a drop must be to snap into place. Generous for little hands. */
const SNAP = 0.4;
const SNAP_MS = 160;
const LIFT = 1.06;
const HINT_KEY = 'hint';

export const gameScreen: Screen<GameRoute> = (root, route, nav) => {
  const disposers: (() => void)[] = [];
  let disposed = false;

  root.innerHTML = `
    <div class="game">
      <canvas class="board"></canvas>
      <canvas class="fx"></canvas>
      <div class="topbar">
        <button class="btn-round home" aria-label="Додому">🏠</button>
        <button class="btn-round hint" aria-label="Підказка">👁️</button>
      </div>
      <div class="win hidden">
        <button class="btn-round again" aria-label="Ще раз">🔁</button>
        <button class="btn-round pics" aria-label="Інше фото">🖼️</button>
      </div>
    </div>`;
  const cv = root.querySelector<HTMLCanvasElement>('canvas.board')!;
  const fxcv = root.querySelector<HTMLCanvasElement>('canvas.fx')!;
  const hintBtn = root.querySelector<HTMLButtonElement>('.hint')!;
  const winBox = root.querySelector<HTMLDivElement>('.win')!;
  root.querySelector('.home')!.addEventListener('click', () => nav.home());
  root.querySelector('.pics')!.addEventListener('click', () => nav.home());

  (async () => {
    const photo = await getPhoto(route.id);
    if (disposed) return;
    if (!photo) return nav.home();
    const img = await createImageBitmap(photo.full);
    if (disposed) return img.close();
    disposers.push(() => img.close());

    let saved: Progress | null = route.resume ? ((await getProgress()) ?? null) : null;
    if (saved && saved.photoId !== photo.id) saved = null;
    let rows: number, cols: number, seed: number;
    if (saved) ({ rows, cols, seed } = saved);
    else {
      [rows, cols] = gridFor(route.n ?? 4, img.width, img.height);
      seed = (Math.random() * 2 ** 31) | 0;
    }
    if (disposed) return;
    root.querySelector('.again')!.addEventListener('click', () =>
      nav.replace({ s: 'game', id: photo.id, n: rows * cols }),
    );
    play(img, cutPuzzle(img.width, img.height, rows, cols, seed), photo.id, seed, saved);
  })();

  function play(img: ImageBitmap, cut: Cut, photoId: string, seed: number, saved: Progress | null) {
    const W = img.width;
    const H = img.height;
    const { cw, ch, margin } = cut;
    const pieceSize = Math.min(cw, ch);
    const g = cv.getContext('2d')!;
    const hitCtx = document.createElement('canvas').getContext('2d')!;

    let hint = localStorage.getItem(HINT_KEY) !== '0';
    let won = false;
    let zTop = 0;
    let dpr = 1;
    let vw = 0;
    let vh = 0;
    let scale = 1;
    let ox = 0;
    let oy = 0;
    let landscape: boolean | null = null;
    let tray: Rect = { x: 0, y: 0, w: 0, h: 0 };
    let view: Rect = { x: 0, y: 0, w: 0, h: 0 };
    let stopConfetti: (() => void) | null = null;

    const pieces: Piece[] = cut.pieces.map((s, i) => ({
      ...s,
      x: saved?.pieces[i]?.x ?? s.hx,
      y: saved?.pieces[i]?.y ?? s.hy,
      placed: saved?.pieces[i]?.placed ?? false,
      z: i,
      lifted: false,
      sprite: document.createElement('canvas'),
    }));
    for (const p of pieces) if (p.placed) ((p.x = p.hx), (p.y = p.hy));

    const updateHintBtn = () => hintBtn.classList.toggle('off', !hint);
    updateHintBtn();
    hintBtn.addEventListener('click', () => {
      hint = !hint;
      localStorage.setItem(HINT_KEY, hint ? '1' : '0');
      updateHintBtn();
      requestDraw();
    });

    // ---------- layout ----------
    function layout() {
      dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      vw = window.innerWidth;
      vh = window.innerHeight;
      for (const c of [cv, fxcv]) {
        c.width = Math.round(vw * dpr);
        c.height = Math.round(vh * dpr);
        c.style.width = `${vw}px`;
        c.style.height = `${vh}px`;
      }
      const pad = 16;
      const top = 88; // room for the top buttons
      const wasLandscape = landscape;
      landscape = vw >= vh;
      const loose = pieces.filter((p) => !p.placed);
      const nLoose = Math.max(loose.length, 1);
      const split = (f: number): [Rect, Rect] =>
        landscape
          ? [
              { x: pad, y: top, w: (vw - pad * 3) * f, h: vh - top - pad },
              { x: pad * 2 + (vw - pad * 3) * f, y: pad, w: (vw - pad * 3) * (1 - f), h: vh - pad * 2 },
            ]
          : [
              { x: pad, y: top, w: vw - pad * 2, h: (vh - top - pad * 2) * f },
              { x: pad, y: top + (vh - top - pad * 2) * f + pad, w: vw - pad * 2, h: (vh - top - pad * 2) * (1 - f) },
            ];
      // Choose the board/tray split where both the board and the loose pieces are as big as possible.
      let area!: Rect;
      let trayS!: Rect;
      let bestScore = -1;
      for (let f = 0.4; f <= 0.701; f += 0.025) {
        const [a, t] = split(f);
        const s = Math.min(a.w / W, a.h / H);
        const fit = trayFit(t, nLoose, s);
        const score = Math.min(s, fit * 1.1);
        if (score > bestScore) [bestScore, area, trayS] = [score, a, t];
      }
      scale = Math.min(area.w / W, area.h / H);
      ox = area.x + (area.w - W * scale) / 2;
      oy = area.y + (area.h - H * scale) / 2;
      tray = toWorldRect(trayS);
      view = toWorldRect({ x: 0, y: 0, w: vw, h: vh });
      renderSprites();

      if (wasLandscape === null) {
        if (!saved) scatter(loose);
      } else if (wasLandscape !== landscape) scatter(loose);
      loose.forEach(clamp);
      requestDraw();
    }

    const toWorldRect = (r: Rect): Rect => ({ x: (r.x - ox) / scale, y: (r.y - oy) / scale, w: r.w / scale, h: r.h / scale });
    const toWorld = (cx: number, cy: number): [number, number] => [(cx - ox) / scale, (cy - oy) / scale];

    /** Best grid for n pieces (with their knobs) in a rect of size w×h, all in the same units as cw/ch. */
    function trayGrid(w: number, h: number, n: number) {
      const fw = cw + margin * 1.2;
      const fh = ch + margin * 1.2;
      let best = { c: 1, r: n, s: 0 };
      for (let c = 1; c <= n; c++) {
        const r = Math.ceil(n / c);
        const s = Math.min(w / c / fw, h / r / fh);
        if (s > best.s) best = { c, r, s };
      }
      return best;
    }
    /** Largest screen scale at which n pieces fit side by side in screen rect t. */
    const trayFit = (t: Rect, n: number, s: number) => trayGrid(t.w / s, t.h / s, n).s * s;

    /** Spread pieces over the tray in a jittered grid, in random order. */
    function scatter(list: Piece[]) {
      const n = list.length;
      if (!n) return;
      const best = trayGrid(tray.w, tray.h, n);
      const cellW = tray.w / best.c;
      const cellH = tray.h / best.r;
      const order = [...list].sort(() => Math.random() - 0.5);
      order.forEach((p, i) => {
        const col = i % best.c;
        const row = Math.floor(i / best.c);
        const cx = tray.x + cellW * (col + 0.5) + (Math.random() - 0.5) * cellW * 0.15;
        const cy = tray.y + cellH * (row + 0.5) + (Math.random() - 0.5) * cellH * 0.15;
        p.x = cx - cw / 2;
        p.y = cy - ch / 2;
      });
    }

    /** Keep a piece's centre on screen so it can always be grabbed. */
    function clamp(p: Piece) {
      const mx = Math.min(cw / 2 + margin * 0.3, view.w / 2);
      const my = Math.min(ch / 2 + margin * 0.3, view.h / 2);
      const cx = Math.min(Math.max(p.x + cw / 2, view.x + mx), view.x + view.w - mx);
      const cy = Math.min(Math.max(p.y + ch / 2, view.y + my), view.y + view.h - my);
      p.x = cx - cw / 2;
      p.y = cy - ch / 2;
    }

    /** Pre-render every piece at screen resolution (redone on resize). */
    function renderSprites() {
      const rs = scale * dpr;
      for (const p of pieces) {
        const s = p.sprite;
        s.width = Math.ceil((cw + 2 * margin) * rs);
        s.height = Math.ceil((ch + 2 * margin) * rs);
        const sg = s.getContext('2d')!;
        sg.setTransform(rs, 0, 0, rs, -(p.hx - margin) * rs, -(p.hy - margin) * rs);
        sg.save();
        sg.clip(p.path);
        sg.drawImage(img, 0, 0);
        sg.restore();
        sg.lineJoin = 'round';
        sg.lineWidth = 2 / scale;
        sg.strokeStyle = 'rgba(255,255,255,0.75)';
        sg.stroke(p.path);
        sg.lineWidth = 0.75 / scale;
        sg.strokeStyle = 'rgba(0,0,0,0.25)';
        sg.stroke(p.path);
      }
    }

    // ---------- drawing ----------
    let raf = 0;
    function requestDraw() {
      if (!raf && !disposed) raf = requestAnimationFrame(frame);
    }
    disposers.push(() => cancelAnimationFrame(raf));

    function frame(t: number) {
      raf = 0;
      let animating = false;
      for (const p of pieces) {
        if (!p.anim) continue;
        const k = Math.min(1, (t - p.anim.t0) / SNAP_MS);
        const e = 1 - (1 - k) ** 3;
        p.x = p.anim.fx + (p.hx - p.anim.fx) * e;
        p.y = p.anim.fy + (p.hy - p.anim.fy) * e;
        if (k < 1) animating = true;
        else {
          p.anim = undefined;
          p.x = p.hx;
          p.y = p.hy;
          checkWin();
        }
      }
      draw();
      if (animating) requestDraw();
    }

    function draw() {
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, vw, vh);

      // Board frame.
      const bx = ox;
      const by = oy;
      const bw = W * scale;
      const bh = H * scale;
      g.save();
      g.shadowColor = 'rgba(61,59,79,0.18)';
      g.shadowBlur = 18;
      g.shadowOffsetY = 6;
      g.fillStyle = '#fff';
      g.beginPath();
      g.roundRect(bx - 10, by - 10, bw + 20, bh + 20, 18);
      g.fill();
      g.restore();

      if (won) {
        g.drawImage(img, bx, by, bw, bh);
        return;
      }

      g.save();
      g.translate(bx, by);
      g.scale(scale, scale);
      if (hint) {
        g.globalAlpha = 0.28;
        g.drawImage(img, 0, 0);
        g.globalAlpha = 1;
      }
      g.lineWidth = 2 / scale;
      g.strokeStyle = 'rgba(61,59,79,0.22)';
      g.setLineDash([6 / scale, 5 / scale]);
      for (const p of pieces) if (!p.placed) g.stroke(p.path);
      g.restore();

      const order = [...pieces].sort((a, b) => Number(b.placed) - Number(a.placed) || a.z - b.z);
      for (const p of order) drawPiece(p);
    }

    function drawPiece(p: Piece) {
      const sw = p.sprite.width / dpr;
      const sh = p.sprite.height / dpr;
      let sx = ox + (p.x - margin) * scale;
      let sy = oy + (p.y - margin) * scale;
      g.save();
      if (!p.placed || p.anim) {
        g.shadowColor = 'rgba(0,0,0,0.3)';
        g.shadowBlur = p.lifted ? 16 : 6;
        g.shadowOffsetY = p.lifted ? 8 : 3;
      }
      if (p.lifted) {
        const cx = sx + sw / 2;
        const cy = sy + sh / 2;
        g.translate(cx, cy);
        g.scale(LIFT, LIFT);
        g.translate(-cx, -cy);
      }
      g.drawImage(p.sprite, sx, sy, sw, sh);
      g.restore();
    }

    // ---------- input ----------
    const drags = new Map<number, { p: Piece; dx: number; dy: number }>();

    function hitTest(wx: number, wy: number): Piece | null {
      const free = pieces.filter((p) => !p.placed && !p.lifted).sort((a, b) => b.z - a.z);
      for (const p of free) if (hitCtx.isPointInPath(p.path, wx - (p.x - p.hx), wy - (p.y - p.hy))) return p;
      // Forgiving fallback: anywhere in the piece's bounding box.
      for (const p of free) {
        if (wx >= p.x - margin && wx <= p.x + cw + margin && wy >= p.y - margin && wy <= p.y + ch + margin) return p;
      }
      return null;
    }

    function onDown(e: PointerEvent) {
      unlockAudio();
      if (won) return;
      const [wx, wy] = toWorld(e.clientX, e.clientY);
      const p = hitTest(wx, wy);
      if (!p) return;
      cv.setPointerCapture(e.pointerId);
      p.lifted = true;
      p.z = ++zTop;
      drags.set(e.pointerId, { p, dx: wx - p.x, dy: wy - p.y });
      pickSound();
      requestDraw();
    }

    function onMove(e: PointerEvent) {
      const d = drags.get(e.pointerId);
      if (!d) return;
      const [wx, wy] = toWorld(e.clientX, e.clientY);
      d.p.x = wx - d.dx;
      d.p.y = wy - d.dy;
      requestDraw();
    }

    function onUp(e: PointerEvent) {
      const d = drags.get(e.pointerId);
      if (!d) return;
      drags.delete(e.pointerId);
      const p = d.p;
      p.lifted = false;
      const dist = Math.hypot(p.x - p.hx, p.y - p.hy);
      if (dist < Math.max(pieceSize * SNAP, 40 / scale)) {
        p.placed = true;
        p.anim = { fx: p.x, fy: p.y, t0: performance.now() };
        snapSound();
      } else clamp(p);
      persist();
      requestDraw();
    }

    cv.addEventListener('pointerdown', onDown);
    cv.addEventListener('pointermove', onMove);
    cv.addEventListener('pointerup', onUp);
    cv.addEventListener('pointercancel', onUp);

    // ---------- progress & win ----------
    function persist() {
      if (won) return;
      saveProgress({
        photoId,
        rows: cut.rows,
        cols: cut.cols,
        seed,
        pieces: pieces.map((p) => ({ x: p.x, y: p.y, placed: p.placed })),
      });
    }

    function checkWin() {
      if (won || pieces.some((p) => !p.placed || p.anim)) return;
      won = true;
      clearProgress();
      winSound();
      stopConfetti = confetti(fxcv, dpr);
      winBox.classList.remove('hidden');
      requestDraw();
    }
    disposers.push(() => stopConfetti?.());

    const onResize = () => layout();
    window.addEventListener('resize', onResize);
    disposers.push(() => window.removeEventListener('resize', onResize));

    layout();
    // A resumed game might already be complete.
    if (pieces.every((p) => p.placed)) checkWin();
  }

  return () => {
    disposed = true;
    disposers.forEach((f) => f());
  };
};
