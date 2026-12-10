import { readdirSync, readFileSync } from 'node:fs';
import type { Unit } from '../src/content/types.ts';
import { validateUnits } from '../src/content/validate.ts';
import { modelNodeNames } from './glb-names.ts';

const dir = new URL('../content/units/', import.meta.url);
const units: Unit[] = [];
const errors: string[] = [];

for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
  try {
    const unit = JSON.parse(readFileSync(new URL(file, dir), 'utf8')) as Unit;
    if (file !== `${unit.id}.json`) errors.push(`${file}: file name must be "${unit.id}.json"`);
    units.push(unit);
  } catch (e) {
    errors.push(`${file}: invalid JSON (${(e as Error).message})`);
  }
}

const nodesByModel: Record<string, Set<string>> = {};
for (const model of new Set(units.map((u) => u.model))) {
  try {
    nodesByModel[model] = modelNodeNames(model);
  } catch {
    // validateUnits reports it as an unknown model
  }
}

errors.push(...validateUnits(units, nodesByModel));
const itemCount = units.reduce((n, u) => n + u.items.length, 0);

if (errors.length > 0) {
  console.error(errors.join('\n'));
  console.error(`\n${errors.length} problem(s) found.`);
  process.exit(1);
}
console.log(`OK: ${units.length} units, ${itemCount} items.`);
