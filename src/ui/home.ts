import { unitsAt } from '../content/levels.ts';
import { upcomingReviews, backfillActivity, greeting, practicalGroups, type DayActivity } from '../quiz/activity.ts';
import { DAILY_SIZE, todaysDaily } from '../quiz/daily.ts';
import { MISSED_SESSION_SIZE, troubleItems, unitStats } from '../quiz/stats.ts';
import type { Unit } from '../content/types.ts';
import { isDue } from '../srs/scheduler.ts';
import { backupOverdue } from '../storage/backup.ts';
import type { ItemProgress, Settings } from '../storage/store.ts';
import type { App, Cleanup } from './app.ts';
import { dayKey, h } from './dom.ts';
import { examCard } from './exams.ts';
import './explore.css';
import { downloadBackup } from './settings.ts';
import { choice, practicalBars, practiceCalendar, progressRing } from './widgets.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
let lastHomeSync = 0;

/** This device's practice plus other devices' (from the last sync), per day. */
function combineActivity(own: Map<string, DayActivity>, remote: Map<string, DayActivity>): Map<string, DayActivity> {
  const out = new Map(own);
  for (const [date, r] of remote) {
    const o = out.get(date);
    out.set(date, { date, reviews: (o?.reviews ?? 0) + r.reviews, correct: (o?.correct ?? 0) + r.correct });
  }
  return out;
}

