import { splitSide } from '../quiz/side.ts';
import type { Item } from './types.ts';

/**
 * What a part card says about a structure: a `note` (bones, organs, fascia), or labeled rows in the order
 * they're shown (a muscle's origin and insertion, a vessel's source, what a nerve supplies).
 */
export type Facts = Record<string, string>;

/** The key an item's facts are stored under: its answer in lower case, without the side word. */
export function factsKey(item: Pick<Item, 'answer'>): string {
  return splitSide(item.answer).name.toLowerCase();
}

/** Finds an item's facts. An entry with the side word ("left atrium") comes before one for both sides. */
export function findFacts(all: Record<string, Facts>, item: Pick<Item, 'answer'>): Facts | undefined {
  const key = [item.answer.toLowerCase(), factsKey(item)].find((k) => Object.hasOwn(all, k));
  return key === undefined ? undefined : all[key];
}

/** Facts for an item, or undefined when there are none. The data is a separate chunk, fetched on first use. */
export async function factsFor(item: Pick<Item, 'answer'>, model: string): Promise<Facts | undefined> {
  const { default: data } = model === 'muscular' ? await import('../../content/facts/muscles.json') : await import('../../content/facts/parts.json');
  return findFacts(data as Record<string, Facts>, item);
}
