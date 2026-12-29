import { describe, expect, it } from 'vitest';
import { SideSwipe } from './swipe.ts';

describe('SideSwipe', () => {
  it('picks once per swipe, and the other side after turning back', () => {
    const s = new SideSwipe();
    expect([25, 25, 25, -25, -25].map((dx, i) => s.add(dx, i * 16, true))).toEqual([null, 'right', null, null, 'left']);
  });

  it('ignores the rest of a swipe that began before the question was ready', () => {
    const s = new SideSwipe();
    expect(s.add(60, 0, false)).toBeNull();
    expect(s.add(60, 16, true)).toBeNull();
    expect(s.add(60, 500, true)).toBe('right');
  });

  it('does not add up small separate nudges', () => {
    const s = new SideSwipe();
    expect([0, 300, 600].map((at) => s.add(20, at, true))).toEqual([null, null, null]);
  });
});
