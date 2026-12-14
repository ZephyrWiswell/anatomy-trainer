import './styles.css';
import { loadUnits } from './content/load.ts';
import { memoryStore, openStore, type Store } from './storage/store.ts';
import { renderAbout } from './ui/about.ts';
import type { App, Cleanup, Screen } from './ui/app.ts';
import { renderHome } from './ui/home.ts';
import { renderProgress } from './ui/progress.ts';
import { renderSettings } from './ui/settings.ts';
import { SyncManager } from './sync/sync.ts';
import { renderStudy } from './ui/study.ts';
import { Viewer } from './viewer/viewer.ts';

function initialScreen(): Screen {
  try {
    if (import.meta.env.DEV && sessionStorage.getItem('anatomy-editor')) return { name: 'editor' };
  } catch {
    // storage blocked
  }
  return { name: 'home' };
}

async function start(): Promise<void> {
  const root = document.getElementById('app')!;
  let store: Store;
  try {
    store = await openStore();
  } catch {
    store = memoryStore();
  }

  void navigator.storage?.persist?.().catch(() => {});

  let viewer: Viewer | null = null;
  try {
    viewer = new Viewer();
  } catch {
    // WebGL unavailable: home still works for backups
  }

  // Firebase is only downloaded once someone has signed in on this device.
  const sync = new SyncManager(store, () => import('./sync/firebase.ts').then((m) => m.createFirebaseBackend()));
  void sync.start();

  let cleanup: Cleanup | undefined;
  let currentScreen: Screen = { name: 'home' };
  const app: App = {
    units: loadUnits(),
    store,
    viewer,
    sync,
    root,
    go(screen: Screen) {
      currentScreen = screen;
      cleanup?.();
      cleanup = undefined;
      root.replaceChildren();
      switch (screen.name) {
        case 'home':
          cleanup = renderHome(app);
          break;
        case 'study':
          cleanup = renderStudy(app, screen.unitIds, screen.mode, screen.missed ?? false);
          break;
        case 'progress':
          cleanup = renderProgress(app);
          break;
        case 'about':
          cleanup = renderAbout(app);
          break;
        case 'settings':
          cleanup = renderSettings(app);
          break;
        case 'editor':
          void import('./ui/editor.ts').then((m) => {
            if (currentScreen.name === 'editor') cleanup = m.renderEditor(app);
          });
          break;
      }
    },
  };
  app.go(initialScreen());
}

void start();
