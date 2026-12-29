import { describe, expect, it } from 'vitest';
import data from '../../content/facts/muscles.json';
import parts from '../../content/facts/parts.json';
import { factsFor, factsKey, findFacts, type Facts } from './facts.ts';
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
    const right = await factsFor({ answer: 'Right sartorius' }, 'muscular');
    expect(right).toHaveProperty('nerve', 'Femoral nerve');
    expect(await factsFor({ answer: 'Left sartorius' }, 'muscular')).toEqual(right);
    expect(await factsFor({ answer: 'Right femur' }, 'muscular')).toBeUndefined();
  });
});

describe('facts for everything else', () => {
  const all = parts as Record<string, Facts>;
  const others = loadUnits().filter((u) => u.model !== 'muscular').flatMap((u) => u.items);
  const LABELS = new Set(['from', 'supplies', 'drains', 'branches', 'joins', 'continues as', 'course', 'also', 'motor', 'sensory', 'number', 'type', 'does', 'opening']);

  it('has an entry for every item', () => {
    expect(others.filter((i) => !findFacts(all, i)).map((i) => i.answer)).toEqual([]);
  });

  it('has no entries that match no item', () => {
    const used = new Set(others.map((i) => findFacts(all, i)));
    expect(Object.keys(all).filter((k) => !used.has(all[k]))).toEqual([]);
  });

  it('has either a note or known labels, each filled in and short', () => {
    const problems = Object.entries(all).flatMap(([key, entry]) => {
      const labels = Object.keys(entry);
      const bad = labels.join() === 'note' || (labels.length > 0 && labels.every((l) => LABELS.has(l))) ? [] : [`${key}: ${labels.join()}`];
      for (const text of Object.values(entry)) if (text.trim() !== text || text.length < 4 || text.length > 150) bad.push(`${key}: "${text}"`);
      return bad;
    });
    expect(problems).toEqual([]);
  });

  it('tells left and right apart where they differ', async () => {
    const left = await factsFor({ answer: 'Left gonadal vein' }, 'cardiovascular');
    expect(left?.joins).toMatch(/left renal vein/i);
    expect(await factsFor({ answer: 'Right gonadal vein' }, 'cardiovascular')).not.toEqual(left);
    expect(await factsFor({ answer: 'Left femur' }, 'skeletal')).toEqual(await factsFor({ answer: 'Right femur' }, 'skeletal'));
  });
});
