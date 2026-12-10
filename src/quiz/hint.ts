/** Masks each word of the answer, showing its first `revealed` letters or digits. */
export function maskHint(answer: string, revealed: number): string {
  return answer
    .split(' ')
    .map((word) => {
      let shown = 0;
      return [...word]
        .map((ch) => {
          if (!/[a-z0-9]/i.test(ch)) return ch;
          shown += 1;
          return shown <= revealed ? ch : '_';
        })
        .join('');
    })
    .join(' ');
}
