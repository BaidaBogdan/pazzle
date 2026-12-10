// Sounds are synthesised with WebAudio, so the app needs no audio files.
let ac: AudioContext | null = null;

export function unlockAudio() {
  try {
    ac ??= new AudioContext();
    if (ac.state === 'suspended') ac.resume();
  } catch {
    /* no audio */
  }
}

function tone(freq: number, at: number, dur: number, type: OscillatorType = 'sine', vol = 0.2) {
  if (!ac) return;
  const t = ac.currentTime + at;
  const o = ac.createOscillator();
  const g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(ac.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

/** Soft "pop" for any button press. */
export function tapSound() {
  tone(880, 0, 0.06, 'sine', 0.06);
  tone(1320, 0.02, 0.05, 'sine', 0.03);
}

export function pickSound() {
  tone(520, 0, 0.08, 'sine', 0.08);
}

export function snapSound() {
  tone(700, 0, 0.12, 'triangle', 0.25);
  tone(1050, 0.06, 0.14, 'triangle', 0.2);
  navigator.vibrate?.(25);
}

export function winSound() {
  [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, i * 0.13, 0.3, 'triangle', 0.22));
}

interface Bit {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  w: number;
  h: number;
  color: string;
}

const COLORS = ['#ff8a5b', '#5bc0eb', '#7bc96f', '#ffd23f', '#ff6fa1', '#9b59b6'];

/** Confetti burst on a dedicated overlay canvas (CSS-pixel sized, dpr-scaled). */
export function confetti(canvas: HTMLCanvasElement, dpr: number, durationMs = 4000): () => void {
  const g = canvas.getContext('2d')!;
  const W = canvas.width / dpr;
  const H = canvas.height / dpr;
  const bits: Bit[] = Array.from({ length: 160 }, () => ({
    x: W / 2 + (Math.random() - 0.5) * W * 0.3,
    y: H * 0.45,
    vx: (Math.random() - 0.5) * 16,
    vy: -Math.random() * 16 - 6,
    rot: Math.random() * Math.PI,
    vr: (Math.random() - 0.5) * 0.4,
    w: 8 + Math.random() * 8,
    h: 5 + Math.random() * 6,
    color: COLORS[(Math.random() * COLORS.length) | 0],
  }));
  const t0 = performance.now();
  let raf = 0;
  const frame = (t: number) => {
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    if (t - t0 > durationMs) return;
    for (const b of bits) {
      b.vy += 0.4;
      b.vx *= 0.99;
      b.x += b.vx;
      b.y += b.vy;
      b.rot += b.vr;
      g.save();
      g.translate(b.x, b.y);
      g.rotate(b.rot);
      g.fillStyle = b.color;
      g.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
      g.restore();
    }
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  return () => {
    cancelAnimationFrame(raf);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
  };
}
