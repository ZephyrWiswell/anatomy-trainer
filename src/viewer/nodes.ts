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

/**
 * The direction the surface around a spot faces (average world-space normal of the vertices near it),
 * so the camera can look at a bone marking from the side it's on. When the spot sits in a hole
 * (a foramen), the search widens until it reaches the rim. Null if the meshes have no surface nearby.
 */
export function surfaceDirection(meshes: THREE.Mesh[], center: THREE.Vector3, radius: number): THREE.Vector3 | null {
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let reach = radius; reach <= radius * 8; reach *= 2) {
    const sum = new THREE.Vector3();
    let count = 0;
    for (const mesh of meshes) {
      const geometry = mesh.geometry;
      if (!geometry.attributes.normal) geometry.computeVertexNormals();
      const pos = geometry.attributes.position;
      const nor = geometry.attributes.normal;
      const normalMatrix = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
      for (let i = 0; i < pos.count; i++) {
        p.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
        if (p.distanceTo(center) > reach) continue;
        sum.add(n.fromBufferAttribute(nor, i).applyMatrix3(normalMatrix).normalize());
        count++;
      }
    }
    if (count > 0 && sum.lengthSq() > 1e-12) return sum.normalize();
  }
  return null;
}

const MIN_SAMPLES = 6;

/** Evenly spread directions on a sphere, leaving out near-vertical ones (the orbit controls can't turn around those). */
const VIEW_CANDIDATES: THREE.Vector3[] = (() => {
  const out: THREE.Vector3[] = [];
  const n = 48;
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n;
    const r = Math.sqrt(1 - y * y);
    const phi = i * Math.PI * (3 - Math.sqrt(5));
    if (Math.abs(y) < 0.95) out.push(new THREE.Vector3(Math.cos(phi) * r, y, Math.sin(phi) * r));
  }
  return out;
})();

/**
 * The direction to look from so most of a bone-marking spot can be seen: for each candidate
 * direction, counts the surface points inside the spot that face that way and aren't hidden behind
 * another part of the meshes. Among the best directions, picks the one nearest `prefer` (the current
 * view) so the camera turns as little as possible. When the spot sits in a hole (a foramen), the
 * search widens to the rim. `facing` limits the spot to surfaces facing that way, as the glow does.
 */
export function bestViewDirection(
  meshes: THREE.Mesh[],
  center: THREE.Vector3,
  radius: number,
  prefer: THREE.Vector3,
  facing: THREE.Vector3 | null = null,
): THREE.Vector3 | null {
  const samples: { p: THREE.Vector3; n: THREE.Vector3; w: number }[] = [];
  // Widen until there are enough points to judge (a coarse mesh may have none inside a small spot).
  for (let reach = radius; reach <= radius * 8 && samples.length < MIN_SAMPLES; reach *= 2) {
    samples.length = 0;
    for (const mesh of meshes) {
      const geometry = mesh.geometry;
      if (!geometry.attributes.normal) geometry.computeVertexNormals();
      const pos = geometry.attributes.position;
      const nor = geometry.attributes.normal;
      const normalMatrix = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
      for (let i = 0; i < pos.count; i++) {
        const p = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
        if (p.distanceTo(center) > reach) continue;
        const n = new THREE.Vector3().fromBufferAttribute(nor, i).applyMatrix3(normalMatrix).normalize();
        if (facing && n.dot(facing) <= 0) continue;
        // Points inside the spot glow; points found by widening only help aim at a hole.
        samples.push({ p, n, w: p.distanceTo(center) <= radius ? 1 : 0.2 });
      }
    }
  }
  if (samples.length === 0) return null;
  // Thin the points to judge (cheap enough per question), always keeping some that glow. When some
  // glow, the extra points from widening barely count; they only matter for a spot in a hole.
  const thin = <T,>(list: T[], max: number) => list.filter((_, i) => i % Math.ceil(list.length / max) === 0);
  const core = samples.filter((s) => s.w === 1);
  const rest = samples.filter((s) => s.w !== 1).map((s) => ({ ...s, w: core.length > 0 ? 0.05 : 1 }));
  const picked = [...thin(core, 40), ...thin(rest, 20)];
  const ray = new THREE.Raycaster();
  const eps = radius * 0.02;
  // Skip hits right next to the point: on a curved surface the neighbouring triangles would count as blocking it.
  ray.near = radius * 0.3;
  // The current view comes first, so the camera stays put when it already sees the spot well.
  const candidates = [prefer.clone().normalize(), ...VIEW_CANDIDATES];
  const scores = candidates.map((dir) => {
    let seen = 0; // points seen, counted by how squarely they face the camera
    for (const { p, n, w } of picked) {
      const facingCamera = n.dot(dir);
      if (facingCamera < 0.15) continue;
      ray.set(p.clone().addScaledVector(dir, eps), dir);
      if (ray.intersectObjects(meshes, false).length === 0) seen += w * facingCamera;
    }
    return seen;
  });
  const best = Math.max(...scores);
  if (best === 0) return null;
  let choice: THREE.Vector3 | null = null;
  candidates.forEach((dir, i) => {
    if (scores[i] >= best * 0.8 && (!choice || dir.dot(prefer) > choice.dot(prefer))) choice = dir;
  });
  return choice ? (choice as THREE.Vector3).clone() : null;
}

/** For a flat sheet (one side much thinner than the other two, like the plantar aponeurosis), the axis to look along to see it face-on. */
export function flatAxis(box: THREE.Box3): THREE.Vector3 | null {
  const size = box.getSize(new THREE.Vector3()).toArray();
  const order = [0, 1, 2].sort((a, b) => size[a] - size[b]);
  const [thin, mid] = [size[order[0]], size[order[1]]];
  if (thin >= mid * 0.35) return null;
  const axis = new THREE.Vector3();
  axis.setComponent(order[0], 1);
  return axis;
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
