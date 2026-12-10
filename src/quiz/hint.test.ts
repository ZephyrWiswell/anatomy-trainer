import { describe, expect, it } from 'vitest';
import { maskHint } from './hint.ts';

describe('maskHint', () => {
  it('shows the first letter of each word', () => {
    expect(maskHint('Right femur', 1)).toBe('R____ f____');
  });
  it('keeps punctuation visible', () => {
    expect(maskHint('Atlas (C1)', 1)).toBe('A____ (C_)');
  });
  it('reveals more letters per word', () => {
    expect(maskHint('Right femur', 3)).toBe('Rig__ fem__');
  });
  it('shows the full answer once enough letters are revealed', () => {
    expect(maskHint('Right femur', 10)).toBe('Right femur');
  });
});
