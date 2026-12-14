import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { bestViewDirection, flatAxis, indexNodes, ownMeshes, splitNestedMeshes, surfaceDirection } from './nodes.ts';

describe('surfaceDirection', () => {
  it('points the way the surface around a spot faces', () => {
    // A unit box: a spot on the bottom face should be viewed from below.
    const box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
    box.updateMatrixWorld(true);
    const dir = surfaceDirection([box], new THREE.Vector3(0, -0.5, 0), 0.6)!;
    expect(dir.y).toBeLessThan(-0.9);
  });

  it('follows the mesh transform', () => {
    const box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
    box.rotation.x = Math.PI; // upside down: the local bottom face now faces up
    box.position.set(5, 0, 0);
    box.updateMatrixWorld(true);
    const dir = surfaceDirection([box], new THREE.Vector3(5, 0.5, 0), 0.6)!;
    expect(dir.y).toBeGreaterThan(0.9);
  });

  it('looks further out when no surface is inside the radius (a spot in the middle of a hole)', () => {
    const box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
    box.updateMatrixWorld(true);
    expect(surfaceDirection([box], new THREE.Vector3(0, -1, 0), 0.2)).not.toBeNull();
  });
});

describe('bestViewDirection', () => {
  const box = () => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1, 10, 10, 10)); // enough vertices to sample a spot
    m.updateMatrixWorld(true);
    return m;
  };
  const front = new THREE.Vector3(0, 0.15, 1).normalize();

  it('looks at a spot on the underside from below', () => {
    const dir = bestViewDirection([box()], new THREE.Vector3(0, -0.5, 0), 0.3, front)!;
    expect(dir.y).toBeLessThan(-0.3);
  });

  it('does not look through another part that hides the spot', () => {
    // A lid hovering over the top face hides the spot from straight above and from the front.
    const lid = new THREE.Mesh(new THREE.BoxGeometry(3, 0.1, 3));
    lid.position.set(0, 0.7, 1.2);
    lid.updateMatrixWorld(true);
    const meshes = [box(), lid];
    const center = new THREE.Vector3(0, 0.5, 0);
    const dir = bestViewDirection(meshes, center, 0.3, front)!;
    const ray = new THREE.Raycaster(center.clone().addScaledVector(dir, 0.01), dir);
    expect(ray.intersectObjects(meshes, false)).toHaveLength(0);
  });

  it('keeps close to the current view when several directions are as good', () => {
    const dir = bestViewDirection([box()], new THREE.Vector3(0, 0, 0.5), 0.3, front)!;
    expect(dir.dot(front)).toBeGreaterThan(0.9);
  });
});

describe('flatAxis', () => {
  it('finds the thin side of a flat sheet', () => {
    const sole = new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.06, 0.02, 0.14));
    expect(flatAxis(sole)?.toArray()).toEqual([0, 1, 0]);
  });

  it('ignores bulky or long-thin shapes', () => {
    expect(flatAxis(new THREE.Box3(new THREE.Vector3(), new THREE.Vector3(1, 1, 1)))).toBeNull();
    // A nerve is thin in two directions; any side view shows it.
    expect(flatAxis(new THREE.Box3(new THREE.Vector3(), new THREE.Vector3(0.01, 0.4, 0.01)))).toBeNull();
  });
});

function named<T extends THREE.Object3D>(obj: T, name: string): T {
  obj.userData.za_name = name;
  return obj;
}

const mesh = () => new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));

/** Mirrors the cardiovascular model: the Brachiocephalic trunk mesh is a child of the Aortic arch mesh. */
function aorta() {
  const root = new THREE.Group();
  const arch = named(mesh(), 'Aortic arch');
  arch.position.set(1, 2, 3);
  const trunk = named(mesh(), 'Brachiocephalic trunk');
  trunk.position.set(0, 1, 0);
  arch.add(trunk);
  root.add(arch);
  root.updateMatrixWorld(true);
  return { root, arch, trunk };
}

/** True when the object would be drawn: it and every ancestor are visible. */
function drawn(obj: THREE.Object3D): boolean {
  for (let o: THREE.Object3D | null = obj; o; o = o.parent) if (!o.visible) return false;
  return true;
}

describe('splitNestedMeshes', () => {
  it('lets a nested structure show when its parent structure is hidden', () => {
    const { root, trunk } = aorta();
    splitNestedMeshes(root);
    const nodes = indexNodes(root);
    for (const m of ownMeshes(nodes.get('Aortic arch')!)) m.visible = false;
    expect(ownMeshes(nodes.get('Brachiocephalic trunk')!)).toEqual([trunk]);
    expect(drawn(trunk)).toBe(true);
  });

  it('keeps every mesh where it was and each structure owning its own mesh', () => {
    const { root, arch, trunk } = aorta();
    const before = [arch, trunk].map((m) => m.matrixWorld.clone());
    splitNestedMeshes(root);
    root.updateMatrixWorld(true);
    expect(arch.matrixWorld.equals(before[0])).toBe(true);
    expect(trunk.matrixWorld.equals(before[1])).toBe(true);
    const nodes = indexNodes(root);
    expect(ownMeshes(nodes.get('Aortic arch')!)).toEqual([arch]);
    // Landmark points are stored in the structure's local frame, so the named node keeps its transform.
    expect(nodes.get('Aortic arch')!.matrixWorld.equals(before[0])).toBe(true);
  });

  it('leaves meshes without children alone', () => {
    const root = new THREE.Group();
    const femur = named(mesh(), 'Femur.r');
    root.add(femur);
    splitNestedMeshes(root);
    expect(femur.parent).toBe(root);
    expect(indexNodes(root).get('Femur.r')).toBe(femur);
  });
});
