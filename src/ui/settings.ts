import { exportBackup, importBackup } from '../storage/backup.ts';
import { highQualityShading, setHighQualityShading } from '../viewer/shading.ts';
import type { App, Cleanup } from './app.ts';
import { accountBox } from './account.ts';
import { backHome, dayKey, downloadText, h } from './dom.ts';
import { setSoundOn, soundOn } from './sound.ts';
import { lightMode, setLightMode } from './theme.ts';

/** Downloads a backup file. Returns false (and reports) if it couldn't be created. */
export async function downloadBackup(app: App, onError: (text: string) => void): Promise<boolean> {
  try {
    const now = new Date();
    downloadText(`anatomy-trainer-backup-${dayKey(now)}.json`, await exportBackup(app.store, now));
    return true;
  } catch {
    onError("Couldn't create the backup file.");
    return false;
  }
}

export function renderSettings(app: App): Cleanup {
  const page = h('main', { className: 'page' });
  const notice = h('div', { className: 'banner error', role: 'alert', hidden: true });
  const showNotice = (text: string) => {
    notice.hidden = false;
    notice.textContent = text;
  };
  app.root.append(page);

  /** Shuts down the local server that the Anatomy Trainer launcher started. Progress is already saved. */
  async function quit(): Promise<void> {
    try {
      const res = await fetch('/__api/quit', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      if (!res.ok) throw new Error(String(res.status));
    } catch {
      showNotice("Couldn't stop the app. Close this tab and run \"npm run stop\" instead.");
      return;
    }
    page.replaceChildren(
      h('h1', { textContent: 'Anatomy Trainer has stopped' }),
      h('p', { className: 'muted', textContent: 'Your progress is saved. You can close this tab. Open Anatomy Trainer again to keep studying.' }),
    );
  }

  function importControls(): HTMLElement {
    const file = h('input', { type: 'file', accept: 'application/json,.json', hidden: true });
    const status = h('span', { className: 'muted', role: 'status' });
    file.onchange = async () => {
      const chosen = file.files?.[0];
      if (!chosen) return;
      let text: string;
      try {
        text = await chosen.text();
      } catch {
        file.value = '';
        showNotice("Couldn't read that file.");
        return;
      }
      file.value = '';
      const replace = h('button', { className: 'primary', textContent: 'Replace my progress' });
      const cancel = h('button', { textContent: 'Cancel', onclick: () => status.replaceChildren() });
      replace.onclick = async () => {
        try {
          const count = await importBackup(app.store, text);
          status.textContent = `Imported ${count} items.`;
        } catch (e) {
          status.textContent = (e as Error).message;
        }
      };
      status.replaceChildren(`Replace all current progress with ${chosen.name}? `, replace, ' ', cancel);
    };
    return h('span', { className: 'row' }, h('button', { textContent: 'Import backup', onclick: () => file.click() }), file, status);
  }

  const account = accountBox(app);

  void (async () => {
    const settings = await app.store.getSettings();
    const save = async (change: Partial<typeof settings>) => {
      try {
        await app.store.putSettings({ ...(await app.store.getSettings()), ...change });
      } catch {
        showNotice("Couldn't save that setting.");
      }
    };

    const lenient = h('input', { type: 'radio', name: 'mode', value: 'lenient', checked: settings.mode === 'lenient' });
    const strict = h('input', { type: 'radio', name: 'mode', value: 'strict', checked: settings.mode === 'strict' });
    lenient.onchange = strict.onchange = () => void save({ mode: strict.checked ? 'strict' : 'lenient' });

    const newPerDay = h('input', { type: 'number', min: '0', max: '500', value: String(settings.newPerDay) });
    newPerDay.onchange = () => {
      const n = Math.max(0, Math.min(500, Math.round(Number(newPerDay.value) || 0)));
      newPerDay.value = String(n);
      void save({ newPerDay: n });
    };

    /** A switch that's remembered on this device only. */
    const deviceSwitch = (checked: boolean, set: (on: boolean) => void) => {
      const box = h('input', { type: 'checkbox', checked });
      box.onchange = () => {
        try {
          set(box.checked);
        } catch {
          showNotice("Couldn't save that setting.");
        }
      };
      return box;
    };
    const shading = deviceSwitch(highQualityShading(), setHighQualityShading);
    const sound = deviceSwitch(soundOn(), setSoundOn);
    const light = deviceSwitch(lightMode(), setLightMode);

    const backupStatus = h('span', { className: 'muted', role: 'status' });
    const exportBtn = h('button', {
      textContent: 'Export backup',
      onclick: async () => {
        if (await downloadBackup(app, showNotice)) backupStatus.textContent = 'Saved to your downloads.';
      },
    });

    const more = h('div', { className: 'row' },
      h('button', { textContent: 'Progress details', onclick: () => app.go({ name: 'progress' }) }),
      h('button', { textContent: 'About & credits', onclick: () => app.go({ name: 'about' }) }),
      h('button', { textContent: 'Privacy policy', onclick: () => app.go({ name: 'privacy' }) }),
      h('button', { textContent: 'Terms of use', onclick: () => app.go({ name: 'terms' }) }),
    );
    if (import.meta.env.DEV) {
      more.append(
        h('button', { textContent: 'Landmark editor', onclick: () => app.go({ name: 'editor' }) }),
        h('button', { textContent: 'Quit', onclick: () => void quit() }),
      );
    }

    page.append(
      backHome(app),
      h('h1', { textContent: 'Settings' }),
      notice,
      h('h2', { textContent: 'Studying' }),
      h('div', { className: 'row', role: 'radiogroup', ariaLabel: 'Spelling' }, h('label', {}, lenient, ' Lenient spelling'), h('label', {}, strict, ' Strict spelling')),
      h('p', {}, h('label', {}, 'New items per day ', newPerDay)),
      h('p', {}, h('label', {}, sound, ' Sounds when typing and getting it right')),
      h('p', {}, h('label', {}, light, ' Light mode')),
      h('p', {}, h('label', {}, shading, ' High-quality shading')),
      h('p', { className: 'muted small', textContent: 'Soft shadows in grooves and hollows. Turn this off on this device if the 3D view feels slow.' }),
      h('h2', { textContent: 'Sync across devices' }),
      account.el,
      h('h2', { textContent: 'Backup' }),
      h('p', { className: 'muted', textContent: 'A backup file holds all your progress. Import it on another device or browser to pick up where you left off.' }),
      h('div', { className: 'row' }, exportBtn, importControls(), backupStatus),
      h('h2', { textContent: 'More' }),
      more,
    );
  })();

  return () => account.stop();
}
