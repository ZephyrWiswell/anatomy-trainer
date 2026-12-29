import { targetNodes, type Item, type Target } from '../content/types.ts';
import { mirrorName } from '../viewer/labels.ts';

/** What was clicked: a model piece, and the spot on it in the piece's own coordinates (as markings are stored). */
export interface FindHit {
  node: string | null;
  point: [number, number, number];
}

/** `side`: the right structure on the wrong side. `spot`: the right bone, but not where the marking is. */
export type FindVerdict = 'correct' | 'side' | 'spot' | 'wrong';

/** Clicks may land a little outside a marking's glow and still count. */
export const SPOT_SLACK = 1.35;

/** Judges a click. `spotRadius` is how big the marking's glow is drawn, in the piece's own coordinates. */
export function judgeFind(target: Target, hit: FindHit, spotRadius = 0): FindVerdict {
  if (hit.node === null) return 'wrong';
  const wanted = targetNodes(target);
  if (wanted.includes(hit.node)) {
    if (target.kind === 'mesh') return 'correct';
    const [x, y, z] = target.point;
    const distance = Math.hypot(hit.point[0] - x, hit.point[1] - y, hit.point[2] - z);
    return distance <= Math.max(target.radius, spotRadius) * SPOT_SLACK ? 'correct' : 'spot';
  }
  const mirror = mirrorName(hit.node);
  return mirror !== null && wanted.includes(mirror) ? 'side' : 'wrong';
}

export function shuffled<T>(list: readonly T[], random: () => number = Math.random): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function findRound(items: Item[], size: number, random: () => number = Math.random): Item[] {
  return shuffled(items, random).slice(0, size);
}
