import * as THREE from 'three';

/** Fixed gap, as a share of body height: touching neighbours separate as soon as the slider moves. */
export const SPREAD_GAP = 0.04;
/** Proportional spread: at full spread the body is about 1.5× its size around the focus. */
export const SPREAD_SCALE = 0.5;
const UP = new THREE.Vector3(0, 1, 0);

/**
 * How far to move a piece whose resting center is `center` when the body is spread by `t` (0–1)
 * around `focus`, the highlighted structure's center. World space.
 */
export function spreadOffset(center: THREE.Vector3, focus: THREE.Vector3, t: number, bodyHeight: number): THREE.Vector3 {
  const away = new THREE.Vector3().subVectors(center, focus);
  const length = away.length();
  const direction = length > 1e-9 ? away.clone().divideScalar(length) : UP.clone();
  return away.multiplyScalar(SPREAD_SCALE * t).addScaledVector(direction, SPREAD_GAP * bodyHeight * t);
}
