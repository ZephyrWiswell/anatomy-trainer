import * as THREE from 'three';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const TURN = Math.PI / 18;
const ZOOM = 1.15;
const MOVES: Record<string, [turn: number, tilt: number, zoom: number]> = {
  ArrowLeft: [-TURN, 0, 1],
  ArrowRight: [TURN, 0, 1],
  ArrowUp: [0, -TURN, 1],
  ArrowDown: [0, TURN, 1],
  '+': [0, 0, 1 / ZOOM],
  '=': [0, 0, 1 / ZOOM],
  '-': [0, 0, ZOOM],
};

/** Turns or zooms a 3D view from the keyboard. Returns false for keys it doesn't use. */
export function moveByKey(key: string, camera: THREE.Camera, controls: OrbitControls): boolean {
  const move = MOVES[key];
  if (!move) return false;
  const offset = camera.position.clone().sub(controls.target);
  const at = new THREE.Spherical().setFromVector3(offset);
  at.theta += move[0];
  at.phi += move[1];
  at.makeSafe();
  at.radius = THREE.MathUtils.clamp(at.radius * move[2], controls.minDistance, controls.maxDistance);
  camera.position.copy(controls.target).add(offset.setFromSpherical(at));
  controls.update();
  return true;
}
