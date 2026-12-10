import { describe, expect, it } from 'vitest';
import { Rating } from 'ts-fsrs';
import type { Item } from '../content/types.ts';
import { newCard, review } from '../srs/scheduler.ts';
import type { ItemProgress } from '../storage/store.ts';
import { buildQueue, Session } from './session.ts';

const now = new Date('2027-01-10T12:00:00Z');
const item = (id: string): Item => ({ id, answer: id, aliases: [], target: { kind: 'mesh', node: id } });
const items = ['a', 'b', 'c', 'd', 'e'].map(item);

function progressWithDue(id: string, due: Date): ItemProgress {
  return { itemId: id, card: { ...newCard(now), due }, againCount: 0 };
}

describe('buildQueue', () => {
  it('puts due reviews first, most overdue first, then new items up to the limit', () => {
    const progress = new Map([
      ['b', progressWithDue('b', new Date('2027-01-09T00:00:00Z'))],
      ['d', progressWithDue('d', new Date('2027-01-01T00:00:00Z'))],
      ['e', progressWithDue('e', new Date('2027-02-01T00:00:00Z'))],
    ]);
    expect(buildQueue(items, progress, now, 1).map((i) => i.id)).toEqual(['d', 'b', 'a']);
  });

  it('adds no new items when the limit is zero or negative', () => {
    expect(buildQueue(items, new Map(), now, 0)).toEqual([]);
    expect(buildQueue(items, new Map(), now, -3)).toEqual([]);
  });

  it('skips reviews that are not due yet', () => {
    const later = review(newCard(now), Rating.Good, now);
    const progress = new Map([['a', { itemId: 'a', card: later, againCount: 0 }]]);
    expect(buildQueue([items[0]], progress, now, 5)).toEqual([]);
  });
});

describe('Session', () => {
  it('walks the queue in order', () => {
    const s = new Session(items.slice(0, 2));
    expect(s.current()?.id).toBe('a');
    s.advance(false);
    expect(s.current()?.id).toBe('b');
    s.advance(false);
    expect(s.current()).toBeUndefined();
    expect(s.remaining()).toBe(0);
  });

  it('requeues a missed item three places later', () => {
    const s = new Session(items);
    s.advance(true);
    expect(s.remaining()).toBe(5);
    const order: string[] = [];
    while (s.current()) {
      order.push(s.current()!.id);
      s.advance(false);
    }
    expect(order).toEqual(['b', 'c', 'd', 'a', 'e']);
  });

  it('requeues to the end when fewer than three items remain', () => {
    const s = new Session(items.slice(0, 2));
    s.advance(true);
    expect(s.current()?.id).toBe('b');
    s.advance(false);
    expect(s.current()?.id).toBe('a');
  });
});
