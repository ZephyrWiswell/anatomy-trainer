import type { Item } from '../content/types.ts';
import { isDue } from '../srs/scheduler.ts';
import type { ItemProgress } from '../storage/store.ts';

/** How many items later a missed item comes back within the same session. */
export const REQUEUE_GAP = 3;

export function buildQueue(
  items: Item[],
  progress: Map<string, ItemProgress>,
  now: Date,
  newAllowed: number,
): Item[] {
  const dueAt = (i: Item) => progress.get(i.id)!.card.due.getTime();
  const due = items
    .filter((i) => {
      const p = progress.get(i.id);
      return p !== undefined && isDue(p.card, now);
    })
    .sort((a, b) => dueAt(a) - dueAt(b));
  const fresh = items.filter((i) => !progress.has(i.id)).slice(0, Math.max(0, newAllowed));
  return [...due, ...fresh];
}

export class Session {
  private readonly queue: Item[];

  constructor(queue: Item[]) {
    this.queue = [...queue];
  }

  current(): Item | undefined {
    return this.queue[0];
  }

  remaining(): number {
    return this.queue.length;
  }

  advance(requeue: boolean): void {
    const item = this.queue.shift();
    if (item && requeue) this.queue.splice(Math.min(REQUEUE_GAP, this.queue.length), 0, item);
  }
}
