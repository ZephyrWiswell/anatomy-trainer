import type { Side } from '../content/types.ts';

const SWIPE_PX = 40;
const PAUSE_MS = 150; // wheel events further apart than this are separate swipes

/**
 * Turns sideways scrolling into Left/Right, once per swipe: a trackpad keeps sending events after the
 * fingers lift, and those mustn't pick a side for the next question.
 */
export class SideSwipe {
  private moved = 0;
  private last = -Infinity;
  private spent = false;

  /** `right`: how far this event moved to the right. `ready`: whether a side can be picked now. */
  add(right: number, at: number, ready: boolean): Side | null {
    if (at - this.last > PAUSE_MS || right * this.moved < 0) {
      this.moved = 0;
      this.spent = false;
    }
    this.last = at;
    this.moved += right;
    if (!ready) this.spent = true;
    if (this.spent || Math.abs(this.moved) < SWIPE_PX) return null;
    this.spent = true;
    return this.moved > 0 ? 'right' : 'left';
  }
}
