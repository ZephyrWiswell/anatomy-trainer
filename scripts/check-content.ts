import { readdirSync, readFileSync } from 'node:fs';
import type { Unit } from '../src/content/types.ts';
import { validateUnits } from '../src/content/validate.ts';
import { modelNodeNames } from './glb-names.ts';

const dir = new URL('../content/units/', import.meta.url);
function isUnitShape(value: unknown): value is Unit {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v.id === 'string' && typeof v.model === 'string' && Array.isArray(v.items);
}

const units: Unit[] = [];
const errors: string[] = [];

for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(new URL(file, dir), 'utf8'));
  } catch (e) {
    errors.push(`${file}: invalid JSON (${(e as Error).message})`);
    continue;
  }
  if (!isUnitShape(data)) {
    errors.push(`${file}: not a unit (needs string "id", string "model", and an "items" list)`);
    continue;
  }
  if (file !== `${data.id}.json`) errors.push(`${file}: file name must be "${data.id}.json"`);
  units.push(data);
}

const nodesByModel: Record<string, Set<string>> = {};
for (const model of new Set(units.map((u) => u.model))) {
  try {
    nodesByModel[model] = modelNodeNames(model);
  } catch (e) {
    errors.push(`model "${model}": could not read public/models/${model}.glb (${(e as Error).message})`);
  }
}

errors.push(...validateUnits(units.filter((u) => nodesByModel[u.model]), nodesByModel));
const itemCount = units.reduce((n, u) => n + u.items.length, 0);

if (errors.length > 0) {
  console.error(errors.join('\n'));
  console.error(`\n${errors.length} problem(s) found.`);
  process.exit(1);
}
console.log(`OK: ${units.length} units, ${itemCount} items.`);
