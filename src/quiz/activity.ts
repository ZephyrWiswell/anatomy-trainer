import type { Item, Unit } from '../content/types.ts';
import type { ItemProgress } from '../storage/store.ts';
import { nextReviewDay } from '../srs/scheduler.ts';
import { addDays, dayKey } from '../ui/dom.ts';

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

const practiced = (a: Map<string, DayActivity>, date: Date) => (a.get(dayKey(date))?.reviews ?? 0) > 0;

/** Days from one freeze until the next is ready. */
export const FREEZE_EVERY = 7;

export interface Streak {
  /** Days practiced in the current streak. Frozen days don't add to it. */
  days: number;
  /** Missed days the streak survived, oldest first. */
  frozen: string[];
  /** The day the freeze is ready again, or null if it's ready now. */
  readyOn: string | null;
}

/**
 * The current streak. A missed day is forgiven when none was in the seven days up to it, so one miss a week
 * keeps the streak and a second one ends it. Today only counts once it has been practiced.
 */
export function streak(activity: Map<string, DayActivity>, today: Date): Streak {
  const todayKey = dayKey(today);
  const first = [...activity.values()].filter((d) => d.reviews > 0 && d.date <= todayKey).map((d) => d.date).sort()[0];
  let days = 0;
  let frozen: string[] = [];
  const readyOn = () => {
    const last = frozen.at(-1);
    return last === undefined ? null : dayKey(addDays(new Date(`${last}T12:00:00`), FREEZE_EVERY));
  };
  if (first === undefined) return { days, frozen, readyOn: null };
  for (let d = new Date(`${first}T12:00:00`); dayKey(d) <= todayKey; d = addDays(d, 1)) {
    const key = dayKey(d);
    const ready = readyOn();
    if (practiced(activity, d)) days += 1;
    else if (key === todayKey) break;
    else if (days > 0 && (ready === null || key >= ready)) frozen.push(key);
    else {
      days = 0;
      frozen = []; // a new streak starts with a fresh freeze
    }
  }
  const ready = readyOn();
  return { days, frozen, readyOn: ready !== null && ready > todayKey ? ready : null };
}

/**
 * Week columns (Sunday..Saturday) of day keys, oldest first: `weeks` columns ending with the one that holds
 * today, then `ahead` more. With no weeks ahead, the days after today are null.
 */
export function calendarWeeks(today: Date, weeks: number, ahead = 0): (string | null)[][] {
  const lastSunday = addDays(today, -today.getDay());
  const todayKey = dayKey(today);
  const columns: (string | null)[][] = [];
  for (let w = weeks - 1; w >= -ahead; w--) {
    const sunday = addDays(lastSunday, -7 * w);
    const column: (string | null)[] = [];
    for (let i = 0; i < 7; i++) {
      const d = addDays(sunday, i);
      column.push(ahead === 0 && dayKey(d) > todayKey ? null : dayKey(d));
    }
    columns.push(column);
  }
  return columns;
}

/** How many of these items come up for review on each day, by day key. Overdue ones count as today. */
export function upcomingReviews(items: { id: string }[], progress: Map<string, ItemProgress>, now: Date): Map<string, number> {
  const days = new Map<string, number>();
  for (const { id } of items) {
    const p = progress.get(id);
    if (!p) continue;
    const day = nextReviewDay(p.card, now);
    days.set(day, (days.get(day) ?? 0) + 1);
  }
  return days;
}

/** Reviews due from `from` to `to` days after today, inclusive. */
export function reviewsBetween(due: Map<string, number>, today: Date, from: number, to: number): number {
  let total = 0;
  for (let n = from; n <= to; n++) total += due.get(dayKey(addDays(today, n))) ?? 0;
  return total;
}

/** Units grouped by their "Practical N" or "Body Basics" title prefix; other units form "Skeleton", listed first. */
export function practicalGroups(units: Unit[]): { name: string; items: Item[] }[] {
  const groups = new Map<string, Item[]>();
  for (const unit of units) {
    const name = /^(Practical \d+|Body Basics)/.exec(unit.title)?.[0] ?? 'Skeleton';
    groups.set(name, [...(groups.get(name) ?? []), ...unit.items]);
  }
  const rank = (name: string) => (name === 'Skeleton' ? 0 : name === 'Body Basics' ? 0.5 : Number(name.split(' ')[1]));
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
