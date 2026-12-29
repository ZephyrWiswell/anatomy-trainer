import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { align, bend, bestTransform, gap, sampleSurface } from './fit-mesh.ts';
import { weld, type TriMesh } from './smooth-mesh.ts';

/** A lopsided lump: no symmetry, so only one orientation fits. */
function lump(change: (v: THREE.Vector3) => THREE.Vector3 = (v) => v): TriMesh {
  const g = new THREE.IcosahedronGeometry(1, 6);
  const pos = g.attributes.position;
  const out: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(pos, i);
    v.multiplyScalar(1 + 0.5 * Math.max(0, v.x) ** 3 + 0.3 * Math.max(0, v.y + v.z - 0.5)).multiply(new THREE.Vector3(2, 1, 0.7));
    out.push(...change(v).toArray());
  }
  return weld({ positions: Float64Array.from(out), indices: Uint32Array.from({ length: pos.count }, (_, i) => i) }, 1e-6);
}

describe('bestTransform', () => {
  it('recovers a known turn, scale and move', () => {
    const real = new THREE.Matrix4().compose(new THREE.Vector3(3, -1, 2), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.4, 1, -0.3)), new THREE.Vector3(2, 2, 2));
    const from = sampleSurface(lump(), 50).map((s) => s.p);
    const found = bestTransform(from, from.map((p) => p.clone().applyMatrix4(real)));
    real.elements.forEach((v, i) => expect(found.elements[i]).toBeCloseTo(v, 5));
  });
});

describe('fitting', () => {
  const target = sampleSurface(lump(), 600);

  it('lines up a turned and scaled copy', () => {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(5, 0, 1), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.2, 0.3, 0.1)), new THREE.Vector3(9, 9, 9));
    const scan = sampleSurface(lump((v) => v.applyMatrix4(m)), 600);
    const fit = align(scan, target);
    expect(fit.clone().multiply(m).getMaxScaleOnAxis()).toBeCloseTo(1, 1);
    expect(gap(scan.map((s) => ({ p: s.p.clone().applyMatrix4(fit), n: s.n.clone().transformDirection(fit) })), target)).toBeLessThan(0.08);
  });

  it('bends a curved copy closer to the target', () => {
    const scan = sampleSurface(lump((v) => v.setY(v.y + 0.08 * v.x * v.x)), 600);
    const move = bend(scan, target, 0.6);
    const after = scan.map((s) => ({ p: move(s.p), n: s.n }));
    expect(gap(after, target)).toBeLessThan(gap(scan, target) * 0.8);
  });
});
