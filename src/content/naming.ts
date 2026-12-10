import type { Side } from './types.ts';

export function sideOfNode(node: string): Side | undefined {
  if (node.endsWith('.l')) return 'left';
  if (node.endsWith('.r')) return 'right';
  return undefined;
}

export function baseOfNode(node: string): string {
  return sideOfNode(node) ? node.slice(0, -2) : node;
}

export function sidedAnswer(base: string, side: Side | undefined): string {
  if (!side) return base.charAt(0).toUpperCase() + base.slice(1);
  return `${side === 'left' ? 'Left' : 'Right'} ${base.charAt(0).toLowerCase()}${base.slice(1)}`;
}

export function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/\.([lr])$/, '-$1')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
