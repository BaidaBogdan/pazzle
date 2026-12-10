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
  /** Group id: pieces joined together share it and move as one. */
  g: number;
  z: number;
  /** Screen point the lifted group is scaled around (set while dragged). */
  lift?: [number, number];
  sprite: HTMLCanvasElement;
  anim?: { fx: number; fy: number; tx: number; ty: number; t0: number };
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** How close (fraction of piece size) a drop must be to snap into place. Generous for little hands. */
const SNAP = 0.4;
/** How close two neighbouring pieces must be (fraction of piece size) to join together. */
const JOIN = 0.3;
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
      g: saved?.pieces[i]?.g ?? i,
      z: i,
      sprite: document.createElement('canvas'),
    }));
    for (const p of pieces) if (p.placed) ((p.x = p.hx), (p.y = p.hy));
    const at = (r: number, c: number) =>
      r >= 0 && r < cut.rows && c >= 0 && c < cut.cols ? pieces[r * cut.cols + c] : undefined;
    const members = (p: Piece) => pieces.filter((q) => q.g === p.g);
    /** Loose pieces grouped by group id. */
    const looseGroups = () => {
      const m = new Map<number, Piece[]>();
      for (const p of pieces) if (!p.placed) m.set(p.g, [...(m.get(p.g) ?? []), p]);
      return [...m.values()];
    };
    /** Where a piece is (or is heading to, if it is animating). */
    const target = (p: Piece): [number, number] => (p.anim ? [p.anim.tx, p.anim.ty] : [p.x, p.y]);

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
      // Room for the top buttons (their size grows on a tablet).
      const btn = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--btn')) || 64;
      const top = btn + 24;
      const wasLandscape = landscape;
      landscape = vw >= vh;
      const groups = looseGroups();
      const nLoose = Math.max(groups.length, 1);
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
        if (!saved) scatter(groups);
      } else if (wasLandscape !== landscape) scatter(groups);
      groups.forEach(clampGroup);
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

    const bbox = (list: Piece[]) => {
      const xs = list.map((p) => p.x);
      const ys = list.map((p) => p.y);
      const x = Math.min(...xs);
      const y = Math.min(...ys);
      return { x, y, w: Math.max(...xs) + cw - x, h: Math.max(...ys) + ch - y };
    };
    const shift = (list: Piece[], dx: number, dy: number) => list.forEach((p) => ((p.x += dx), (p.y += dy)));

    /** Spread groups over the tray in a jittered grid, in random order. */
    function scatter(groups: Piece[][]) {
      const n = groups.length;
      if (!n) return;
      const best = trayGrid(tray.w, tray.h, n);
      const cellW = tray.w / best.c;
      const cellH = tray.h / best.r;
      const order = [...groups].sort(() => Math.random() - 0.5);
      order.forEach((grp, i) => {
        const col = i % best.c;
        const row = Math.floor(i / best.c);
        const cx = tray.x + cellW * (col + 0.5) + (Math.random() - 0.5) * cellW * 0.15;
        const cy = tray.y + cellH * (row + 0.5) + (Math.random() - 0.5) * cellH * 0.15;
        const b = bbox(grp);
        shift(grp, cx - (b.x + b.w / 2), cy - (b.y + b.h / 2));
      });
    }

    /** Keep a group on screen so it can always be grabbed. */
    function clampGroup(grp: Piece[]) {
      const b = bbox(grp);
      const inset = margin * 0.3;
      const axis = (lo: number, size: number, vLo: number, vSize: number) => {
        const L = vLo + inset;
        const R = vLo + vSize - inset;
        if (size > R - L || lo < L) return L - lo;
        return Math.min(0, R - (lo + size));
      };
      shift(grp, axis(b.x, b.w, view.x, view.w), axis(b.y, b.h, view.y, view.h));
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
        const a = p.anim;
        const k = Math.min(1, Math.max(0, (t - a.t0) / SNAP_MS));
        const e = 1 - (1 - k) ** 3;
        p.x = a.fx + (a.tx - a.fx) * e;
        p.y = a.fy + (a.ty - a.fy) * e;
        if (k < 1) animating = true;
        else {
          p.anim = undefined;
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

      // Placed pieces first, then loose groups bottom to top.
      for (const p of pieces) if (p.placed && !p.anim) drawPiece(p, false);
      const moving = new Map<number, Piece[]>();
      for (const p of pieces) if (!p.placed || p.anim) moving.set(p.g, [...(moving.get(p.g) ?? []), p]);
      const groups = [...moving.values()].sort(
        (a, b) => Math.max(...a.map((p) => p.z)) - Math.max(...b.map((p) => p.z)),
      );
      for (const grp of groups) {
        // Shadows first, then the pieces again on top so joined pieces show no inner shadow.
        for (const p of grp) drawPiece(p, true);
        if (grp.length > 1) for (const p of grp) drawPiece(p, false);
      }
    }

    function drawPiece(p: Piece, shadow: boolean) {
      const sw = p.sprite.width / dpr;
      const sh = p.sprite.height / dpr;
      const sx = ox + (p.x - margin) * scale;
      const sy = oy + (p.y - margin) * scale;
      g.save();
      if (shadow) {
        g.shadowColor = 'rgba(0,0,0,0.3)';
        g.shadowBlur = p.lift ? 16 : 6;
        g.shadowOffsetY = p.lift ? 8 : 3;
      }
      if (p.lift) {
        const [cx, cy] = p.lift;
        g.translate(cx, cy);
        g.scale(LIFT, LIFT);
        g.translate(-cx, -cy);
      }
      g.drawImage(p.sprite, sx, sy, sw, sh);
      g.restore();
    }

    // ---------- input ----------
    const drags = new Map<number, { p: Piece; grp: Piece[]; dx: number; dy: number }>();

    function hitTest(wx: number, wy: number): Piece | null {
      const free = pieces.filter((p) => !p.placed && !p.lift && !p.anim).sort((a, b) => b.z - a.z);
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
      const grp = members(p);
      zTop++;
      for (const q of grp) {
        q.z = zTop;
        q.lift = [e.clientX, e.clientY];
      }
      drags.set(e.pointerId, { p, grp, dx: wx - p.x, dy: wy - p.y });
      pickSound();
      requestDraw();
    }

    function onMove(e: PointerEvent) {
      const d = drags.get(e.pointerId);
      if (!d) return;
      const [wx, wy] = toWorld(e.clientX, e.clientY);
      shift(d.grp, wx - d.dx - d.p.x, wy - d.dy - d.p.y);
      for (const q of d.grp) q.lift = [e.clientX, e.clientY];
      requestDraw();
    }

    function onUp(e: PointerEvent) {
      const d = drags.get(e.pointerId);
      if (!d) return;
      drags.delete(e.pointerId);
      for (const q of d.grp) q.lift = undefined;
      drop(d.grp);
      persist();
      requestDraw();
    }

    /** After a drop: snap onto the board, or join neighbouring pieces anywhere on the table. */
    function drop(grp: Piece[]) {
      // Settle running animations so all maths uses final positions; remember what is on screen now.
      const shown = new Map(pieces.map((p) => [p, [p.x, p.y] as const]));
      for (const p of pieces) {
        if (!p.anim) continue;
        p.x = p.anim.tx;
        p.y = p.anim.ty;
        p.anim = undefined;
      }

      // Join with any neighbour lying in the right spot next to us (repeat: the group grows).
      let joined = false;
      for (let again = true; again; ) {
        again = false;
        outer: for (const m of grp) {
          for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
            const n = at(m.r + dr, m.c + dc);
            if (!n || n.placed || n.g === m.g || n.lift) continue;
            const ex = m.x + (n.hx - m.hx);
            const ey = m.y + (n.hy - m.hy);
            if (Math.hypot(n.x - ex, n.y - ey) > pieceSize * JOIN) continue;
            shift(grp, n.x - ex, n.y - ey);
            for (const q of grp) q.g = n.g;
            grp = members(n);
            const z = Math.max(...grp.map((q) => q.z));
            for (const q of grp) q.z = z;
            joined = again = true;
            break outer;
          }
        }
      }

      // Onto the board: close to home, or the whole picture is already assembled.
      const p = grp[0];
      const nearHome = Math.hypot(p.x - p.hx, p.y - p.hy) < Math.max(pieceSize * SNAP, 40 / scale);
      if (nearHome || grp.length === pieces.length) {
        for (const q of grp) {
          q.placed = true;
          q.x = q.hx;
          q.y = q.hy;
        }
        snapSound();
      } else {
        clampGroup(grp);
        if (joined) snapSound();
      }

      // Glide every piece that moved from where it was drawn to its final spot.
      const t0 = performance.now();
      let any = false;
      for (const q of pieces) {
        const [fx, fy] = shown.get(q)!;
        if (Math.abs(fx - q.x) < 0.01 && Math.abs(fy - q.y) < 0.01) continue;
        q.anim = { fx, fy, tx: q.x, ty: q.y, t0 };
        q.x = fx;
        q.y = fy;
        any = true;
      }
      if (!any) checkWin();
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
        pieces: pieces.map((p) => {
          const [x, y] = target(p);
          return { x, y, placed: p.placed, g: p.g };
        }),
      });
    }

    function checkWin() {
      if (won || pieces.some((p) => !p.placed || p.anim)) return;
      won = true;
      clearProgress();
      winSound();
      stopConfetti = confetti(fxcv, dpr);
      const cheer = document.createElement('div');
      cheer.className = 'cheer';
      cheer.textContent = ['🎉', '🌟', '🥳', '👏', '🏆'][(Math.random() * 5) | 0];
      root.querySelector('.game')!.append(cheer);
      setTimeout(() => cheer.remove(), 1700);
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
