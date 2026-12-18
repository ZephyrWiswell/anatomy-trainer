import { targetNodes, type Unit } from '../content/types.ts';

export const QUIZZED_LABEL = "? — that's the one you're naming";
export const HIDDEN_LABEL = '? — hidden until you answer';

const SUFFIX = /\.(l|r|g)$/;

/** Z-Anatomy's piece name as a reader would say it: "Rectus femoris muscle.l" → "Left rectus femoris muscle". */
export function cleanName(zaName: string): string {
  const match = SUFFIX.exec(zaName);
  if (!match) return zaName;
  const base = zaName.slice(0, -2);
  if (match[1] === 'g') return base;
  const second = base.charAt(1);
  const keepCase = /[A-Z0-9]/.test(second); // "C3", "CN": abbreviations keep their capital
  const rest = keepCase ? base : base.charAt(0).toLowerCase() + base.slice(1);
  return `${match[1] === 'l' ? 'Left' : 'Right'} ${rest}`;
}

/** The same piece on the other side ("Femur.l" ↔ "Femur.r"), or null for an unsided piece. */
export function mirrorName(zaName: string): string | null {
  if (zaName.endsWith('.l')) return `${zaName.slice(0, -2)}.r`;
  if (zaName.endsWith('.r')) return `${zaName.slice(0, -2)}.l`;
  return null;
}

export function pieceKey(model: string, node: string): string {
  return `${model}/${node}`;
}

/** The course's name for every model piece that some mesh item points at (first item in unit order wins). */
export function buildNameIndex(units: Unit[]): Map<string, string> {
  const index = new Map<string, string>();
  for (const unit of [...units].sort((a, b) => a.order - b.order)) {
    for (const item of unit.items) {
      if (item.target.kind !== 'mesh') continue;
      for (const node of targetNodes(item.target)) {
        const key = pieceKey(unit.model, node);
        if (!index.has(key)) index.set(key, item.answer);
      }
    }
  }
  return index;
}

export function displayName(index: Map<string, string>, model: string, node: string): string {
  return index.get(pieceKey(model, node)) ?? cleanName(node);
}

/** Pieces whose names would give the answer away: the quizzed structure and the same structure on the other side. */
export function hiddenNodes(nodes: string[]): Set<string> {
  const hidden = new Set<string>();
  for (const node of nodes) {
    hidden.add(node);
    const mirror = mirrorName(node);
    if (mirror) hidden.add(mirror);
  }
  return hidden;
}
