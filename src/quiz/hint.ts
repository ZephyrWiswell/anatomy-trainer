/** "Right" and "Left" are never hinted: the student works the side out from the model. */
const SIDE_WORD = /^(right|left)$/i;

/** Masks each word of the answer, showing its first `revealed` letters or digits (side words stay hidden). */
export function maskHint(answer: string, revealed: number): string {
  return answer
    .split(' ')
    .map((word) => {
      const limit = SIDE_WORD.test(word) ? 0 : revealed;
      let shown = 0;
      return [...word]
        .map((ch) => {
          if (!/[a-z0-9]/i.test(ch)) return ch;
          shown += 1;
          return shown <= limit ? ch : '_';
        })
        .join('');
    })
    .join(' ');
}

/** How many hint levels it takes to show every letter that hints ever show (the longest non-side word). */
export function hintSteps(answer: string): number {
  const lengths = answer
    .split(' ')
    .filter((word) => !SIDE_WORD.test(word))
    .map((word) => word.replace(/[^a-z0-9]/gi, '').length);
  return Math.max(1, ...lengths);
}

/** The hint line in words for screen readers, e.g. "f____ head" → "f and 4 blanks, head". */
export function describeHint(guide: string): string {
  return guide
    .split(' ')
    .map((word) => {
      const blanks = word.split('_').length - 1;
      const shown = word.replaceAll('_', '');
      const count = `${blanks} blank${blanks === 1 ? '' : 's'}`;
      if (blanks === 0) return shown;
      return shown ? `${shown} and ${count}` : count;
    })
    .join(', ');
}
