import { mulberry32 } from './grid';

type Pt = [number, number];
type Seg = [Pt, Pt, Pt, Pt]; // cubic bezier: start, cp1, cp2, end

/**
 * One classic jigsaw edge as cubic segments [cp1, cp2, end] in edge space:
 * t runs 0→1 along the edge, u is how far the knob sticks out (relative to the piece size).
 */
const TAB: [Pt, Pt, Pt][] = [
  [[0.2, 0], [0.33, 0], [0.38, 0]],
  [[0.43, 0], [0.45, 0.03], [0.44, 0.06]],
  [[0.43, 0.09], [0.35, 0.11], [0.35, 0.16]],
  [[0.35, 0.22], [0.42, 0.27], [0.5, 0.27]],
  [[0.58, 0.27], [0.65, 0.22], [0.65, 0.16]],
  [[0.65, 0.11], [0.57, 0.09], [0.56, 0.06]],
  [[0.55, 0.03], [0.57, 0], [0.62, 0]],
  [[0.67, 0], [0.8, 0], [1, 0]],
];
const TAB_HEIGHT = 0.27;

/** Knob edge from A to B; n is the unit direction the knob points to. */
function tabEdge(A: Pt, B: Pt, n: Pt, size: number, shift: number, k: number): Seg[] {
  const dx = B[0] - A[0];
  const dy = B[1] - A[1];
  const map = ([t, u]: Pt): Pt => {
    const tt = t + shift * Math.sin(Math.PI * t);
    const uu = u * size * k;
    return [A[0] + dx * tt + n[0] * uu, A[1] + dy * tt + n[1] * uu];
  };
  let prev = A;
  return TAB.map(([c1, c2, p]) => {
    const s: Seg = [prev, map(c1), map(c2), map(p)];
    prev = s[3];
    return s;
  });
}

const straight = (A: Pt, B: Pt): Seg[] => [
  [A, [A[0] + (B[0] - A[0]) / 3, A[1] + (B[1] - A[1]) / 3], [A[0] + ((B[0] - A[0]) * 2) / 3, A[1] + ((B[1] - A[1]) * 2) / 3], B],
];

const reversed = (segs: Seg[]): Seg[] => segs.map(([a, b, c, d]): Seg => [d, c, b, a]).reverse();

export interface PieceShape {
  r: number;
  c: number;
  /** Home position (top-left of the cell) in image pixels. */
  hx: number;
  hy: number;
  /** Outline in image pixel coordinates (at the home position). */
  path: Path2D;
}

export interface Cut {
  rows: number;
  cols: number;
  cw: number;
  ch: number;
  /** How far knobs can reach outside a cell. */
  margin: number;
  pieces: PieceShape[];
}

export function cutPuzzle(W: number, H: number, rows: number, cols: number, seed: number): Cut {
  const rnd = mulberry32(seed);
  const cw = W / cols;
  const ch = H / rows;
  const size = Math.min(cw, ch);
  const knob = () => ({ sign: rnd() < 0.5 ? 1 : -1, shift: (rnd() - 0.5) * 0.08, k: 0.9 + rnd() * 0.15 });

  // hEdges[r][c]: between row r and r+1. vEdges[r][c]: between col c and c+1.
  const hEdges: Seg[][][] = [];
  for (let r = 0; r < rows - 1; r++) {
    hEdges.push([]);
    for (let c = 0; c < cols; c++) {
      const { sign, shift, k } = knob();
      const y = (r + 1) * ch;
      hEdges[r].push(tabEdge([c * cw, y], [(c + 1) * cw, y], [0, sign], size, shift, k));
    }
  }
  const vEdges: Seg[][][] = [];
  for (let r = 0; r < rows; r++) {
    vEdges.push([]);
    for (let c = 0; c < cols - 1; c++) {
      const { sign, shift, k } = knob();
      const x = (c + 1) * cw;
      vEdges[r].push(tabEdge([x, r * ch], [x, (r + 1) * ch], [sign, 0], size, shift, k));
    }
  }

  const pieces: PieceShape[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x0 = c * cw;
      const y0 = r * ch;
      const x1 = x0 + cw;
      const y1 = y0 + ch;
      const segs = [
        ...(r === 0 ? straight([x0, y0], [x1, y0]) : hEdges[r - 1][c]),
        ...(c === cols - 1 ? straight([x1, y0], [x1, y1]) : vEdges[r][c]),
        ...(r === rows - 1 ? straight([x1, y1], [x0, y1]) : reversed(hEdges[r][c])),
        ...(c === 0 ? straight([x0, y1], [x0, y0]) : reversed(vEdges[r][c - 1])),
      ];
      const path = new Path2D();
      path.moveTo(...segs[0][0]);
      for (const [, c1, c2, p] of segs) path.bezierCurveTo(c1[0], c1[1], c2[0], c2[1], p[0], p[1]);
      path.closePath();
      pieces.push({ r, c, hx: x0, hy: y0, path });
    }
  }

  return { rows, cols, cw, ch, margin: size * (TAB_HEIGHT * 1.05 + 0.03), pieces };
}
