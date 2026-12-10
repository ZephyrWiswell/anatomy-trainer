import { unitStats } from '../quiz/stats.ts';
import { isDue } from '../srs/scheduler.ts';
import { backupOverdue, exportBackup, importBackup } from '../storage/backup.ts';
import type { App, Cleanup } from './app.ts';
import { dayKey, downloadText, h } from './dom.ts';

export function renderHome(app: App): Cleanup {
  const page = h('main', { className: 'page' });
  const notice = h('div', { className: 'banner error', hidden: true });
  function showNotice(text: string): void {
    notice.hidden = false;
    notice.textContent = text;
  }
  app.root.append(page);
  void draw();

  function exportButton(label: string): HTMLButtonElement {
    return h('button', {
      textContent: label,
      onclick: async () => {
        try {
          const now = new Date();
          downloadText(`anatomy-trainer-backup-${dayKey(now)}.json`, await exportBackup(app.store, now));
          void draw();
        } catch {
          showNotice("Couldn't create the backup file.");
        }
      },
    });
  }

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
    const status = h('span', { className: 'muted' });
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
          setTimeout(() => void draw(), 1200);
        } catch (e) {
          status.textContent = (e as Error).message;
        }
      };
      status.replaceChildren(`Replace all current progress with ${chosen.name}? `, replace, ' ', cancel);
    };
    return h('span', { className: 'row' }, h('button', { textContent: 'Import backup', onclick: () => file.click() }), file, status);
  }

  async function draw(): Promise<void> {
    const [progress, settings] = await Promise.all([app.store.allProgress(), app.store.getSettings()]);
    const now = new Date();
    page.replaceChildren(
      h('h1', { textContent: 'Anatomy Trainer' }),
      h('p', { className: 'muted', textContent: 'Pick the units to study, then name each structure.' }),
      notice,
    );

    if (!app.viewer) {
      page.append(h('div', { className: 'banner error', textContent: "3D graphics aren't available in this browser, so studying is disabled. You can still export or import backups." }));
    }
    if (!app.store.persistent) {
      page.append(h('div', { className: 'banner error', textContent: "This browser isn't saving progress. Export a backup before you close the tab." }));
    } else if (progress.size > 0 && backupOverdue(settings, now)) {
      page.append(h('div', { className: 'banner' }, "It's been a week or more since your last backup.", exportButton('Export now')));
    }

    const boxes: HTMLInputElement[] = [];
    const list = h('div', { className: 'unit-list' });
    const all = h('input', { type: 'checkbox' });
    list.append(h('label', {}, all, h('span', { className: 'title', textContent: 'Everything' })));
    for (const unit of app.units) {
      const stats = unitStats(unit.items, progress);
      const due = unit.items.filter((i) => {
        const p = progress.get(i.id);
        return p !== undefined && isDue(p.card, now);
      }).length;
      const box = h('input', { type: 'checkbox', value: unit.id });
      boxes.push(box);
      list.append(
        h('label', {}, box, h('span', {},
          h('div', { className: 'title', textContent: unit.title }),
          h('div', { className: 'stats', textContent: `${due} due · ${stats.fresh} new · ${stats.learning} learning · ${stats.mastered} mastered` }),
        )),
      );
    }

    const start = h('button', { className: 'primary', textContent: 'Start studying', disabled: true });
    const sync = () => {
      start.disabled = !app.viewer || !boxes.some((b) => b.checked);
      all.checked = boxes.length > 0 && boxes.every((b) => b.checked);
    };
    all.onchange = () => {
      for (const b of boxes) b.checked = all.checked;
      sync();
    };
    for (const b of boxes) b.onchange = sync;

    const lenient = h('input', { type: 'radio', name: 'mode', value: 'lenient', checked: settings.mode === 'lenient' });
    const strict = h('input', { type: 'radio', name: 'mode', value: 'strict', checked: settings.mode === 'strict' });
    const newPerDay = h('input', { type: 'number', min: '0', max: '500', value: String(settings.newPerDay) });
    newPerDay.onchange = async () => {
      const n = Math.max(0, Math.min(500, Math.round(Number(newPerDay.value) || 0)));
      newPerDay.value = String(n);
      try {
        await app.store.putSettings({ ...(await app.store.getSettings()), newPerDay: n });
      } catch {
        showNotice("Couldn't save that setting.");
      }
    };

    start.onclick = async () => {
      const mode = strict.checked ? 'strict' : 'lenient';
      try {
        await app.store.putSettings({ ...(await app.store.getSettings()), mode });
      } catch {
        // A failed save shouldn't block studying.
      }
      app.go({ name: 'study', unitIds: boxes.filter((b) => b.checked).map((b) => b.value), mode });
    };

    const more = h('div', { className: 'row' },
      h('button', { textContent: 'Progress', onclick: () => app.go({ name: 'progress' }) }),
      exportButton('Export backup'),
      importControls(),
      h('button', { textContent: 'About & credits', onclick: () => app.go({ name: 'about' }) }),
    );
    if (import.meta.env.DEV) {
      more.append(
        h('button', { textContent: 'Landmark editor', onclick: () => app.go({ name: 'editor' }) }),
        h('button', { textContent: 'Quit', onclick: () => void quit() }),
      );
    }

    page.append(
      h('h2', { textContent: 'Units' }),
      list,
      h('h2', { textContent: 'Session' }),
      h('div', { className: 'row' }, h('label', {}, lenient, ' Lenient spelling'), h('label', {}, strict, ' Strict spelling')),
      h('p', {}, h('label', {}, 'New items per day ', newPerDay)),
      h('p', {}, start),
      h('h2', { textContent: 'More' }),
      more,
    );
  }

  return () => {};
}
