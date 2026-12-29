import { describe, expect, it } from 'vitest';
import type { Item } from '../content/types.ts';
import { gradeFor, newCard, review } from '../srs/scheduler.ts';
import type { ItemProgress } from '../storage/store.ts';
import { answerDaily, pickDaily, todaysDaily } from './daily.ts';

const now = new Date('2027-01-10T12:00:00');
const items: Item[] = Array.from({ length: 40 }, (_, i) => ({ id: `i${i}`, answer: `Part ${i}`, aliases: [], target: { kind: 'mesh', node: `${i}` } }));
/** Studied on `day`; a good first answer isn't due again until later. */
const studied = (id: string, day: Date): [string, ItemProgress] => [id, { itemId: id, againCount: 0, card: review(newCard(day), gradeFor('correct', false), day) }];
const due = (id: string): [string, ItemProgress] => studied(id, new Date('2026-12-01T12:00:00'));
const ids = (progress: Map<string, ItemProgress>, date = '2027-01-10') => pickDaily(items, progress, date, now).itemIds;

describe('pickDaily', () => {
  it('is the same all day and different the next day', () => {
    expect(ids(new Map())).toEqual(ids(new Map()));
    expect(ids(new Map())).not.toEqual(ids(new Map(), '2027-01-11'));
    expect(new Set(ids(new Map())).size).toBe(10);
  });
  it('mixes three new ones into what has been started', () => {
    const progress = new Map(items.slice(0, 20).map((i) => due(i.id)));
    expect(ids(progress).filter((id) => !progress.has(id))).toHaveLength(3);
  });
  it('takes due ones before others', () => {
    const progress = new Map([...items.slice(0, 7).map((i) => due(i.id)), ...items.slice(7, 30).map((i) => studied(i.id, now))]);
    expect(ids(progress)).toEqual(expect.arrayContaining(items.slice(0, 7).map((i) => i.id)));
  });
  it('fills up when little is started, everything is started, or the units are small', () => {
    expect(ids(new Map([due('i0')]))).toHaveLength(10);
    expect(ids(new Map(items.map((i) => due(i.id))))).toHaveLength(10);
    expect(pickDaily(items.slice(0, 4), new Map(), '2027-01-10', now).itemIds).toHaveLength(4);
  });
});

describe('progress through the set', () => {
  const daily = { date: '2027-01-10', itemIds: ['a', 'b'], done: [], right: 0 };
  it('only counts the first answer to each item', () => {
    const missed = answerDaily(daily, 'a', false);
    expect(answerDaily(missed, 'a', true)).toEqual({ ...daily, done: ['a'], right: 0 });
    expect(answerDaily(missed, 'b', true).right).toBe(1);
    expect(answerDaily(daily, 'other', true)).toBe(daily);
  });
  it('is only reused the same day, with items that still exist', () => {
    const known = new Set(['a', 'b']);
    expect(todaysDaily(daily, '2027-01-10', known)).toBe(daily);
    expect(todaysDaily(daily, '2027-01-11', known)).toBeNull();
    expect(todaysDaily(daily, '2027-01-10', new Set(['a']))).toBeNull();
    expect(todaysDaily(null, '2027-01-10', known)).toBeNull();
  });
});
