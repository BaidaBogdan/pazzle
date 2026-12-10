// Built-in pictures, drawn as vector shapes on a 1200×900 canvas. The same shapes give a
// coloured picture (for puzzles) and a clean outline (for colouring), so no model is needed.

export interface Shape {
  p: Path2D;
  /** Fill colour; 'ink' = dark in both modes (pupils); none = outline only. */
  fill?: string;
  /** Background: filled in the coloured picture only, no outline. */
  bg?: boolean;
  /** Outline width multiplier (0 = no outline). */
  w?: number;
}

export interface Picture {
  id: string;
  emoji: string;
  shapes: () => Shape[];
}

export const PIC_W = 1200;
export const PIC_H = 900;
export const INK = '#2f2d3d';
const LINE = 9;

// ---------- shape helpers ----------
const C = (cx: number, cy: number, r: number) => {
  const p = new Path2D();
  p.arc(cx, cy, r, 0, Math.PI * 2);
  return p;
};
const E = (cx: number, cy: number, rx: number, ry: number, rot = 0) => {
  const p = new Path2D();
  p.ellipse(cx, cy, rx, ry, rot, 0, Math.PI * 2);
  return p;
};
const R = (x: number, y: number, w: number, h: number, r = 0) => {
  const p = new Path2D();
  if (r) p.roundRect(x, y, w, h, r);
  else p.rect(x, y, w, h);
  return p;
};
const P = (...pts: number[]) => {
  const p = new Path2D();
  p.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) p.lineTo(pts[i], pts[i + 1]);
  p.closePath();
  return p;
};
const D = (d: string) => new Path2D(d);
/** Five-point star. */
const star = (cx: number, cy: number, r: number) => {
  const pts: number[] = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    pts.push(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  return P(...pts);
};
/** Fluffy cloud as one outline. */
const cloud = (x: number, y: number, s: number) =>
  D(
    `M${x} ${y} a${40 * s} ${40 * s} 0 0 1 ${60 * s} ${-45 * s} a${55 * s} ${55 * s} 0 0 1 ${100 * s} ${-10 * s}` +
      ` a${45 * s} ${45 * s} 0 0 1 ${70 * s} ${45 * s} a${35 * s} ${35 * s} 0 0 1 ${-10 * s} ${70 * s}` +
      ` h${-200 * s} a${35 * s} ${35 * s} 0 0 1 ${-20 * s} ${-60 * s} Z`,
  );
/** Flower: petals, centre and stem. */
const flower = (x: number, y: number, r: number, petal: string, out: Shape[]) => {
  out.push({ p: D(`M${x} ${y} L${x} ${y + r * 5}`), w: 0.8 });
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2 - Math.PI / 2;
    out.push({ p: C(x + Math.cos(a) * r, y + Math.sin(a) * r, r * 0.8), fill: petal });
  }
  out.push({ p: C(x, y, r * 0.6), fill: '#ffd23f' });
};
const bg = (color: string): Shape => ({ p: R(0, 0, PIC_W, PIC_H), fill: color, bg: true });

