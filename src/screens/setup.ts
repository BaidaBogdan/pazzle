import type { Route, Screen } from '../router';
import { getPhoto, getProgress } from '../storage';
import { COUNTS, gridFor } from '../puzzle/grid';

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
      b.innerHTML = `<div class="pv" style="aspect-ratio:${ratio}">▶</div><span class="num">${
        progress.rows * progress.cols
      }</span>`;
      b.addEventListener('click', () => nav.go({ s: 'game', id: photo.id, resume: true }));
      opts.append(b);
    }

    for (const n of COUNTS) {
      const [rows, cols] = gridFor(n, photo.w, photo.h);
      const b = document.createElement('button');
      b.className = 'opt';
      b.innerHTML = `
        <div class="pv" style="aspect-ratio:${ratio};background-image:url(${url});
          grid-template-columns:repeat(${cols},1fr);grid-template-rows:repeat(${rows},1fr)">
          ${'<i></i>'.repeat(n)}
        </div>
        <span class="num">${n}</span>`;
      b.addEventListener('click', () => nav.go({ s: 'game', id: photo.id, n }));
      opts.append(b);
    }
  })();

  return () => {
    disposed = true;
    if (url) URL.revokeObjectURL(url);
  };
};
