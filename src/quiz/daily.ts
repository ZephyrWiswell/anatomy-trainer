import type { Item } from '../content/types.ts';
import { isDue } from '../srs/scheduler.ts';
import type { ItemProgress } from '../storage/store.ts';
import { pickStations } from './practical.ts';

export const DAILY_SIZE = 10;
/** New structures in a day's set, while there are enough started ones to fill the rest. */
export const DAILY_NEW = 3;

/** One day's set and how far along it is. */
export interface Daily {
  /** Local day (`YYYY-MM-DD`). */
  date: string;
  itemIds: string[];
  /** Items answered at least once. */
  done: string[];
  /** Items right on the first try. */
  right: number;
}

/** Random numbers that come out the same every time for the same text. */
export function seededRandom(seed: string): () => number {
  let state = 2166136261;
  for (let i = 0; i < seed.length; i++) state = Math.imul(state ^ seed.charCodeAt(i), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The day's mix: due structures first, then other started ones, with a few new ones. New ones fill any gap. */
export function pickDaily(items: Item[], progress: Map<string, ItemProgress>, date: string, now: Date): Daily {
  const random = seededRandom(date);
  const mixed = pickStations(items, items.length, random); // shuffled, with a structure's other side at the back
  const started = mixed.filter((i) => progress.has(i.id));
  const fresh = mixed.filter((i) => !progress.has(i.id));
  const due = started.filter((i) => isDue(progress.get(i.id)!.card, now));
  const known = [...due, ...started.filter((i) => !due.includes(i))];
  const newCount = Math.max(DAILY_SIZE - known.length, Math.min(DAILY_NEW, fresh.length));
  const chosen = [...known.slice(0, DAILY_SIZE - newCount), ...fresh.slice(0, newCount)];
  return { date, itemIds: pickStations(chosen, DAILY_SIZE, random).map((i) => i.id), done: [], right: 0 };
}

/** Today's saved set if there is one that can still be shown, otherwise null. */
export function todaysDaily(saved: Daily | null, date: string, known: Set<string>): Daily | null {
  return saved && saved.date === date && saved.itemIds.length > 0 && saved.itemIds.every((id) => known.has(id)) ? saved : null;
}

/** Counts an item's first answer; later answers to it change nothing. */
export function answerDaily(daily: Daily, itemId: string, correct: boolean): Daily {
  if (!daily.itemIds.includes(itemId) || daily.done.includes(itemId)) return daily;
  return { ...daily, done: [...daily.done, itemId], right: daily.right + (correct ? 1 : 0) };
}
