import { splitSide } from '../quiz/side.ts';
import type { Item } from './types.ts';

/** What a part card shows for a muscle. */
export interface MuscleFacts {
  origin: string;
  insertion: string;
  nerve: string;
  action: string;
}

/** What a part card shows for anything else in the muscle units (fascia, retinacula, tendons). */
export interface NoteFacts {
  note: string;
}

export type Facts = MuscleFacts | NoteFacts;

/** The key an item's facts are stored under: its answer in lower case, without the side word. */
export function factsKey(item: Pick<Item, 'answer'>): string {
  return splitSide(item.answer).name.toLowerCase();
}

/** Facts for an item, or undefined when there are none. The data is a separate chunk, fetched on first use. */
export async function factsFor(item: Pick<Item, 'answer'>): Promise<Facts | undefined> {
  const { default: data } = await import('../../content/facts/muscles.json');
  const all: Record<string, Facts> = data;
  const key = factsKey(item);
  return Object.hasOwn(all, key) ? all[key] : undefined;
}
