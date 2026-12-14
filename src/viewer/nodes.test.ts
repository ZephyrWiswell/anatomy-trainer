import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { indexNodes, ownMeshes, splitNestedMeshes } from './nodes.ts';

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
