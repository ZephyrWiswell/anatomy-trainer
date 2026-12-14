import { describe, expect, it } from 'vitest';
import { hintSteps, maskHint } from './hint.ts';

describe('maskHint', () => {
  it('shows the first letter of each word', () => {
    expect(maskHint('Ethmoid bone', 1)).toBe('E______ b___');
  });
  it('keeps punctuation visible', () => {
    expect(maskHint('Atlas (C1)', 1)).toBe('A____ (C_)');
  });
  it('reveals more letters per word', () => {
    expect(maskHint('Ethmoid bone', 3)).toBe('Eth____ bon_');
  });
  it('shows the full answer once enough letters are revealed', () => {
    expect(maskHint('Ethmoid bone', 10)).toBe('Ethmoid bone');
  });
  it('never gives away the side: the student works it out from the model', () => {
    expect(maskHint('Right femur', 1)).toBe('_____ f____');
    expect(maskHint('Left femur', 10)).toBe('____ femur');
    expect(maskHint('Superior lobe of right lung', 10)).toBe('Superior lobe of _____ lung');
  });
});

describe('hintSteps', () => {
  it('counts the longest word, leaving out the side', () => {
    expect(hintSteps('Right rib')).toBe(3);
    expect(hintSteps('Atlas (C1)')).toBe(5);
  });
});
