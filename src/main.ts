import './style.css';
import type { Nav, Route } from './router';
import { galleryScreen } from './screens/gallery';
import { setupScreen } from './screens/setup';
import { gameScreen } from './screens/game';
import { colorScreen } from './screens/color';
import { addPhoto, listPhotos, pruneOldLines, requestPersist } from './storage';
import { makeDemoPhoto } from './image';
import { tapSound, unlockAudio } from './fx';
import { registerSW } from 'virtual:pwa-register';

const app = document.getElementById('app')!;
let cleanup: (() => void) | null = null;

interface HState {
  route: Route;
  depth: number;
}

function render(route: Route) {
  cleanup?.();
  app.innerHTML = '';
  switch (route.s) {
    case 'gallery':
      cleanup = galleryScreen(app, route, nav);
      break;
    case 'setup':
      cleanup = setupScreen(app, route, nav);
      break;
    case 'game':
      cleanup = gameScreen(app, route, nav);
      break;
    case 'color':
      cleanup = colorScreen(app, route, nav);
      break;
  }
}

const depth = () => (history.state as HState | null)?.depth ?? 0;

const nav: Nav = {
  go(route) {
    history.pushState({ route, depth: depth() + 1 } satisfies HState, '');
    render(route);
  },
  replace(route) {
    history.replaceState({ route, depth: depth() } satisfies HState, '');
    render(route);
  },
  home() {
    const d = depth();
    if (d > 0) history.go(-d);
    else nav.replace({ s: 'gallery' });
  },
};

window.addEventListener('popstate', (e) => {
  render((e.state as HState | null)?.route ?? { s: 'gallery' });
});

// Block browser gestures that would break play on a tablet.
document.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('gesturestart', (e) => e.preventDefault());

// Every button answers with a little sound (and unlocks audio on the first touch).
document.addEventListener(
  'pointerdown',
  (e) => {
    unlockAudio();
    if ((e.target as Element).closest?.('button, .tile.add')) tapSound();
  },
  true,
);

// Offline support. When a new version has been downloaded it takes over and the page reloads
// at once, so the tablet never keeps showing the previous version.
registerSW({ immediate: true });

async function boot() {
  requestPersist();
  pruneOldLines().catch(console.error);
  if (!localStorage.getItem('seeded')) {
    try {
      if ((await listPhotos()).length === 0) await addPhoto(await makeDemoPhoto());
      localStorage.setItem('seeded', '1');
    } catch (err) {
      console.error(err);
    }
  }
  history.replaceState({ route: { s: 'gallery' }, depth: 0 } satisfies HState, '');
  render({ s: 'gallery' });
}

boot();
