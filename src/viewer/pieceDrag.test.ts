import { describe, expect, it } from 'vitest';
import { isTap, pastSlop, slideAmounts, spinAngles, TAP_SLOP_PX } from './pieceDrag.ts';

describe('isTap', () => {
  it('counts tiny movements as a tap and larger ones as a drag', () => {
    expect(isTap(0, 0)).toBe(true);
    expect(isTap(3, 4)).toBe(true); // 5 px
    expect(isTap(TAP_SLOP_PX, 0)).toBe(false);
    expect(isTap(5, 5)).toBe(false); // ~7 px
  });
});

describe('spinAngles', () => {
  it('turns once per view width', () => {
    expect(spinAngles(400, 0, 400).yaw).toBeCloseTo(2 * Math.PI);
    expect(spinAngles(0, 100, 400).pitch).toBeCloseTo(Math.PI / 2);
  });
});

describe('slideAmounts', () => {
  it('keeps the piece under the pointer', () => {
    // 90° vertical field of view at depth 1: the view is 2 world units tall.
    const { right, up } = slideAmounts(50, 50, 100, 90, 1);
    expect(right).toBeCloseTo(1);
    expect(up).toBeCloseTo(-1); // screen y grows downward
  });
});

describe('pastSlop', () => {
  it('is false inside the tap slop and true at or beyond it', () => {
    expect(pastSlop(10, 10, 10, 10)).toBe(false);
    expect(pastSlop(10, 10, 13, 14)).toBe(false); // 5 px
    expect(pastSlop(10, 10, 10 + TAP_SLOP_PX, 10)).toBe(true);
    expect(pastSlop(10, 10, 4, 10)).toBe(true); // either direction
  });
});
