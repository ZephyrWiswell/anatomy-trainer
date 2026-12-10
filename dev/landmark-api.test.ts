import { describe, expect, it } from 'vitest';
import type { Item, Unit } from '../src/content/types.ts';
import { upsertItem } from './landmark-api.ts';

const mark = (id: string, radius: number): Item => ({
  id,
  answer: 'Right greater trochanter',
  side: 'right',
  aliases: [],
  target: { kind: 'landmark', node: 'Femur.r', point: [0, 1, 0], radius },
});

const unit: Unit = { id: 'lower-limb', title: 'Lower', order: 4, model: 'skeletal', items: [mark('a', 1)] };

describe('upsertItem', () => {
  it('appends a new item', () => {
    expect(upsertItem(unit, mark('b', 1)).items.map((i) => i.id)).toEqual(['a', 'b']);
  });
  it('replaces an item with the same id in place', () => {
    const updated = upsertItem(unit, mark('a', 2));
    expect(updated.items).toHaveLength(1);
    expect(updated.items[0].target).toMatchObject({ radius: 2 });
  });
  it('does not mutate the input', () => {
    upsertItem(unit, mark('b', 1));
    expect(unit.items).toHaveLength(1);
  });
});
