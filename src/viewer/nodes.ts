import * as THREE from 'three';

/** Camera direction for front-facing views (glTF is Y-up; the skeleton faces +Z). */
export const VIEW_FRONT = new THREE.Vector3(0, 0.15, 1).normalize();

/** The original glTF node name. GLTFLoader sanitizes `.name`, so Z-Anatomy's name lives in `userData.za_name`. */
export function nodeName(obj: THREE.Object3D): string | undefined {
  const name: unknown = obj.userData.za_name;
  return typeof name === 'string' ? name : undefined;
}

/**
 * Z-Anatomy nests some structures inside another structure's mesh (the Brachiocephalic trunk is a
 * child of the Aortic arch mesh). three.js hides children with their parent, so hiding the arch
 * would hide the trunk too. This moves each such mesh into a plain group that takes over its name
 * and transform, so every mesh can be shown or hidden on its own. Call before `indexNodes`.
 */
export function splitNestedMeshes(root: THREE.Object3D): void {
  const nested: THREE.Mesh[] = [];
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh && obj.children.length > 0) nested.push(obj as THREE.Mesh);
  });
  for (const mesh of nested) {
    const group = new THREE.Group();
    group.name = mesh.name;
    group.userData = mesh.userData;
    mesh.userData = {};
    group.position.copy(mesh.position);
    group.quaternion.copy(mesh.quaternion);
    group.scale.copy(mesh.scale);
    mesh.position.set(0, 0, 0);
    mesh.quaternion.identity();
    mesh.scale.set(1, 1, 1);
    mesh.parent!.add(group);
    group.add(mesh, ...mesh.children);
  }
}

/** Maps each node name to its outermost object in the model. */
export function indexNodes(root: THREE.Object3D): Map<string, THREE.Object3D> {
  const nodes = new Map<string, THREE.Object3D>();
  root.traverse((obj) => {
    const n = nodeName(obj);
    if (n !== undefined && !nodes.has(n)) nodes.set(n, obj);
  });
  return nodes;
}

/** Meshes that belong to `root` itself, not to descendant nodes with their own names. */
export function ownMeshes<M extends THREE.Mesh = THREE.Mesh>(root: THREE.Object3D): M[] {
  const out: M[] = [];
  const visit = (obj: THREE.Object3D, isRoot: boolean) => {
    const name = nodeName(obj);
    if (!isRoot && name !== undefined && name !== nodeName(root)) return;
    if ((obj as THREE.Mesh).isMesh) out.push(obj as M);
    for (const child of obj.children) visit(child, false);
  };
  visit(root, true);
  return out;
}

/** World-space bounding box of a set of meshes. */
export function meshesBox(meshes: THREE.Mesh[]): THREE.Box3 {
  const box = new THREE.Box3();
  for (const mesh of meshes) {
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    box.union(mesh.geometry.boundingBox!.clone().applyMatrix4(mesh.matrixWorld));
  }
  return box;
}
