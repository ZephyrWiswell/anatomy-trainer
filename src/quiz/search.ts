import { normalize } from './match.ts';

export interface SearchEntry<T> {
  label: string;
  /** Other names it can be found by. */
  aliases: string[];
  value: T;
}

/**
 * Entries whose name contains every typed word (as the start of a word), best first:
 * exact names, then names starting with the text, then the rest, shorter names before longer.
 */
export function search<T>(entries: SearchEntry<T>[], query: string, limit = 12): SearchEntry<T>[] {
  const q = normalize(query);
  if (!q) return [];
  const words = q.split(' ');
  const rank = (name: string): number | null => {
    const parts = name.split(' ');
    if (!words.every((w) => parts.some((p) => p.startsWith(w)))) return null;
    const plain = name.replace(/^(left|right) /, '');
    if (name === q || plain === q) return 0;
    return name.startsWith(q) || plain.startsWith(q) ? 1 : 2;
  };
  return entries
    .flatMap((entry) => {
      const ranks = [entry.label, ...entry.aliases].map((n) => rank(normalize(n))).filter((r) => r !== null);
      return ranks.length > 0 ? [{ entry, rank: Math.min(...ranks) }] : [];
    })
    .sort((a, b) => a.rank - b.rank || a.entry.label.length - b.entry.label.length || a.entry.label.localeCompare(b.entry.label))
    .slice(0, limit)
    .map((r) => r.entry);
}
