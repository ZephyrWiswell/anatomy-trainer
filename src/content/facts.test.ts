import { describe, expect, it } from 'vitest';
import data from '../../content/facts/muscles.json';
import { factsFor, factsKey, type Facts } from './facts.ts';
import { loadUnits } from './load.ts';

const MAX_LENGTH = 120;
const facts: Record<string, Facts> = data;
const items = loadUnits()
  .filter((u) => u.model === 'muscular')
  .flatMap((u) => u.items);
const keys = new Set(items.map(factsKey));

describe('muscle facts', () => {
  it('has an entry for every item of the muscle units', () => {
    expect(items.length).toBeGreaterThan(0);
    expect([...keys].filter((k) => !Object.hasOwn(facts, k))).toEqual([]);
  });

  it('has no entries that match no item', () => {
    expect(Object.keys(facts).filter((k) => !keys.has(k))).toEqual([]);
  });

  it('has either the four muscle fields or a note, each filled in and short', () => {
    const problems = Object.entries(facts).flatMap(([key, entry]) => {
      const fields = Object.keys(entry).sort().join();
      const bad = fields === 'note' || fields === 'action,insertion,nerve,origin' ? [] : [`${key}: fields ${fields}`];
      for (const [field, text] of Object.entries(entry)) {
        if (text.trim() !== text || text.length < 4 || text.length > MAX_LENGTH) bad.push(`${key}.${field}: "${text}"`);
      }
      return bad;
    });
    expect(problems).toEqual([]);
  });

  it('gives left and right the same facts, and nothing for unknown parts', async () => {
    const right = await factsFor({ answer: 'Right sartorius' });
    expect(right).toHaveProperty('nerve', 'Femoral nerve');
    expect(await factsFor({ answer: 'Left sartorius' })).toEqual(right);
    expect(await factsFor({ answer: 'Right femur' })).toBeUndefined();
  });
});
