import type { Side } from '../content/types.ts';

/** Words the student may type for a side (matching is case-insensitive). */
const SIDE_TOKENS = new Set(['left', 'right', 'l', 'r']);

export interface SideSlot {
  /** The side named in the answer, or null when the name has none. */
  side: Side | null;
  /** Which word of the answer is the side (-1 when none). */
  index: number;
  /** The answer without its side word: what the student types, with the side picked separately. */
  name: string;
}

/**
 * Splits the side word out of an answer ("Right femur", "Superior lobe of left lung"), so the
 * typing line doesn't give the side away by its length; the side is picked with Left/Right instead.
 */
export function splitSide(answer: string): SideSlot {
  const words = answer.split(' ');
  const index = words.findIndex((w) => /^(right|left)$/i.test(w));
  if (index < 0) return { side: null, index: -1, name: answer };
  const side = words[index].toLowerCase() as Side;
  return { side, index, name: words.filter((_, i) => i !== index).join(' ') };
}

/** Whether the typed answer already names a side ("left", "r", ...). */
export function hasSideWord(typed: string): boolean {
  return typed.trim().split(/\s+/).some((w) => SIDE_TOKENS.has(w.toLowerCase()));
}

/**
 * The full answer to grade: what was typed, with the picked side put back where the name has it.
 * A side the student typed themselves wins over the picker.
 */
export function withSide(typed: string, picked: Side | null, answer: string): string {
  const words = typed.trim().split(/\s+/).filter(Boolean);
  const { index } = splitSide(answer);
  if (index < 0 || picked === null || hasSideWord(typed)) return words.join(' ');
  words.splice(Math.min(index, words.length), 0, picked);
  return words.join(' ');
}
