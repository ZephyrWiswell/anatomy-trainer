import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SPREAD_GAP, SPREAD_SCALE, spreadOffset } from './explode.ts';

const focus = new THREE.Vector3(0, 1, 0);

describe('spreadOffset', () => {
  it('is zero when the slider is at Together', () => {
    expect(spreadOffset(new THREE.Vector3(1, 2, 3), focus, 0, 1.7).length()).toBe(0);
  });

  it('points away from the focus', () => {
    const center = new THREE.Vector3(0.3, 1, 0);
    const offset = spreadOffset(center, focus, 1, 1.7);
    expect(offset.x).toBeGreaterThan(0);
    expect(Math.abs(offset.y)).toBeLessThan(1e-9);
  });

  it('is the fixed gap plus the proportional spread', () => {
    const offset = spreadOffset(new THREE.Vector3(0.2, 1, 0), focus, 1, 2);
    expect(offset.x).toBeCloseTo(SPREAD_GAP * 2 + SPREAD_SCALE * 0.2);
  });

  it('grows with the slider and with distance', () => {
    const near = new THREE.Vector3(0.1, 1, 0);
    const far = new THREE.Vector3(0.5, 1, 0);
    expect(spreadOffset(near, focus, 0.5, 1.7).length()).toBeLessThan(spreadOffset(near, focus, 1, 1.7).length());
    expect(spreadOffset(near, focus, 1, 1.7).length()).toBeLessThan(spreadOffset(far, focus, 1, 1.7).length());
  });

  it('pushes a piece at the focus straight up instead of failing', () => {
    const offset = spreadOffset(focus.clone(), focus, 1, 2);
    expect(Number.isFinite(offset.y)).toBe(true);
    expect(offset.y).toBeCloseTo(SPREAD_GAP * 2);
  });
});
