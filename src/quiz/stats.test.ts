import { describe, expect, it } from 'vitest';
import { State } from 'ts-fsrs';
import type { Item } from '../content/types.ts';
import { newCard } from '../srs/scheduler.ts';
import type { ItemProgress } from '../storage/store.ts';
import { troubleItems, unitStats } from './stats.ts';

const now = new Date('2027-01-10T12:00:00Z');
const item = (id: string): Item => ({ id, answer: id, aliases: [], target: { kind: 'mesh', node: id } });
const items = ['a', 'b', 'c', 'd'].map(item);
const p = (id: string, state: State, stability: number, lapses: number, againCount: number): ItemProgress => ({
  itemId: id,
  card: { ...newCard(now), state, stability, lapses },
  againCount,
});

const progress = new Map([
  ['a', p('a', State.Review, 40, 0, 0)],
  ['b', p('b', State.Learning, 1, 0, 2)],
  ['c', p('c', State.Review, 10, 2, 1)],
]);

describe('unitStats', () => {
  it('counts new, learning, and mastered items', () => {
    expect(unitStats(items, progress)).toEqual({ total: 4, fresh: 1, learning: 2, mastered: 1 });
  });
});

describe('troubleItems', () => {
  it('ranks missed items by lapses, then by misses', () => {
    expect(troubleItems(items, progress).map((i) => i.id)).toEqual(['c', 'b']);
  });
  it('respects the limit', () => {
    expect(troubleItems(items, progress, 1).map((i) => i.id)).toEqual(['c']);
  });
});
