export type Side = 'left' | 'right';

/**
 * What to show for an item. A mesh target can list extra `parts` for structures the model
 * splits into several pieces (e.g. the three parts of the deltoid); `node` is the main piece.
 */
export type Target =
  | { kind: 'mesh'; node: string; parts?: string[] }
  | { kind: 'landmark'; node: string; point: [number, number, number]; radius: number };

/** Every model node that makes up the target. */
export function targetNodes(target: Target): string[] {
  return target.kind === 'mesh' && target.parts ? [target.node, ...target.parts] : [target.node];
}

export interface Item {
  id: string;
  answer: string;
  side?: Side;
  aliases: string[];
  target: Target;
}

export interface Unit {
  id: string;
  title: string;
  order: number;
  model: string;
  items: Item[];
}
