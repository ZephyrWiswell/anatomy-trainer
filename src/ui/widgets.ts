import type { Item } from '../content/types.ts';
import { calendarWeeks, reviewsBetween, shadeLevel, streak, type DayActivity } from '../quiz/activity.ts';
import { unitStats, type UnitStats } from '../quiz/stats.ts';
import type { ItemProgress } from '../storage/store.ts';
import { dayKey, h } from './dom.ts';
import './widgets.css';

const pct = (n: number, total: number) => (total === 0 ? 0 : Math.round((100 * n) / total));

/** Donut of mastered / learning / new, with the mastered percentage in the middle. */
export function progressRing(stats: UnitStats): HTMLElement {
  const mastered = pct(stats.mastered, stats.total);
  const learning = pct(stats.learning, stats.total);
  const ring = h('div', { className: 'ring', role: 'img', ariaLabel: `${mastered}% mastered` },
    h('span', { textContent: `${mastered}%` }));
  ring.style.setProperty('--m', `${mastered}%`);
  ring.style.setProperty('--l', `${mastered + learning}%`);
  const legend = h('div', { className: 'legend' },
    h('div', {}, h('i', { className: 'k-m' }), `${stats.mastered} mastered`),
    h('div', {}, h('i', { className: 'k-l' }), `${stats.learning} learning`),
    h('div', {}, h('i', { className: 'k-n' }), `${stats.fresh} new`),
  );
  return h('section', { className: 'stat-card ring-card' }, ring, legend);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const label = (key: string) => `${MONTHS[Number(key.slice(5, 7)) - 1]} ${Number(key.slice(8))}`;

function describe(key: string, day: DayActivity | undefined): string {
  if (!day || day.reviews === 0) return `${label(key)} · no practice`;
  return `${label(key)} · ${day.reviews} review${day.reviews === 1 ? '' : 's'} · ${pct(day.correct, day.reviews)}% correct`;
}

const reviewsDue = (n: number) => (n === 0 ? 'no reviews due' : `${n} review${n === 1 ? '' : 's'} due`);

/** Recent practice (green) and the reviews due over the next weeks (blue), darker for more, with the current streak and its freeze. */
export function practiceCalendar(activity: Map<string, DayActivity>, due: Map<string, number>, today: Date): HTMLElement {
  const { days, frozen, readyOn } = streak(activity, today);
  const caption = h('div', { className: 'cal-caption muted', textContent: 'Tap a day for details' });
  const grid = h('div', { className: 'cal', role: 'group', ariaLabel: 'Practice calendar. Use the arrow keys to move between days.' });
  const cells: HTMLButtonElement[] = [];
  const todayKey = dayKey(today);
  for (const week of calendarWeeks(today, 11, 4)) {
    for (const key of week) {
      if (!key) {
        grid.append(h('i', { className: 'empty' }));
        continue;
      }
      const day = activity.get(key);
      const dueThen = due.get(key) ?? 0;
      const future = key > todayKey;
      let text = describe(key, day);
      if (frozen.includes(key)) text = `${label(key)} · missed, streak kept by your freeze`;
      if (future) text = `${label(key)} · ${reviewsDue(dueThen)}`;
      else if (key === todayKey) text = `Today · ${day?.reviews ?? 0} done · ${dueThen} still due`;
      const shade = future ? `u${shadeLevel(dueThen)}` : frozen.includes(key) ? 'frozen' : `l${shadeLevel(day?.reviews ?? 0)}`;
      const cell = h('button', { className: key === todayKey ? `${shade} today` : shade, title: text, ariaLabel: text, type: 'button', id: `day-${key}` });
      cell.tabIndex = key === todayKey ? 0 : -1; // one Tab stop for the whole calendar
      cells.push(cell);
      cell.onmouseenter = cell.onfocus = cell.onclick = () => { caption.textContent = text; };
      grid.append(cell);
    }
  }
  grid.onkeydown = (e) => {
    const step = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 }[e.key];
    const from = cells.indexOf(e.target as HTMLButtonElement);
    if (step === undefined || from < 0) return;
    e.preventDefault();
    cells[from + step]?.focus();
  };
  const title = h('div', { className: 'stat-title', textContent: days > 0 ? `${days}-day streak` : 'Start a streak today' });
  const freeze = h('div', {
    className: 'cal-freeze muted',
    hidden: days === 0,
    textContent: readyOn ? `Streak freeze used · ready again ${label(readyOn)}` : 'Streak freeze ready',
    title: 'One missed day a week won’t end your streak',
  });
  const ahead = h('div', {
    className: 'cal-ahead',
    textContent: `Tomorrow: ${reviewsBetween(due, today, 1, 1)} · Next 7 days: ${reviewsBetween(due, today, 1, 7)}`,
    title: 'Reviews due in the chosen units',
  });
  return h('section', { className: 'stat-card cal-card' }, title, freeze, grid, ahead, caption);
}

/** One bar per practical showing how much of it is mastered. */
export function practicalBars(groups: { name: string; items: Item[] }[], progress: Map<string, ItemProgress>): HTMLElement {
  const list = h('section', { className: 'stat-card bars' }, h('div', { className: 'stat-title', textContent: 'By practical' }));
  for (const g of groups) {
    const s = unitStats(g.items, progress);
    const done = pct(s.mastered, s.total);
    const fill = h('i');
    fill.style.width = `${done}%`;
    list.append(h('div', { className: 'pbar' },
      h('div', { className: 'pbar-label' }, h('span', { textContent: g.name }), h('span', { className: 'muted', textContent: `${done}%` })),
      h('div', { className: 'pbar-track' }, fill)));
  }
  return list;
}

/** A labelled set of radio buttons. */
export function choice<T extends string | number>(
  legend: string,
  name: string,
  options: { value: T; label: string }[],
  selected: T,
  onChange: (value: T) => void,
): HTMLElement {
  const labels = options.map(({ value, label }) => {
    const radio = h('input', { type: 'radio', id: `${name}-${value}`, name, value: String(value), checked: value === selected });
    radio.onchange = () => onChange(value);
    return h('label', {}, radio, label);
  });
  return h('fieldset', { className: 'choice' }, h('legend', { textContent: legend }), h('div', { className: 'choice-options' }, ...labels));
}