export const PICTURES: Picture[] = [
  {
    id: 'cat',
    emoji: '🐱',
    shapes: () => [
      bg('#cdeeff'),
      { p: R(-20, 690, 1240, 240), fill: '#ffd8a8' },
      { p: C(1000, 730, 85), fill: '#ff6fa1' },
      { p: D('M940 690 Q 1000 740 1070 700 M935 760 Q 1000 790 1075 750 M960 660 Q 990 730 960 805'), w: 0.7 },
      { p: D('M800 650 C 990 650 1050 430 935 360 C 900 340 875 385 905 400 C 980 450 950 595 800 595 Z'), fill: '#ffa94d' },
      { p: E(640, 600, 200, 150), fill: '#ffa94d' },
      { p: E(640, 640, 110, 90), fill: '#fff1dc' },
      { p: P(395, 320, 385, 170, 490, 262), fill: '#ffa94d' },
      { p: P(550, 262, 655, 170, 645, 320), fill: '#ffa94d' },
      { p: P(410, 290, 405, 210, 460, 262), fill: '#ffb3c7', w: 0.6 },
      { p: P(580, 262, 635, 210, 630, 290), fill: '#ffb3c7', w: 0.6 },
      { p: C(520, 400, 150), fill: '#ffa94d' },
      { p: E(460, 380, 24, 32), fill: 'ink' },
      { p: E(580, 380, 24, 32), fill: 'ink' },
      { p: C(468, 368, 8), fill: '#fff', w: 0 },
      { p: C(588, 368, 8), fill: '#fff', w: 0 },
      { p: P(503, 432, 537, 432, 520, 452), fill: '#ff8fab', w: 0.7 },
      { p: D('M520 452 Q 520 478 492 478 M520 452 Q 520 478 548 478'), w: 0.7 },
      { p: D('M440 445 L 335 430 M440 462 L 340 478 M600 445 L 705 430 M600 462 L 700 478'), w: 0.5 },
      { p: E(555, 738, 58, 34), fill: '#ffa94d' },
      { p: E(725, 738, 58, 34), fill: '#ffa94d' },
    ],
  },
  {
    id: 'fish',
    emoji: '🐠',
    shapes: () => {
      const s: Shape[] = [
        bg('#8fd3ff'),
        { p: D('M-10 790 Q 300 730 600 785 T 1210 770 L1210 910 L-10 910 Z'), fill: '#ffe08a' },
        { p: D('M140 790 C 100 680 190 620 140 520 C 200 600 150 680 190 790 Z'), fill: '#5fb35a' },
        { p: D('M1010 780 C 970 660 1060 600 1010 470 C 1080 570 1030 660 1070 780 Z'), fill: '#5fb35a' },
        { p: D('M1080 785 C 1060 700 1120 660 1100 590 C 1150 650 1110 710 1130 785 Z'), fill: '#7bc96f' },
        { p: P(760, 430, 935, 290, 905, 430, 935, 570), fill: '#ff7043' },
        { p: D('M470 300 Q 560 170 690 300 Z'), fill: '#ff7043' },
        { p: D('M500 560 Q 560 650 640 560 Z'), fill: '#ff7043' },
        { p: E(560, 430, 240, 150), fill: '#ffb347' },
        { p: D('M590 290 Q 650 430 590 572 L 650 566 Q 710 430 650 292 Z'), fill: '#fff' },
        { p: D('M700 310 Q 750 430 700 550 L 740 530 Q 780 430 740 330 Z'), fill: '#fff' },
        { p: C(420, 400, 44), fill: '#fff' },
        { p: C(412, 404, 22), fill: 'ink' },
        { p: C(420, 396, 7), fill: '#fff', w: 0 },
        { p: D('M340 470 Q 370 495 400 475'), w: 0.8 },
      ];
      for (const [x, y, r] of [[260, 300, 30], [220, 210, 20], [270, 140, 14], [880, 170, 26], [930, 100, 16]])
        s.push({ p: C(x, y, r), fill: '#e6f7ff' });
      s.push({ p: star(400, 830, 40), fill: '#ff8fab' });
      s.push({ p: E(760, 840, 50, 26), fill: '#ffd0a0' });
      return s;
    },
  },
  {
    id: 'car',
    emoji: '🚗',
    shapes: () => [
      bg('#cdeeff'),
      { p: C(1060, 140, 80), fill: '#ffd23f' },
      { p: cloud(150, 210, 1), fill: '#fff' },
      { p: cloud(640, 170, 0.8), fill: '#fff' },
      { p: R(-20, 700, 1240, 230), fill: '#9aa0ad' },
      { p: R(60, 790, 160, 26, 13), fill: '#fff', w: 0.6 },
      { p: R(420, 790, 160, 26, 13), fill: '#fff', w: 0.6 },
      { p: R(780, 790, 160, 26, 13), fill: '#fff', w: 0.6 },
      {
        p: D('M170 650 L 170 530 Q 180 485 235 478 L 385 470 L 475 365 Q 495 342 530 342 L 765 342 Q 795 342 815 368 L 905 470 L 985 482 Q 1035 492 1035 545 L 1035 650 Z'),
        fill: '#e53935',
      },
      { p: P(505, 375, 645, 375, 645, 465, 430, 465), fill: '#d6f1ff' },
      { p: P(675, 375, 775, 375, 848, 465, 675, 465), fill: '#d6f1ff' },
      { p: D('M660 475 L 660 640'), w: 0.8 },
      { p: R(690, 500, 46, 14, 7), fill: '#ffd23f', w: 0.6 },
      { p: E(1012, 530, 16, 26), fill: '#ffe08a' },
      { p: R(165, 560, 40, 30, 8), fill: '#ff8a5b', w: 0.6 },
      { p: C(335, 650, 82), fill: '#4a4858' },
      { p: C(335, 650, 36), fill: '#e0e0e0' },
      { p: C(860, 650, 82), fill: '#4a4858' },
      { p: C(860, 650, 36), fill: '#e0e0e0' },
    ],
  },
  {
    id: 'butterfly',
    emoji: '🦋',
    shapes: () => {
      const s: Shape[] = [bg('#d6f5cf'), { p: D('M-10 760 Q 600 690 1210 760 L1210 910 L-10 910 Z'), fill: '#9bd77f' }];
      flower(150, 620, 34, '#ff6fa1', s);
      flower(1050, 640, 30, '#b56be0', s);
      flower(260, 720, 26, '#ffffff', s);
      flower(930, 730, 26, '#ff8a5b', s);
      s.push(
        { p: E(470, 330, 175, 135, -0.55), fill: '#ff8a5b' },
        { p: E(730, 330, 175, 135, 0.55), fill: '#ff8a5b' },
        { p: E(490, 560, 120, 95, 0.5), fill: '#ffd23f' },
        { p: E(710, 560, 120, 95, -0.5), fill: '#ffd23f' },
        { p: C(440, 320, 50), fill: '#fff' },
        { p: C(760, 320, 50), fill: '#fff' },
        { p: C(470, 570, 34), fill: '#ff6fa1' },
        { p: C(730, 570, 34), fill: '#ff6fa1' },
        { p: D('M585 255 Q 560 175 515 150 M615 255 Q 640 175 685 150'), w: 0.9 },
        { p: C(515, 150, 16), fill: 'ink' },
        { p: C(685, 150, 16), fill: 'ink' },
        { p: E(600, 470, 34, 175), fill: '#8d6e63' },
        { p: C(600, 285, 48), fill: '#8d6e63' },
        { p: C(583, 278, 9), fill: '#fff', w: 0 },
        { p: C(617, 278, 9), fill: '#fff', w: 0 },
        { p: D('M585 302 Q 600 315 615 302'), w: 0.5 },
      );
      return s;
    },
  },
  {
    id: 'rocket',
    emoji: '🚀',
    shapes: () => {
      const s: Shape[] = [bg('#3b4a86')];
      for (const [x, y, r] of [[150, 140, 40], [330, 300, 26], [180, 520, 32], [960, 150, 30], [1100, 380, 24], [820, 300, 20], [300, 760, 28]])
        s.push({ p: star(x, y, r), fill: '#ffd23f' });
      s.push(
        { p: E(1000, 700, 260, 60, -0.25), w: 1 },
        { p: C(1000, 700, 150), fill: '#b56be0' },
        { p: C(950, 650, 30), fill: '#9b4fcf', w: 0.6 },
        { p: C(1050, 760, 22), fill: '#9b4fcf', w: 0.6 },
        { p: D('M760 735 A 260 60 -14 0 0 1250 610'), w: 1 },
        { p: D('M540 640 Q 600 860 660 640 Z'), fill: '#ff8a5b' },
        { p: D('M565 640 Q 600 770 635 640 Z'), fill: '#ffd23f' },
        { p: P(480, 470, 380, 640, 480, 620), fill: '#e53935' },
        { p: P(720, 470, 820, 640, 720, 620), fill: '#e53935' },
        { p: D('M600 110 Q 725 250 725 470 L 725 645 L 475 645 L 475 470 Q 475 250 600 110 Z'), fill: '#f4f4f4' },
        { p: D('M600 110 Q 680 195 706 300 L 494 300 Q 520 195 600 110 Z'), fill: '#e53935' },
        { p: C(600, 400, 62), fill: '#8fd3ff' },
        { p: C(600, 400, 40), fill: '#cdeeff', w: 0.6 },
        { p: R(560, 520, 80, 90, 14), fill: '#ffd23f', w: 0.8 },
      );
      return s;
    },
  },
  {
    id: 'owl',
    emoji: '🦉',
    shapes: () => [
      bg('#cfe3ff'),
      { p: C(1060, 150, 75), fill: '#fff3b0' },
      { p: star(180, 150, 30), fill: '#ffd23f' },
      { p: star(320, 260, 20), fill: '#ffd23f' },
      { p: star(900, 300, 22), fill: '#ffd23f' },
      { p: R(-20, 720, 1240, 70, 30), fill: '#8d6e63' },
      { p: E(950, 700, 70, 30, -0.5), fill: '#7bc96f' },
      { p: E(230, 705, 70, 30, 0.5), fill: '#7bc96f' },
      { p: P(410, 290, 420, 150, 500, 245), fill: '#a47148' },
      { p: P(700, 245, 780, 150, 790, 290), fill: '#a47148' },
      { p: E(600, 460, 225, 265), fill: '#a47148' },
      { p: E(395, 520, 60, 150, 0.25), fill: '#8a5a35' },
      { p: E(805, 520, 60, 150, -0.25), fill: '#8a5a35' },
      { p: E(600, 545, 150, 170), fill: '#f0d2b0' },
      { p: D('M540 520 q 20 25 40 0 M620 520 q 20 25 40 0 M500 590 q 20 25 40 0 M580 590 q 20 25 40 0 M660 590 q 20 25 40 0 M540 660 q 20 25 40 0 M620 660 q 20 25 40 0'), w: 0.6 },
      { p: C(510, 370, 88), fill: '#fff' },
      { p: C(690, 370, 88), fill: '#fff' },
      { p: C(520, 380, 40), fill: 'ink' },
      { p: C(680, 380, 40), fill: 'ink' },
      { p: C(532, 366, 12), fill: '#fff', w: 0 },
      { p: C(692, 366, 12), fill: '#fff', w: 0 },
      { p: P(570, 450, 630, 450, 600, 505), fill: '#ffa94d' },
      { p: E(545, 725, 40, 20), fill: '#ffa94d' },
      { p: E(655, 725, 40, 20), fill: '#ffa94d' },
    ],
  },
  {
    id: 'cake',
    emoji: '🎂',
    shapes: () => {
      const s: Shape[] = [
        bg('#ffe3ef'),
        { p: R(-20, 740, 1240, 190), fill: '#d7a26c' },
        { p: E(600, 735, 360, 50), fill: '#ffffff' },
        { p: R(300, 480, 600, 250, 30), fill: '#ff8fab' },
        { p: D('M300 540 Q 300 480 360 480 L 840 480 Q 900 480 900 540 Q 860 600 820 545 Q 780 610 740 545 Q 700 610 660 545 Q 620 610 580 545 Q 540 610 500 545 Q 460 610 420 545 Q 380 610 340 545 Q 315 580 300 540 Z'), fill: '#fff6e9' },
        { p: R(390, 330, 420, 160, 26), fill: '#b5e48c' },
        { p: D('M390 380 Q 390 330 440 330 L 760 330 Q 810 330 810 380 Q 780 430 750 385 Q 720 435 690 385 Q 660 435 630 385 Q 600 435 570 385 Q 540 435 510 385 Q 480 435 450 385 Q 420 430 390 380 Z'), fill: '#fff6e9' },
      ];
      for (const x of [480, 600, 720]) {
        s.push({ p: R(x - 14, 220, 28, 115, 8), fill: x === 600 ? '#5bc0eb' : '#ffd23f' });
        s.push({ p: D(`M${x} 150 Q ${x + 30} 190 ${x} 215 Q ${x - 30} 190 ${x} 150 Z`), fill: '#ff8a5b' });
      }
      for (const x of [360, 470, 580, 690, 800]) s.push({ p: C(x + 20, 660, 22), fill: '#e53935' });
      s.push({ p: star(150, 200, 45), fill: '#ffd23f' }, { p: star(1050, 260, 38), fill: '#b56be0' }, { p: C(1000, 120, 26), fill: '#5bc0eb' }, { p: C(200, 420, 22), fill: '#7bc96f' });
      return s;
    },
  },
  {
    id: 'rainbow',
    emoji: '🌈',
    shapes: () => {
      const s: Shape[] = [bg('#cdeeff'), { p: C(1080, 140, 70), fill: '#ffd23f' }];
      const cols = ['#e53935', '#fb8c00', '#fdd835', '#7cb342', '#29b6f6', '#8e24aa'];
      const cx = 600;
      const cy = 760;
      cols.forEach((c, i) => {
        const ro = 520 - i * 60;
        const ri = ro - 60;
        const p = new Path2D();
        p.arc(cx, cy, ro, Math.PI, 0);
        p.lineTo(cx + ri, cy);
        p.arc(cx, cy, ri, 0, Math.PI, true);
        p.closePath();
        s.push({ p, fill: c });
      });
      s.push(
        { p: D('M-10 770 Q 300 700 600 760 T 1210 750 L1210 910 L-10 910 Z'), fill: '#7bc96f' },
        { p: cloud(60, 770, 1.1), fill: '#fff' },
        { p: cloud(880, 770, 1.1), fill: '#fff' },
      );
      flower(560, 830, 22, '#ff6fa1', s);
      flower(680, 840, 20, '#fff', s);
      return s;
    },
  },
];

