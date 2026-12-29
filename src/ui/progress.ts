import { unitsAt } from '../content/levels.ts';
import { troubleItems, unitStats } from '../quiz/stats.ts';
import type { App, Cleanup } from './app.ts';
import { backHome, h } from './dom.ts';

export function renderProgress(app: App): Cleanup {
  const page = h('main', { className: 'page' },
    backHome(app),
    h('h1', { textContent: 'Progress' }),
  );
  app.root.append(page);

  void (async () => {
    const [progress, { level }] = await Promise.all([app.store.allProgress(), app.store.getSettings()]);
    const units = unitsAt(app.units, level);
    const headers = ['Unit', 'Total', 'New', 'Learning', 'Mastered'];
    const body = h('tbody');
    for (const unit of units) {
      const s = unitStats(unit.items, progress);
      body.append(h('tr', {},
        h('th', { scope: 'row', textContent: unit.title }),
        ...[s.total, s.fresh, s.learning, s.mastered].map((n) => h('td', { className: 'num', textContent: String(n) })),
      ));
    }
    const table = h('table', {},
      h('thead', {}, h('tr', {}, ...headers.map((t, i) => h('th', { scope: 'col', className: i ? 'num' : '', textContent: t })))),
      body,
    );

    const trouble = troubleItems(units.flatMap((u) => u.items), progress);
    const troubleView = trouble.length
      ? h('table', {},
          h('thead', {}, h('tr', {},
            h('th', { scope: 'col', textContent: 'Structure' }),
            h('th', { scope: 'col', className: 'num', textContent: 'Lapses' }),
            h('th', { scope: 'col', className: 'num', textContent: 'Misses' }),
          )),
          h('tbody', {}, ...trouble.map((item) => {
            const p = progress.get(item.id)!;
            return h('tr', {},
              h('th', { scope: 'row', textContent: item.answer }),
              h('td', { className: 'num', textContent: String(p.card.lapses) }),
              h('td', { className: 'num', textContent: String(p.againCount) }),
            );
          })),
        )
      : h('p', { className: 'muted', textContent: 'No misses yet.' });

    page.append(
      h('div', { className: 'card' }, table),
      h('p', { className: 'muted', textContent: 'Mastered means the review schedule expects you to remember it for at least 21 days.' + (level === 'core' ? ' Only core structures are counted.' : '') }),
      h('h2', { textContent: 'Trouble items' }),
      h('div', { className: 'card' }, troubleView),
    );
  })();

  return () => {};
}
