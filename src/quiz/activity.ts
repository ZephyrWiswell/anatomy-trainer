import type { Item, Unit } from '../content/types.ts';
import type { ItemProgress } from '../storage/store.ts';
import { dayKey } from '../ui/dom.ts';

/** How much was practiced on one local day (`YYYY-MM-DD`). */
export interface DayActivity {
  date: string;
  reviews: number;
  correct: number;
}

export function greeting(hour: number): string {
  if (hour >= 5 && hour < 12) return 'Good morning';
  if (hour >= 12 && hour < 17) return 'Good afternoon';
  if (hour >= 17 && hour < 22) return 'Good evening';
  return 'Up late?';
}

/** Calendar shade for a day: 0 none, 1 light (1–19), 2 medium (20–49), 3 heavy (50+). */
export function shadeLevel(reviews: number): 0 | 1 | 2 | 3 {
  if (reviews <= 0) return 0;
  if (reviews < 20) return 1;
  if (reviews < 50) return 2;
  return 3;
}

function addDays(date: Date, n: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + n);
  return d;
}

const practiced = (a: Map<string, DayActivity>, date: Date) => (a.get(dayKey(date))?.reviews ?? 0) > 0;

/** Days in a row with practice, ending today (or yesterday, if today hasn't been practiced yet). */
export function streak(activity: Map<string, DayActivity>, today: Date): number {
  let d = practiced(activity, today) ? today : addDays(today, -1);
  let count = 0;
  while (practiced(activity, d)) {
    count += 1;
    d = addDays(d, -1);
  }
  return count;
}

/** Week columns (Sunday..Saturday) of day keys, oldest first; the last column holds today. Future days are null. */
export function calendarWeeks(today: Date, weeks: number): (string | null)[][] {
  const lastSunday = addDays(today, -today.getDay());
  const todayKey = dayKey(today);
  const columns: (string | null)[][] = [];
  for (let w = weeks - 1; w >= 0; w--) {
    const sunday = addDays(lastSunday, -7 * w);
    const column: (string | null)[] = [];
    for (let i = 0; i < 7; i++) {
      const d = addDays(sunday, i);
      column.push(w === 0 && dayKey(d) > todayKey ? null : dayKey(d));
    }
    columns.push(column);
  }
  return columns;
}

/** Units grouped by their "Practical N" title prefix; other units form "Skeleton", listed first. */
export function practicalGroups(units: Unit[]): { name: string; items: Item[] }[] {
  const groups = new Map<string, Item[]>();
  for (const unit of units) {
    const name = /^Practical \d+/.exec(unit.title)?.[0] ?? 'Skeleton';
    groups.set(name, [...(groups.get(name) ?? []), ...unit.items]);
  }
  const rank = (name: string) => (name === 'Skeleton' ? 0 : Number(name.split(' ')[1]));
  return [...groups].sort(([a], [b]) => rank(a) - rank(b)).map(([name, items]) => ({ name, items }));
}

/** Rough history from progress alone: one review per item on its last review day. */
export function backfillActivity(progress: Iterable<ItemProgress>): DayActivity[] {
  const days = new Map<string, DayActivity>();
  for (const p of progress) {
    if (!p.card.last_review) continue;
    const date = dayKey(new Date(p.card.last_review));
    const d = days.get(date) ?? { date, reviews: 0, correct: 0 };
    d.reviews += 1;
    if (p.card.lapses === 0) d.correct += 1;
    days.set(date, d);
  }
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
}
