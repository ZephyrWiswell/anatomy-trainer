import { describe, expect, it } from 'vitest';
import { splitSide, withSide } from './side.ts';

describe('splitSide', () => {
  it('takes the side out of a sided name', () => {
    expect(splitSide('Right femur')).toEqual({ side: 'right', index: 0, name: 'femur' });
  });
  it('finds a side in the middle of a name', () => {
    expect(splitSide('Superior lobe of left lung')).toEqual({ side: 'left', index: 3, name: 'Superior lobe of lung' });
  });
  it('leaves names without a side alone', () => {
    expect(splitSide('Ethmoid bone')).toEqual({ side: null, index: -1, name: 'Ethmoid bone' });
  });
});

describe('withSide', () => {
  it('puts the picked side where the name has it', () => {
    expect(withSide('femur', 'right', 'Right femur')).toBe('right femur');
    expect(withSide('superior lobe of lung', 'left', 'Superior lobe of left lung')).toBe('superior lobe of left lung');
  });
  it('keeps a side the student typed, ignoring the picker', () => {
    expect(withSide('left femur', 'right', 'Right femur')).toBe('left femur');
    expect(withSide('r femur', null, 'Right femur')).toBe('r femur');
  });
  it('adds nothing when no side is picked or the name has none', () => {
    expect(withSide('femur', null, 'Right femur')).toBe('femur');
    expect(withSide('ethmoid bone', 'left', 'Ethmoid bone')).toBe('ethmoid bone');
  });
});
