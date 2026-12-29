/**
 * Builds models-src/ct-bones.glb from the Visible Human CT bones (BoneHub, CC BY 4.0), fitted onto the
 * app's own skeleton. Run once with the folder holding the downloaded STL files:
 *   node scripts/fit-ct-bones.ts <folder>
 * from https://huggingface.co/datasets/BoneHub/visible-human-3d-models (male, right side and midline).
 * `npm run smooth` then puts the bones listed in ct-bones.glb into the skeleton.
 */
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRDracoMeshCompression } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import { MeshoptSimplifier } from 'meshoptimizer';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { align, bend, gap, sampleSurface } from './fit-mesh.ts';
import { irregularEdges, normalsOf, weld, type TriMesh } from './smooth-mesh.ts';

/**
 * Scan file, our bone, most triangles. Only bones where the scan looks better and loses nothing: it blurs the
 * facets and small holes of hand, foot, neck and thoracic bones, and it has no separate skull or finger bones.
 */
const BONES: [file: string, name: string, triangles: number][] = [
  ...[1, 2, 3, 4, 5].map((n): [string, string, number] => [`VERTEBRA_L${n}`, `Vertebra L${n}`, 16_000]),
  ['HIP_RIGHT', 'Hip bone.r', 30_000],
  ['FEMUR_RIGHT', 'Femur.r', 24_000],
  ['TIBIA_RIGHT', 'Tibia.r', 24_000],
  ['PATELLA_RIGHT', 'Patella.r', 10_000],
];
const SAMPLES = 1500;
const REACH = 0.1; // how local the bending may be, as a share of the bone's size

const folder = process.argv[2];
if (!folder || !existsSync(folder)) throw new Error('Usage: node scripts/fit-ct-bones.ts <folder with the STL files>');
const path = (p: string) => fileURLToPath(new URL(`../${p}`, import.meta.url));
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});
const skeleton = await io.read(path('models-src/skeletal.glb'));
const nodes = new Map(skeleton.getRoot().listNodes().filter((n) => n.getMesh()).map((n) => [n.getName(), n]));

/** Reads a binary STL, turned from the scanner's axes (z up, millimetres) to ours (y up). */
function readStl(file: string): TriMesh {
  const b = readFileSync(join(folder, `${file}.stl`));
  const n = b.readUInt32LE(80);
  const positions = new Float64Array(n * 9);
  for (let v = 0; v < n * 3; v++) {
    const o = 84 + 50 * Math.floor(v / 3) + 12 + 12 * (v % 3);
    positions.set([b.readFloatLE(o), b.readFloatLE(o + 8), -b.readFloatLE(o + 4)], 3 * v);
  }
  return weld({ positions, indices: Uint32Array.from({ length: n * 3 }, (_, i) => i) }, 1e-3);
}

function trim(mesh: TriMesh, triangles: number): TriMesh {
  if (mesh.indices.length <= triangles * 3) return mesh;
  const flat = Float32Array.from(mesh.positions);
  const [indices] = MeshoptSimplifier.simplify(mesh.indices, flat, 3, triangles * 3, 1);
  const [remap, count] = MeshoptSimplifier.compactMesh(indices);
  const positions = new Float64Array(count * 3);
  remap.forEach((to, from) => {
    if (to !== 0xffffffff) positions.set(mesh.positions.subarray(3 * from, 3 * from + 3), 3 * to);
  });
  return { positions, indices };
}

/** Our bone, in world space. */
function ours(name: string): TriMesh {
  const node = nodes.get(name)!;
  const m = new THREE.Matrix4().fromArray(node.getWorldMatrix());
  const positions: number[] = [];
  const indices: number[] = [];
  for (const prim of node.getMesh()!.listPrimitives()) {
    const base = positions.length / 3;
    const p = prim.getAttribute('POSITION')!.getArray()!;
    for (let i = 0; i < p.length; i += 3) positions.push(...new THREE.Vector3(p[i], p[i + 1], p[i + 2]).applyMatrix4(m).toArray());
    for (const i of prim.getIndices()!.getArray()!) indices.push(i + base);
  }
  return { positions: Float64Array.from(positions), indices: Uint32Array.from(indices) };
}

const out = new Document();
out.createExtension(KHRDracoMeshCompression).setRequired(true).setEncoderOptions({ quantizationBits: { POSITION: 14, NORMAL: 10 } });
const buffer = out.createBuffer();
const scene = out.createScene();

for (const [file, name, triangles] of BONES) {
  const scan = readStl(file);
  const scanSamples = sampleSurface(scan, SAMPLES);
  const targetSamples = sampleSurface(ours(name), SAMPLES);
  const fit = align(scanSamples, targetSamples);
  const placed = scanSamples.map(({ p, n }) => ({ p: p.clone().applyMatrix4(fit), n: n.clone().transformDirection(fit) }));
  const size = new THREE.Box3().setFromPoints(targetSamples.map((s) => s.p)).getSize(new THREE.Vector3()).length();
  const move = bend(placed, targetSamples, size * REACH);
  const share = (d: number) => `${((100 * d) / size).toFixed(1)}%`;

  const mesh = trim(scan, triangles);
  const toLocal = new THREE.Matrix4().fromArray(nodes.get(name)!.getWorldMatrix()).invert();
  const positions = new Float64Array(mesh.positions.length);
  for (let i = 0; i < positions.length; i += 3)
    positions.set(move(new THREE.Vector3().fromArray(mesh.positions, i).applyMatrix4(fit)).applyMatrix4(toLocal).toArray(), i);
  const local: TriMesh = { positions, indices: mesh.indices };
  const after = gap(placed.map((s) => ({ p: move(s.p), n: s.n })), targetSamples);
  console.log(
    `${name}: ${local.indices.length / 3} triangles, gap ${share(gap(placed, targetSamples))} -> ${share(after)}, ` +
      `odd edges ${irregularEdges(local)}`,
  );
  const accessor = (type: 'VEC3' | 'SCALAR', array: Float32Array<ArrayBuffer> | Uint32Array<ArrayBuffer>) =>
    out.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  const prim = out
    .createPrimitive()
    .setIndices(accessor('SCALAR', Uint32Array.from(local.indices)))
    .setAttribute('POSITION', accessor('VEC3', Float32Array.from(local.positions)))
    .setAttribute('NORMAL', accessor('VEC3', Float32Array.from(normalsOf(local))));
  scene.addChild(out.createNode(name).setMesh(out.createMesh(name).addPrimitive(prim)));
}
await io.write(path('models-src/ct-bones.glb'), out);
