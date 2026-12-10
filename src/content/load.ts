import type { Unit } from './types.ts';

const modules = import.meta.glob<Unit>('/content/units/*.json', { eager: true, import: 'default' });

export function loadUnits(): Unit[] {
  return Object.values(modules).sort((a, b) => a.order - b.order);
}
