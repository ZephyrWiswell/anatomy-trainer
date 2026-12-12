import { describe, expect, it } from 'vitest';
import { newCard } from '../srs/scheduler.ts';
import type { ItemProgress } from '../storage/store.ts';
import { buildDoc, docItems, mergeItems, otherDevicesActivity, type RemoteDoc } from './merge.ts';

const at = (iso: string) => new Date(`${iso}T12:00:00Z`);
const item = (id: string, lastReview: string | null, reps = 1): ItemProgress => ({
  itemId: id,
  againCount: 0,
  card: { ...newCard(at('2027-01-01')), reps, last_review: lastReview ? at(lastReview) : undefined },
});
const map = (...items: ItemProgress[]) => new Map(items.map((i) => [i.itemId, i]));

describe('mergeItems', () => {
  it('keeps the more recently reviewed copy from either side', () => {
    const merged = mergeItems(map(item('a', '2027-01-05'), item('b', '2027-01-02')), map(item('a', '2027-01-03'), item('b', '2027-01-04', 9)));
    expect(merged.get('a')?.card.last_review).toEqual(at('2027-01-05'));
    expect(merged.get('b')?.card.reps).toBe(9);
  });
  it('prefers a reviewed copy over one never reviewed, then more reps, then local', () => {
    expect(mergeItems(map(item('a', null, 5)), map(item('a', '2027-01-01'))).get('a')?.card.last_review).toEqual(at('2027-01-01'));
    expect(mergeItems(map(item('a', '2027-01-01', 2)), map(item('a', '2027-01-01', 3))).get('a')?.card.reps).toBe(3);
    const local = item('a', '2027-01-01', 2);
    expect(mergeItems(map(local), map(item('a', '2027-01-01', 2))).get('a')).toBe(local);
  });
  it('keeps items that exist on only one side', () => {
    expect([...mergeItems(map(item('a', null)), map(item('b', null))).keys()].sort()).toEqual(['a', 'b']);
  });
});

describe('document', () => {
  const remote: RemoteDoc = {
    version: 1,
    updatedAt: '2027-01-09T00:00:00.000Z',
    items: {},
    activity: { '2027-01-09': { phone: { reviews: 5, correct: 4 }, mac: { reviews: 99, correct: 99 } } },
  };

  it('round-trips items with their dates', () => {
    const doc = buildDoc(map(item('a', '2027-01-05')), [], null, 'mac', at('2027-01-10'));
    const back = docItems(JSON.parse(JSON.stringify(doc)));
    expect(back.get('a')?.card.last_review).toEqual(at('2027-01-05'));
    expect(back.get('a')?.card.due).toBeInstanceOf(Date);
  });

  it('replaces this device’s practice counts and keeps other devices’', () => {
    const doc = buildDoc(new Map(), [{ date: '2027-01-09', reviews: 3, correct: 2 }], remote, 'mac', at('2027-01-10'));
    expect(doc.activity['2027-01-09']).toEqual({ phone: { reviews: 5, correct: 4 }, mac: { reviews: 3, correct: 2 } });
  });

  it('sums other devices’ practice per day', () => {
    const withTablet = { ...remote, activity: { '2027-01-09': { ...remote.activity['2027-01-09'], tablet: { reviews: 1, correct: 1 } } } };
    expect(otherDevicesActivity(withTablet, 'mac')).toEqual([{ date: '2027-01-09', reviews: 6, correct: 5 }]);
    expect(otherDevicesActivity(null, 'mac')).toEqual([]);
  });

  it('skips malformed items instead of failing', () => {
    expect(docItems({ ...remote, items: { bad: { card: { nope: 1 }, againCount: 0 } } }).size).toBe(0);
  });
});
