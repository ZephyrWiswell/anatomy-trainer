import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { draftSkeleton } from './draft.ts';
import { modelNodeNames } from './glb-names.ts';

const force = process.argv.includes('--force');
const dir = new URL('../content/units/', import.meta.url);
mkdirSync(dir, { recursive: true });

for (const unit of draftSkeleton([...modelNodeNames('skeletal')])) {
  const file = new URL(`${unit.id}.json`, dir);
  if (existsSync(file) && !force) {
    console.log(`skip ${unit.id}.json (already exists; use --force to overwrite)`);
    continue;
  }
  writeFileSync(file, `${JSON.stringify(unit, null, 2)}\n`);
  console.log(`wrote ${unit.id}.json (${unit.items.length} items)`);
}