export const BUILTIN_PREFIX = 'b:';
export const isBuiltin = (id: string) => id.startsWith(BUILTIN_PREFIX);
export const pictureOf = (id: string) => PICTURES.find((p) => BUILTIN_PREFIX + p.id === id);

/** Draw a picture into ctx sized w×h: coloured (for puzzles) or as an outline page. */
export function drawPicture(g: CanvasRenderingContext2D, pic: Picture, w: number, h: number, mode: 'color' | 'line') {
  const k = Math.min(w / PIC_W, h / PIC_H);
  g.save();
  g.fillStyle = '#fff';
  g.fillRect(0, 0, w, h);
  g.translate((w - PIC_W * k) / 2, (h - PIC_H * k) / 2);
  g.scale(k, k);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.strokeStyle = INK;
  for (const s of pic.shapes()) {
    if (s.bg) {
      if (mode === 'color' && s.fill) {
        g.fillStyle = s.fill;
        g.fill(s.p);
      }
      continue;
    }
    if (s.fill) {
      g.fillStyle = s.fill === 'ink' ? INK : mode === 'color' ? s.fill : '#fff';
      g.fill(s.p);
    }
    const lw = s.w ?? 1;
    if (lw > 0) {
      g.lineWidth = LINE * lw;
      g.stroke(s.p);
    }
  }
  g.restore();
}
