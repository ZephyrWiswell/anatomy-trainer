import type { Item } from '../content/types.ts';
import type { Verdict } from './match.ts';
import { shuffled } from './find.ts';
import { splitSide } from './side.ts';

export interface StationResult {
  itemId: string;
  answer: string;
  typed: string;
  verdict: Verdict;
}

/** Random stations for a mock practical. Left and right of one structure don't both come up unless there aren't enough others. */
export function pickStations(items: Item[], count: number, random: () => number = Math.random): Item[] {
  const seen = new Set<string>();
  const first: Item[] = [];
  const twins: Item[] = [];
  for (const item of shuffled(items, random)) {
    const name = splitSide(item.answer).name.toLowerCase();
    (seen.has(name) ? twins : first).push(item);
    seen.add(name);
  }
  return [...first, ...twins].slice(0, count);
}

/** Correct and close spellings both score (strict spelling never gives "close"). */
export function score(results: StationResult[]): { right: number; total: number; percent: number } {
  const right = results.filter((r) => r.verdict !== 'wrong').length;
  const total = results.length;
  return { right, total, percent: total === 0 ? 0 : Math.round((100 * right) / total) };
}

/** Seconds as a clock: 65 → "1:05". */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
