/**
 * Builds public/models/skeletal.glb from the untouched original in models-src/. Each bone's separate
 * patches are welded into one surface, then coarse bones are subdivided so curves look round.
 * Bones in models-src/ct-bones.glb (see fit-ct-bones.ts) replace the original's shape on both sides.
 * Node names and transforms don't change, so items and landmarks keep pointing at the right spots.
 */
import { NodeIO, type Mesh, type Node } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRDracoMeshCompression } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import { fileURLToPath } from 'node:url';
import { faceOutward, normalsOf, patchSize, subdivide, weld, type TriMesh } from './smooth-mesh.ts';

const WELD = 1e-4; // share of the bone's size
const MAX_ROUNDS = 2;
const MAX_TRIANGLES = 14_000; // a bone isn't subdivided past this, so already-detailed ones stay as they are...
const COARSE_PATCH = 0.02; // ...unless its surface still has patches this wide (share of its size),
const MAX_TRIANGLES_COARSE = 45_000; // which happens when most triangles sit in a few tiny details

const path = (p: string) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});
const doc = await io.read(path('models-src/skeletal.glb'));
const scans = new Map<string, TriMesh>();
for (const node of (await io.read(path('models-src/ct-bones.glb'))).getRoot().listNodes()) {
  const prim = node.getMesh()!.listPrimitives()[0];
  scans.set(node.getName(), {
    positions: Float64Array.from(prim.getAttribute('POSITION')!.getArray()!),
    indices: Uint32Array.from(prim.getIndices()!.getArray()!),
  });
}
/** The CT scan for a mesh, if there is one. Left bones mirror the right one's mesh, so they get it too. */
const scanOf = (mesh: Mesh): TriMesh | undefined =>
  mesh.listParents().flatMap((p) => scans.get((p as Node).getName()) ?? [])[0];
const buffer = doc.getRoot().listBuffers()[0];
let before = 0;
let after = 0;

for (const mesh of doc.getRoot().listMeshes()) {
  const prims = mesh.listPrimitives();
  const positions: number[] = [];
  const indices: number[] = [];
  for (const prim of prims) {
    const base = positions.length / 3;
    for (const v of prim.getAttribute('POSITION')!.getArray()!) positions.push(v);
    for (const i of prim.getIndices()!.getArray()!) indices.push(i + base);
  }
  before += indices.length / 3;
  const [min, max] = [[0, 1, 2].map(() => Infinity), [0, 1, 2].map(() => -Infinity)];
  positions.forEach((v, i) => {
    min[i % 3] = Math.min(min[i % 3], v);
    max[i % 3] = Math.max(max[i % 3], v);
  });
  const size = Math.hypot(...max.map((v, k) => v - min[k]));
  let out: TriMesh = weld({ positions: Float64Array.from(positions), indices: Uint32Array.from(indices) }, size * WELD);
  out = faceOutward(out);
  const scan = scanOf(mesh);
  if (scan) out = scan;
  for (let r = 0; !scan && r < MAX_ROUNDS; r++) {
    const next = (out.indices.length / 3) * 4;
    const coarse = patchSize(out) > size * COARSE_PATCH;
    if (next > (coarse ? MAX_TRIANGLES_COARSE : MAX_TRIANGLES)) break;
    out = subdivide(out);
  }
  after += out.indices.length / 3;

  const accessor = (type: 'VEC3' | 'SCALAR', array: Float32Array<ArrayBuffer> | Uint32Array<ArrayBuffer>) =>
    doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  const merged = doc
    .createPrimitive()
    .setMaterial(prims[0].getMaterial())
    .setIndices(accessor('SCALAR', Uint32Array.from(out.indices)))
    .setAttribute('POSITION', accessor('VEC3', Float32Array.from(out.positions)))
    .setAttribute('NORMAL', accessor('VEC3', Float32Array.from(normalsOf(out))));
  for (const prim of prims) {
    const old = [...prim.listAttributes(), prim.getIndices()!];
    prim.dispose();
    for (const a of old) if (a.listParents().every((p) => p === doc.getRoot() || p === buffer)) a.dispose();
  }
  mesh.addPrimitive(merged);
}

doc
  .createExtension(KHRDracoMeshCompression)
  .setRequired(true)
  .setEncoderOptions({ quantizationBits: { POSITION: 14, NORMAL: 10 } });
await io.write(path('public/models/skeletal.glb'), doc);
console.log(`skeletal.glb: ${before} -> ${after} triangles, ${scans.size} bones from CT`);
