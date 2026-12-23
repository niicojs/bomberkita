import '@fontsource/outfit/latin-400.css';
import '@fontsource/outfit/latin-ext-400.css';
import '@fontsource/outfit/latin-500.css';
import '@fontsource/outfit/latin-ext-500.css';
import '@fontsource/outfit/latin-600.css';
import '@fontsource/outfit/latin-ext-600.css';
import '@fontsource/outfit/latin-700.css';
import '@fontsource/outfit/latin-ext-700.css';
import '@fontsource/outfit/latin-800.css';
import '@fontsource/outfit/latin-ext-800.css';
import '@fontsource/press-start-2p/latin-400.css';
import '@fontsource/press-start-2p/latin-ext-400.css';
import '@fontsource/silkscreen/latin-400.css';
import '@fontsource/silkscreen/latin-ext-400.css';
import '@fontsource/silkscreen/latin-700.css';
import '@fontsource/silkscreen/latin-ext-700.css';
import './style.css';

import { normalizeRoomCode } from '../shared/protocol.ts';
import { sound } from './audio/sound.ts';
import { LandingPage } from './ui/landing.ts';
import type { Page } from './ui/page.ts';
import { RoomPage } from './ui/room.ts';

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) throw new Error('Élément #app introuvable');

let currentPage: Page | null = null;
let pendingAutoJoin: string | null = null;

type Route = { name: 'home' } | { name: 'room'; code: string };

function parseRoute(pathname: string): Route {
  const match = /^\/salon\/([^/]+)\/?$/i.exec(pathname);
  if (match) {
    let raw = match[1] ?? '';
    try {
      raw = decodeURIComponent(raw);
    } catch {
      // On garde la valeur brute.
    }
    return { name: 'room', code: normalizeRoomCode(raw) };
  }
  return { name: 'home' };
}

function render(): void {
  const route = parseRoute(window.location.pathname);
  currentPage?.destroy();
  currentPage = null;

  app!.className = route.name === 'home' ? 'app app--home' : 'app app--room';
  app!.replaceChildren();

  if (route.name === 'home') {
    document.title = 'Kita Boom — bomberman multijoueur';
    currentPage = new LandingPage(app!, {
      onOpenRoom: (code, autoJoin) => openRoom(code, autoJoin),
    });
  } else {
    document.title = `Salon ${route.code} · Kita Boom`;
    const autoJoin = pendingAutoJoin === route.code;
    pendingAutoJoin = null;
    currentPage = new RoomPage(app!, route.code, autoJoin, {
      onHome: () => goHome(),
    });
  }
  window.scrollTo(0, 0);
}

function navigate(path: string, replace = false): void {
  if (replace) window.history.replaceState(null, '', path);
  else window.history.pushState(null, '', path);
  render();
}

function openRoom(code: string, autoJoin: boolean): void {
  pendingAutoJoin = autoJoin ? code : null;
  navigate(`/salon/${code}`);
}

function goHome(): void {
  pendingAutoJoin = null;
  if (window.location.pathname === '/' || window.location.pathname === '') {
    render();
    return;
  }
  navigate('/');
}

window.addEventListener('popstate', () => render());

// L'audio ne peut démarrer qu'après un geste utilisateur.
const unlockAudio = (): void => {
  sound.unlock();
  window.removeEventListener('pointerdown', unlockAudio, true);
  window.removeEventListener('keydown', unlockAudio, true);
};
window.addEventListener('pointerdown', unlockAudio, true);
window.addEventListener('keydown', unlockAudio, true);

sound.setScene('menu');
render();
