import { describe, expect, it } from 'vitest';
import detailed from '../../content/levels.json';
import { factsKey } from './facts.ts';
import { isDetailed, unitsAt } from './levels.ts';
import { loadUnits } from './load.ts';

const units = loadUnits();

describe('study levels', () => {
  it('lists only structures that exist, once each', () => {
    const problems = Object.entries(detailed).flatMap(([unitId, names]) => {
      const known = new Set(units.find((u) => u.id === unitId)?.items.map(factsKey));
      return names.filter((n, i) => !known.has(n) || names.indexOf(n) !== i).map((n) => `${unitId}: ${n}`);
    });
    expect(problems).toEqual([]);
  });

  it('keeps a good part of every unit in the core, except the airway branches and the look-alike ribs and vertebrae', () => {
    const thin = unitsAt(units, 'core').filter((u, i) => u.items.length < units[i].items.length * 0.4).map((u) => u.id);
    expect(thin.filter((id) => id !== 'p2-lungs' && id !== 'vertebral-column-thorax')).toEqual([]);
    expect(unitsAt(units, 'core').every((u) => u.items.length > 0)).toBe(true);
  });

  it('puts a structure that is in several units at the same level in each', () => {
    const levels = new Map<string, Set<boolean>>();
    for (const u of units) for (const i of u.items) {
      const key = `${u.model} ${i.target.node} ${factsKey(i)}`;
      levels.set(key, (levels.get(key) ?? new Set()).add(isDetailed(u.id, i)));
    }
    expect([...levels].filter(([, l]) => l.size > 1).map(([k]) => k)).toEqual([]);
  });

  it('leaves the detailed level and the original units whole', () => {
    const before = units.reduce((n, u) => n + u.items.length, 0);
    expect(unitsAt(units, 'detailed')).toBe(units);
    expect(unitsAt(units, 'core').reduce((n, u) => n + u.items.length, 0)).toBeLessThan(before);
    expect(units.reduce((n, u) => n + u.items.length, 0)).toBe(before);
  });
});
