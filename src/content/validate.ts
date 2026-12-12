import { sideOfNode } from './naming.ts';
import type { Unit } from './types.ts';

export function validateUnits(units: Unit[], nodesByModel: Record<string, Set<string>>): string[] {
  const errors: string[] = [];
  const unitIds = new Set<string>();
  const itemIds = new Set<string>();

  for (const unit of units) {
    const where = `unit "${unit.id}"`;
    if (unitIds.has(unit.id)) errors.push(`${where}: duplicate unit id`);
    unitIds.add(unit.id);
    const nodes = nodesByModel[unit.model];
    if (!nodes) {
      errors.push(`${where}: unknown model "${unit.model}"`);
      continue;
    }
    for (const item of unit.items) {
      const at = `${where}, item "${item.id}"`;
      if (itemIds.has(item.id)) errors.push(`${at}: duplicate item id`);
      itemIds.add(item.id);
      if (!item.answer?.trim()) errors.push(`${at}: empty answer`);
      if (!Array.isArray(item.aliases)) errors.push(`${at}: aliases must be a list`);
      const node = item.target?.node;
      if (!nodes.has(node)) errors.push(`${at}: node "${node}" not found in model "${unit.model}"`);
      const expected = node ? sideOfNode(node) : undefined;
      // An unsided item may light up both halves of a paired structure (e.g. the thalamus) when its parts
      // include the other side's copy of the main node.
      const bothSides =
        !item.side && expected !== undefined && item.target?.kind === 'mesh' &&
        Array.isArray(item.target.parts) && item.target.parts.includes(`${node.slice(0, -2)}.${expected === 'right' ? 'l' : 'r'}`);
      if (bothSides) {
        for (const part of (item.target as { parts: string[] }).parts) {
          if (!nodes.has(part)) errors.push(`${at}: part "${part}" not found in model "${unit.model}"`);
        }
        continue;
      }
      if (item.side !== expected) {
        errors.push(`${at}: side is "${item.side ?? 'none'}" but node "${node}" implies "${expected ?? 'none'}"`);
      } else if (item.side && !item.answer.toLowerCase().startsWith(item.side)) {
        errors.push(`${at}: answer must start with "${item.side}"`);
      }
      if (item.target?.kind === 'mesh' && item.target.parts !== undefined) {
        if (!Array.isArray(item.target.parts)) errors.push(`${at}: parts must be a list`);
        else
          for (const part of item.target.parts) {
            if (!nodes.has(part)) errors.push(`${at}: part "${part}" not found in model "${unit.model}"`);
            if (sideOfNode(part) !== expected) errors.push(`${at}: part "${part}" is on a different side than "${node}"`);
          }
      }
      if (item.target?.kind === 'landmark') {
        const { point, radius } = item.target;
        if (!Array.isArray(point) || point.length !== 3 || point.some((n) => typeof n !== 'number')) {
          errors.push(`${at}: landmark point must be three numbers`);
        }
        if (!(radius > 0)) errors.push(`${at}: landmark radius must be positive`);
        const { facing } = item.target;
        if (facing !== undefined && (!Array.isArray(facing) || facing.length !== 3 || facing.some((n) => typeof n !== 'number'))) {
          errors.push(`${at}: landmark facing must be three numbers`);
        }
      }
    }
  }
  return errors;
}