function ago(iso: string, now: Date): string {
  const mins = Math.floor((now.getTime() - new Date(iso).getTime()) / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} hr ago`;
  return `${Math.floor(hours / 24)} days ago`;
}

function syncText(state: string, lastSync: string | null, now: Date): string {
  if (state === 'syncing') return 'Syncing…';
  if (state === 'error') return 'Sync failed · will retry';
  return lastSync ? `Synced ${ago(lastSync, now)}` : 'Signed in · syncing soon';
}

function backupText(settings: Settings, now: Date): string {
  if (!settings.lastExport) return 'Never backed up';
  const last = new Date(settings.lastExport);
  if (Number.isNaN(last.getTime())) return 'Never backed up';
  const days = Math.floor((now.getTime() - last.getTime()) / DAY_MS);
  if (days <= 0) return 'Backed up today';
  return days === 1 ? 'Last backup yesterday' : `Last backup ${days} days ago`;
}

export function renderHome(app: App): Cleanup {
  const page = h('main', { className: 'page home' });
  const notice = h('div', { className: 'banner error', role: 'alert', hidden: true });
  const showNotice = (text: string) => {
    notice.hidden = false;
    notice.textContent = text;
  };
  app.root.append(page);
  let chooserOpen = false;
  void draw();

  /** Fills in the practice log once from existing progress, so the calendar isn't blank after upgrading. */
  async function backfillOnce(settings: Settings): Promise<Settings> {
    if (settings.activityBackfilled) return settings;
    const next = { ...settings, activityBackfilled: true };
    const [progress, activity] = await Promise.all([app.store.allProgress(), app.store.allActivity()]);
    if (activity.size === 0 && progress.size > 0) {
      await app.store.replaceAll([...progress.values()], next, backfillActivity(progress.values()));
    } else {
      await app.store.putSettings(next);
    }
    return next;
  }

  const dueCount = (items: { id: string }[], progress: Map<string, ItemProgress>, now: Date) =>
    items.filter((i) => {
      const p = progress.get(i.id);
      return p !== undefined && isDue(p.card, now);
    }).length;

  async function draw(): Promise<void> {
    let settings = await app.store.getSettings();
    try {
      settings = await backfillOnce(settings);
    } catch {
      // The calendar just starts empty if this fails.
    }
    const [progress, own, remote] = await Promise.all([app.store.allProgress(), app.store.allActivity(), app.store.allRemoteActivity()]);
    const activity = combineActivity(own, remote);
    const now = new Date();
    if (app.sync.user && now.getTime() - lastHomeSync > 60_000) {
      lastHomeSync = now.getTime();
      void app.sync.request();
    }
    const known = new Set(app.units.map((u) => u.id));
    const selected = new Set((settings.unitSelection ?? app.units.map((u) => u.id)).filter((id) => known.has(id)));

    const units = unitsAt(app.units, settings.level);
    const chosenItems = units.filter((u) => selected.has(u.id)).flatMap((u) => u.items);
    const due = dueCount(chosenItems, progress, now);
    const usedToday = settings.newToday.date === dayKey(now) ? settings.newToday.count : 0;
    const fresh = Math.min(chosenItems.filter((i) => !progress.has(i.id)).length, Math.max(0, settings.newPerDay - usedToday));
    const total = due + fresh;

    const start = h('button', { id: 'study', className: 'primary study-btn' });
    if (!app.viewer) {
      start.textContent = 'Studying needs 3D graphics';
      start.disabled = true;
    } else if (selected.size === 0) {
      start.textContent = 'Choose at least one unit';
      start.disabled = true;
    } else if (total === 0) {
      start.textContent = 'All caught up for today';
      start.disabled = true;
    } else {
      start.textContent = `Study ${total}`;
    }
    start.onclick = () => app.go({ name: 'study', unitIds: [...selected], mode: settings.mode });

    // Extra practice on the items missed most, any time (not only when they're due).
    const missedCount = troubleItems(chosenItems, progress, MISSED_SESSION_SIZE).length;
    const reviewMissed = app.viewer && missedCount > 0
      ? h('button', {
          className: 'link-btn',
          textContent: `Review missed (${missedCount})`,
          title: 'Practice the items you have missed most in the chosen units',
          onclick: () => app.go({ name: 'study', unitIds: [...selected], mode: settings.mode, kind: 'missed' }),
        })
      : null;

    const random = app.viewer && chosenItems.length > 0
      ? h('button', {
          className: 'link-btn',
          textContent: 'Random mix',
          title: 'Any structures from the chosen units, whether or not they are due',
          onclick: () => app.go({ name: 'study', unitIds: [...selected], mode: settings.mode, kind: 'random' }),
        })
      : '';

    const summary = selected.size === 0 ? 'No units chosen' : `${due} due today · ${fresh} new available`;
    const chooserToggle = h('button', {
      id: 'units-toggle',
      ariaExpanded: String(chooserOpen),
      className: 'link-btn',
      textContent: chooserOpen ? 'Hide units ▴' : `Choose units (${selected.size} of ${app.units.length}) ▾`,
      onclick: () => {
        chooserOpen = !chooserOpen;
        void draw();
      },
    });

    const focused = page.contains(document.activeElement) ? document.activeElement!.id : '';
    page.replaceChildren(notice);
    if (!app.viewer) {
      page.append(h('div', { className: 'banner error', textContent: "3D graphics aren't available in this browser, so studying is disabled. You can still back up your progress in Settings." }));
    }
    if (!app.store.persistent) {
      page.append(h('div', { className: 'banner error', textContent: "This browser isn't saving progress. Back up from Settings before you close the tab." }));
    }

    page.append(h('section', { className: 'hero' },
      h('h1', { textContent: greeting(now.getHours()) }),
      h('div', { className: 'muted', textContent: summary }),
      start,
      h('div', {}, random, reviewMissed ?? ''),
      choice('How much to study', 'level', [{ value: 'core', label: 'Core' }, { value: 'detailed', label: 'Core + detailed' }], settings.level, (level) => void (async () => {
        try {
          await app.store.putSettings({ ...(await app.store.getSettings()), level });
        } catch {
          showNotice("Couldn't save that choice.");
        }
        await draw();
      })()),
      settings.level === 'core' ? h('div', { className: 'muted small', textContent: 'Detailed structures are paused. Their progress is kept.' }) : '',
      h('div', {}, chooserToggle),
    ));
    if (chooserOpen) page.append(unitChooser(units, selected, progress, now));

    const unitIds = [...selected];
    const mode = (title: string, detail: string, open: () => void, needsUnits = false) =>
      h('button', { disabled: !app.viewer || (needsUnits && selected.size === 0), onclick: open }, h('strong', { textContent: title }), h('span', { textContent: detail }));
    const daily = todaysDaily(settings.daily, dayKey(now), new Set(app.units.flatMap((u) => u.items.map((i) => i.id))));
    const left = daily ? daily.itemIds.length - daily.done.length : DAILY_SIZE;
    const dailyText = !daily || daily.done.length === 0 ? 'A quick mixed set, new every day'
      : left > 0 ? `${left} to go` : `Done for today · ${daily.right} of ${daily.itemIds.length} right on the first try`;
    page.append(h('button', {
      id: 'daily',
      className: left === 0 ? 'daily done' : 'daily',
      disabled: !app.viewer || left === 0 || (!daily && selected.size === 0),
      onclick: () => app.go({ name: 'study', unitIds, mode: settings.mode, kind: 'daily' }),
    }, h('strong', { textContent: left === 0 ? '✓ Daily 10' : 'Daily 10' }), h('span', { textContent: dailyText })));
    page.append(h('nav', { className: 'mode-row', ariaLabel: 'More ways to study' },
      mode('Explore', 'Look around the body and search for any part', () => app.go({ name: 'explore' })),
      mode('Practice with names', 'Type new names while you can see them', () => app.go({ name: 'study', unitIds, mode: settings.mode, kind: 'practice' }), true),
      mode('Find it', 'Get a name, click the part', () => app.go({ name: 'find', unitIds }), true),
      mode('Timed practical', 'A mock lab exam with a score', () => app.go({ name: 'practical-setup' }))));

    page.append(h('button', { id: 'build', className: 'daily challenges', disabled: !app.viewer, onclick: () => app.go({ name: 'build' }) },
      h('strong', { textContent: 'Build the skeleton' }), h('span', { textContent: 'A puzzle: put the loose bones back where they belong' })));
    page.append(h('button', { id: 'challenges', className: 'daily challenges', onclick: () => app.go({ name: 'challenges' }) },
      h('strong', { textContent: 'Challenges' }), h('span', { textContent: 'Play the same questions as your friends and compare scores' })));

    page.append(
      h('div', { className: 'stats-row' },
        progressRing(unitStats(units.flatMap((u) => u.items), progress)),
        practiceCalendar(activity, upcomingReviews(chosenItems, progress, now), now)),
      practicalBars(practicalGroups(units), progress),
      examCard(practicalGroups(units), progress, settings, now, (examDates) => void (async () => {
        try {
          await app.store.putSettings({ ...(await app.store.getSettings()), examDates });
          void draw();
        } catch {
          showNotice("Couldn't save that date.");
        }
      })()),
    );

    const toSettings = () => app.go({ name: 'settings' });
    const foot = h('footer', { className: 'home-foot' });
    if (app.sync.user) {
      const { state, lastSync } = app.sync.status;
      foot.append(
        h('span', { className: state === 'error' ? 'dot' : 'dot ok' }),
        h('span', { textContent: syncText(state, lastSync, now) }),
      );
    } else {
      const ok = !backupOverdue(settings, now);
      foot.append(
        h('span', { className: ok ? 'dot ok' : 'dot' }),
        h('span', { textContent: backupText(settings, now) }),
        h('button', { textContent: 'Back up', onclick: async () => { if (await downloadBackup(app, showNotice)) void draw(); } }),
        h('button', { className: 'link-btn', textContent: 'Set up sync', onclick: toSettings }),
      );
    }
    foot.append(h('span', { className: 'spacer' }), h('button', { className: 'link-btn', textContent: '⚙ Settings', onclick: toSettings }));
    page.append(foot);
    page.append(h('nav', { className: 'site-links', ariaLabel: 'About this site' },
      h('a', { href: '#about', textContent: 'About & credits' }),
      h('a', { href: '#privacy', textContent: 'Privacy' }),
      h('a', { href: '#terms', textContent: 'Terms' })));
    if (focused) document.getElementById(focused)?.focus({ preventScroll: true }); // redrawing removed the focused control
  }

  // Redraw when sync finishes or the sign-in state changes (at most every half second).
  let redraw: ReturnType<typeof setTimeout> | undefined;
  const unsubscribe = app.sync.onChange(() => {
    clearTimeout(redraw);
    redraw = setTimeout(() => void draw(), 500);
  });

  function unitChooser(units: Unit[], selected: Set<string>, progress: Map<string, ItemProgress>, now: Date): HTMLElement {
    const persist = async () => {
      try {
        const everything = selected.size === app.units.length;
        await app.store.putSettings({ ...(await app.store.getSettings()), unitSelection: everything ? null : [...selected] });
      } catch {
        showNotice("Couldn't save your unit choice.");
      }
      void draw();
    };
    const all = h('input', { type: 'checkbox', id: 'unit-all', checked: selected.size === app.units.length });
    all.onchange = () => {
      selected.clear();
      if (all.checked) for (const u of app.units) selected.add(u.id);
      void persist();
    };
    const list = h('div', { className: 'unit-list chooser' }, h('label', {}, all, h('span', { className: 'title', textContent: 'Everything' })));
    for (const unit of units) {
      const stats = unitStats(unit.items, progress);
      const box = h('input', { type: 'checkbox', id: `unit-${unit.id}`, checked: selected.has(unit.id) });
      box.onchange = () => {
        if (box.checked) selected.add(unit.id);
        else selected.delete(unit.id);
        void persist();
      };
      list.append(h('label', {}, box, h('span', {},
        h('div', { className: 'title', textContent: unit.title }),
        h('div', { className: 'stats', textContent: `${dueCount(unit.items, progress, now)} due · ${stats.fresh} new · ${stats.learning} learning · ${stats.mastered} mastered` }),
      )));
    }
    return list;
  }

  return () => {
    unsubscribe();
    clearTimeout(redraw);
  };
}
