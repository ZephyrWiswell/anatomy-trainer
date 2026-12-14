import type { Item } from '../content/types.ts';
import { isMastered } from '../srs/scheduler.ts';
import type { ItemProgress } from '../storage/store.ts';

export interface UnitStats {
  total: number;
  fresh: number;
  learning: number;
  mastered: number;
}

export function unitStats(items: Item[], progress: Map<string, ItemProgress>): UnitStats {
  const stats: UnitStats = { total: items.length, fresh: 0, learning: 0, mastered: 0 };
  for (const item of items) {
    const p = progress.get(item.id);
    if (!p) stats.fresh += 1;
    else if (isMastered(p.card)) stats.mastered += 1;
    else stats.learning += 1;
  }
  return stats;
}

/** How many items a "Review missed" session covers. */
export const MISSED_SESSION_SIZE = 20;

export function troubleItems(items: Item[], progress: Map<string, ItemProgress>, limit = 10): Item[] {
  return items
    .filter((i) => {
      const p = progress.get(i.id);
      return p !== undefined && (p.card.lapses > 0 || p.againCount > 0);
    })
    .sort((a, b) => {
      const pa = progress.get(a.id)!;
      const pb = progress.get(b.id)!;
      return pb.card.lapses - pa.card.lapses || pb.againCount - pa.againCount;
    })
    .slice(0, limit);
}
