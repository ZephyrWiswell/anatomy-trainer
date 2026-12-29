import detailed from '../../content/levels.json';
import { factsKey } from './facts.ts';
import type { Item, Unit } from './types.ts';

/** How much to study: the core structures, or those plus the detailed ones. */
export type Level = 'core' | 'detailed';

const extras = new Map(Object.entries(detailed).map(([unitId, names]) => [unitId, new Set(names)]));

/** True for a structure left out of the core level. `content/levels.json` lists them by unit, without the side word. */
export function isDetailed(unitId: string, item: Pick<Item, 'answer'>): boolean {
  return extras.get(unitId)?.has(factsKey(item)) ?? false;
}

/** The units with only the structures studied at a level. */
export function unitsAt(units: Unit[], level: Level): Unit[] {
  if (level === 'detailed') return units;
  return units.map((u) => ({ ...u, items: u.items.filter((i) => !isDetailed(u.id, i)) }));
}
