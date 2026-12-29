import type { Item, Side } from '../content/types.ts';

export type Verdict = 'correct' | 'close' | 'wrong';
export type Mode = 'lenient' | 'strict';

const ORDINALS: Record<string, string> = {
  first: '1st', second: '2nd', third: '3rd', fourth: '4th', fifth: '5th', sixth: '6th',
  seventh: '7th', eighth: '8th', ninth: '9th', tenth: '10th', eleventh: '11th', twelfth: '12th',
};

const MIN_FUZZY_LENGTH = 3;

const SIDE_WORDS: Record<Side, string[]> = { left: ['left', 'l'], right: ['right', 'r'] };
const ALL_SIDE_WORDS = new Set([...SIDE_WORDS.left, ...SIDE_WORDS.right]);

export function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => ORDINALS[w] ?? w)
    .join(' ');
}

function withoutSide(normalized: string): string {
  return normalized.split(' ').filter((w) => !ALL_SIDE_WORDS.has(w)).join(' ');
}

function numberTokens(s: string): string {
  return s.split(' ').filter((w) => /\d/.test(w)).join(' ');
}

type Named = Pick<Item, 'id' | 'answer' | 'side' | 'aliases' | 'target'>;

/** An item's accepted names without the side, which is checked on its own. */
const namesOf = (item: Pick<Item, 'answer' | 'side' | 'aliases'>): string[] =>
  [item.side ? withoutSide(normalize(item.answer)) : normalize(item.answer), ...item.aliases.map(normalize)];

/**
 * Names that belong to other structures, so "superior vena cava" isn't taken for a misspelled "inferior vena cava".
 * Leaves out other entries for the same structure (its other side, or a second unit that covers it).
 */
export function rivalNames(item: Named, all: Named[]): Set<string> {
  const main = namesOf(item)[0];
  const own = new Set(namesOf(item));
  const rivals = new Set<string>();
  for (const other of all) {
    const names = namesOf(other);
    const same = other.id === item.id || own.has(names[0]) || names.includes(main) || (other.target.kind === 'mesh' && item.target.kind === 'mesh' && other.target.node === item.target.node);
    if (!same) for (const n of names) if (!own.has(n)) rivals.add(n); // both bellies may answer to "digastric"
  }
  return rivals;
}

function isCloseTo(rest: string, candidate: string): boolean {
  return (
    candidate.length >= MIN_FUZZY_LENGTH &&
    numberTokens(rest) === numberTokens(candidate) &&
    editDistance(rest, candidate) <= Math.max(1, Math.floor(candidate.length / 6))
  );
}

/** Optimal-string-alignment Damerau-Levenshtein distance. */
export function editDistance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length];
}

/** `rivals`: other structures' names (see `rivalNames`); an answer nearer to one of those is wrong, not close. */
export function checkAnswer(input: string, item: Pick<Item, 'answer' | 'side' | 'aliases'>, mode: Mode, rivals: Iterable<string> = []): Verdict {
  const typed = normalize(input);
  let rest = typed;
  const side = item.side;
  if (side) {
    const tokens = typed.split(' ');
    const opposite: Side = side === 'left' ? 'right' : 'left';
    const hasSide = tokens.some((w) => SIDE_WORDS[side].includes(w));
    const hasOpposite = tokens.some((w) => SIDE_WORDS[opposite].includes(w));
    if (!hasSide || hasOpposite) return 'wrong';
    rest = withoutSide(typed);
  }
  if (!rest) return 'wrong';
  const candidates = namesOf(item);
  if (candidates.includes(rest)) return 'correct';
  if (mode === 'lenient' && candidates.some((c) => isCloseTo(rest, c))) {
    const distance = Math.min(...candidates.map((c) => editDistance(rest, c)));
    for (const rival of rivals) if (Math.abs(rival.length - rest.length) < distance && editDistance(rest, rival) < distance) return 'wrong';
    return 'close';
  }
  return 'wrong';
}
