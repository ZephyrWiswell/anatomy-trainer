import './styles.css';
import { loadUnits } from './content/load.ts';
import { memoryStore, openStore, type Store } from './storage/store.ts';
import { renderAbout } from './ui/about.ts';
import type { App, Cleanup, Screen } from './ui/app.ts';
import { renderBuild } from './ui/build.ts';
import { renderChallenge, renderChallenges, renderNewChallenge } from './ui/challenges.ts';
import { renderExplore } from './ui/explore.ts';
import { renderFind } from './ui/find.ts';
import { renderHome } from './ui/home.ts';
import { renderPrivacy, renderTerms } from './ui/legal.ts';
import { renderPracticalResults, renderPracticalSetup } from './ui/practical.ts';
import { renderProgress } from './ui/progress.ts';
import { renderSettings } from './ui/settings.ts';
import { challengeFromHash, challengeHash } from './sync/challenges.ts';
import { SyncManager } from './sync/sync.ts';
import { renderStudy } from './ui/study.ts';
import { applyTheme } from './ui/theme.ts';
import { Viewer } from './viewer/viewer.ts';

/** Pages with their own address (…/#privacy), so they can be linked to and opened in a new tab. */
const LINKED = ['about', 'privacy', 'terms'] as const;
const linkedScreen = (): Screen | null => {
  const name = LINKED.find((n) => location.hash === `#${n}`);
  if (name) return { name };
  const id = challengeFromHash(location.hash);
  return id ? { name: 'challenge', id } : null;
};
const hashFor = (screen: Screen): string =>
  screen.name === 'challenge' ? challengeHash(screen.id) : LINKED.some((n) => n === screen.name) ? `#${screen.name}` : '';

const TITLES: Partial<Record<Screen['name'], string>> = {
  study: 'Study', explore: 'Explore', find: 'Find it', build: 'Build the skeleton', 'practical-setup': 'Timed practical', 'practical-results': 'Practical results', progress: 'Progress', settings: 'Settings', challenges: 'Challenges', 'challenge-new': 'Challenge a friend', challenge: 'Challenge', about: 'About & credits', privacy: 'Privacy policy', terms: 'Terms of use',
};

function initialScreen(): Screen {
  const linked = linkedScreen();
  if (linked) return linked;
  try {
    if (import.meta.env.DEV && sessionStorage.getItem('anatomy-editor')) return { name: 'editor' };
  } catch {
    // storage blocked
  }
  return { name: 'home' };
}

async function start(): Promise<void> {
  applyTheme();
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

  // Firebase is only downloaded once someone has signed in on this device or opens a challenge.
  const sync = new SyncManager(store, () => import.meta.env.MODE === 'demo'
    ? import('./sync/demo.ts').then((m) => m.createDemoBackend())
    : import('./sync/firebase.ts').then((m) => m.createFirebaseBackend()));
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
      const first = root.childElementCount === 0;
      currentScreen = screen;
      const hash = hashFor(screen);
      if (location.hash !== hash) history.replaceState(null, '', location.pathname + location.search + hash);
      document.title = TITLES[screen.name] ? `${TITLES[screen.name]} · Anatomy Trainer` : 'Anatomy Trainer';
      cleanup?.();
      cleanup = undefined;
      root.replaceChildren();
      switch (screen.name) {
        case 'home':
          cleanup = renderHome(app);
          break;
        case 'study':
          cleanup = renderStudy(app, screen);
          break;
        case 'explore':
          cleanup = renderExplore(app);
          break;
        case 'find':
          cleanup = renderFind(app, screen.unitIds, screen.challenge);
          break;
        case 'build':
          cleanup = renderBuild(app);
          break;
        case 'practical-setup':
          cleanup = renderPracticalSetup(app);
          break;
        case 'practical-results':
          cleanup = renderPracticalResults(app, screen.results, screen.options);
          break;
        case 'challenges':
          cleanup = renderChallenges(app);
          break;
        case 'challenge-new':
          cleanup = renderNewChallenge(app, screen.draft);
          break;
        case 'challenge':
          cleanup = renderChallenge(app, screen.id);
          break;
        case 'progress':
          cleanup = renderProgress(app);
          break;
        case 'about':
          cleanup = renderAbout(app);
          break;
        case 'privacy':
          cleanup = renderPrivacy(app);
          break;
        case 'terms':
          cleanup = renderTerms(app);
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
      if (!first) {
        // The button that was pressed is gone, so keyboards and screen readers continue from the new page.
        window.scrollTo(0, 0);
        const main = root.querySelector('main');
        if (main) {
          main.tabIndex = -1;
          main.focus({ preventScroll: true });
        }
      }
    },
  };
  app.go(initialScreen());
  window.addEventListener('hashchange', () => {
    const linked = linkedScreen();
    if (linked) app.go(linked);
    else if (hashFor(currentScreen)) app.go({ name: 'home' });
  });
}

void start();
