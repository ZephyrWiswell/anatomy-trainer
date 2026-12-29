import { expect, it } from 'vitest';
import { describeHint, maskHint } from './hint.ts';

it('puts the hint line into words without giving the answer away', () => {
  expect(describeHint(maskHint('Femur', 1))).toBe('F and 4 blanks');
  expect(describeHint(maskHint('Neck of femur', 2))).toBe('Ne and 2 blanks, of, fe and 3 blanks');
  expect(describeHint(maskHint('Ox', 1))).toBe('O and 1 blank');
});
