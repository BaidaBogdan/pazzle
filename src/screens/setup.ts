import type { Route, Screen } from '../router';
import { getPhoto, getProgress } from '../storage';
import { COUNTS, gridFor } from '../puzzle/grid';

/** Colour per difficulty, easy (green) to hard (purple). */
const LEVELS = ['#5cbf4f', '#8cc63f', '#f2b705', '#f39c12', '#ff7043', '#e8508c', '#9b59b6'];

export const setupScreen: Screen<Extract<Route, { s: 'setup' }>> = (root, route, nav) => {
  let disposed = false;
  let url = '';

  root.innerHTML = `
    <div class="setup">
      <header><button class="btn-round back" aria-label="Назад">⬅️</button></header>
      <div class="opts"></div>
    </div>`;
  root.querySelector('.back')!.addEventListener('click', () => history.back());
  const opts = root.querySelector<HTMLDivElement>('.opts')!;

  (async () => {
    const [photo, progress] = await Promise.all([getPhoto(route.id), getProgress()]);
    if (disposed) return;
    if (!photo) return nav.home();
    url = URL.createObjectURL(photo.thumb);
    const ratio = `${photo.w} / ${photo.h}`;

    if (progress?.photoId === photo.id) {
      const b = document.createElement('button');
      b.className = 'opt resume';
      b.style.setProperty('--i', '0');
      b.innerHTML = `<div class="pv" style="aspect-ratio:${ratio}">▶</div><span class="num">${
        progress.rows * progress.cols
      }</span><span class="stars"></span>`;
      b.addEventListener('click', () => nav.go({ s: 'game', id: photo.id, resume: true }));
      opts.append(b);
    }

    COUNTS.forEach((n, i) => {
      const [rows, cols] = gridFor(n, photo.w, photo.h);
      const b = document.createElement('button');
      b.className = 'opt';
      b.style.setProperty('--i', String(i + 1));
      b.style.setProperty('--lvl', LEVELS[Math.min(i, LEVELS.length - 1)]);
      b.innerHTML = `
        <div class="pv" style="aspect-ratio:${ratio};background-image:url(${url});
          grid-template-columns:repeat(${cols},1fr);grid-template-rows:repeat(${rows},1fr)">
          ${'<i></i>'.repeat(n)}
        </div>
        <span class="num">${n}</span>
        <span class="stars">${'⭐'.repeat(Math.ceil((i + 1) / 2))}</span>`;
      b.addEventListener('click', () => nav.go({ s: 'game', id: photo.id, n }));
      opts.append(b);
    });
  })();

  return () => {
    disposed = true;
    if (url) URL.revokeObjectURL(url);
  };
};
