// Builds public/models/regions.glb: body cavities, abdominal regions and quadrants, and planes. None of these are
// structures in Z-Anatomy, so each is worked out from the parts that bound it (lungs, diaphragm, bones, brain).
// Run with: node scripts/make-regions.ts
import { fileURLToPath } from 'node:url';
import { Document, NodeIO, type Node } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRDracoMeshCompression } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import * as THREE from 'three';
import { surfaceNets, type Solid } from './surface-nets.ts';

const path = (p: string) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

// Meters, Y up, the body faces +Z and its left side is +X.
type P = [number, number, number];
const read = async (model: string) => (await io.read(path(`public/models/${model}.glb`))).getRoot().listNodes();
const sources = { skeletal: await read('skeletal'), visceral: await read('visceral'), muscular: await read('muscular'), nervous: await read('nervous'), cardiovascular: await read('cardiovascular') };

function points(model: keyof typeof sources, name: RegExp): P[] {
  const out: P[] = [];
  for (const node of sources[model] as Node[]) {
    if (!node.getMesh() || !name.test(node.getName())) continue;
    const m = new THREE.Matrix4().fromArray(node.getWorldMatrix());
    const v = new THREE.Vector3();
    const e: number[] = [];
    for (const prim of node.getMesh()!.listPrimitives()) {
      const a = prim.getAttribute('POSITION')!;
      for (let i = 0; i < a.getCount(); i++) {
        a.getElement(i, e);
        out.push(v.set(e[0], e[1], e[2]).applyMatrix4(m).toArray() as P);
      }
    }
  }
  if (out.length === 0) throw new Error(`Nothing in ${model} matches ${name}`);
  return out;
}

const minOf = (list: number[]) => list.reduce((a, b) => (b < a ? b : a), Infinity);
const maxOf = (list: number[]) => list.reduce((a, b) => (b > a ? b : a), -Infinity);
const lerp = THREE.MathUtils.lerp;
/** A value that changes with height, read off between known heights. */
function byHeight(known: [y: number, value: number][]): (y: number) => number {
  const sorted = [...known].sort((a, b) => a[0] - b[0]);
  return (y) => {
    if (y <= sorted[0][0]) return sorted[0][1];
    for (let i = 1; i < sorted.length; i++) {
      const [y1, v1] = sorted[i];
      const [y0, v0] = sorted[i - 1];
      if (y <= y1) return lerp(v0, v1, (y - y0) / (y1 - y0));
    }
    return sorted.at(-1)![1];
  };
}

/** The space inside a set of points: at each height, the outline drawn tightly around the points near it. */
function inside(pts: P[], grow = 0, step = 0.01): Solid {
  const ANGLES = 64;
  const lowest = minOf(pts.map((p) => p[1]));
  const highest = maxOf(pts.map((p) => p[1]));
  const levels: { cx: number; cz: number; r: number[] }[] = [];
  const count = Math.max(1, Math.ceil((highest - lowest) / step));
  for (let i = 0; i <= count; i++) {
    const y = lowest + i * step;
    const near = pts.filter((p) => Math.abs(p[1] - y) <= step);
    if (near.length < 3) {
      levels.push(levels.at(-1) ?? { cx: 0, cz: 0, r: Array(ANGLES).fill(0) });
      continue;
    }
    const xs = near.map((p) => p[0]);
    const zs = near.map((p) => p[2]);
    const cx = (minOf(xs) + maxOf(xs)) / 2;
    const cz = (minOf(zs) + maxOf(zs)) / 2;
    // Outline of the convex hull, from its support in every direction.
    const support = Array.from({ length: ANGLES }, (_, a) => {
      const t = (a / ANGLES) * 2 * Math.PI;
      return maxOf(near.map((p) => (p[0] - cx) * Math.cos(t) + (p[2] - cz) * Math.sin(t))) + grow;
    });
    levels.push({ cx, cz, r: support });
  }
  const within = (level: { cx: number; cz: number; r: number[] }, x: number, z: number) =>
    level.r.every((r, a) => (x - level.cx) * Math.cos((a / ANGLES) * 2 * Math.PI) + (z - level.cz) * Math.sin((a / ANGLES) * 2 * Math.PI) <= r);
  return (x, y, z) => {
    if (y < lowest - grow || y > highest + grow) return false;
    const at = THREE.MathUtils.clamp((y - lowest) / step, 0, count);
    const lo = levels[Math.floor(at)];
    const hi = levels[Math.min(count, Math.ceil(at))];
    const t = at - Math.floor(at);
    return within({ cx: lerp(lo.cx, hi.cx, t), cz: lerp(lo.cz, hi.cz, t), r: lo.r.map((r, i) => lerp(r, hi.r[i], t)) }, x, z);
  };
}

/** Highest point of a sheet above each spot, filled in and smoothed. */
function heightField(pts: P[], cell = 0.008): (x: number, z: number) => number {
  const key = (i: number, k: number) => `${i},${k}`;
  const top = new Map<string, number>();
  for (const [x, y, z] of pts) {
    const k = key(Math.round(x / cell), Math.round(z / cell));
    top.set(k, Math.max(top.get(k) ?? -Infinity, y));
  }
  const cells = [...top].map(([k, y]) => [...k.split(',').map((n) => Number(n) * cell), y] as P);
  const memo = new Map<string, number>();
  return (x, z) => {
    const k = key(Math.round(x / 0.004), Math.round(z / 0.004));
    let y = memo.get(k);
    if (y === undefined) {
      let sum = 0;
      let weight = 0;
      for (const [cx, cz, cy] of cells) {
        const w = 1 / (((cx - x) ** 2 + (cz - z) ** 2) / cell ** 2 + 0.3) ** 2;
        sum += w * cy;
        weight += w;
      }
      memo.set(k, (y = sum / weight));
    }
    return y;
  };
}

// --- What bounds the trunk ---
const vertebrae = points('skeletal', /^(Vertebra (T|L)\d+|Vertebra C7|Sacrum)$/);
const midline = vertebrae.filter((p) => Math.abs(p[0]) < 0.012);
const levelsOf = (from: number, to: number, step = 0.02) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);
const spineFront = byHeight(levelsOf(0.86, 1.45).map((y) => [y, maxOf(midline.filter((p) => Math.abs(p[1] - y) < 0.012).map((p) => p[2]))]));
const inSpine: Solid = (x, y, z) => z < spineFront(y) + 0.003 && Math.abs(x) < 0.026;

const dome = heightField(points('muscular', /^Diaphragm$/));
const chest = inside(points('visceral', /^Pleura$/));
const innerWall = inside([...points('muscular', /^Transversus abdominis muscle\.[lr]$/), ...points('muscular', /^Diaphragm$/)], -0.004);
const outerWall = inside(points('muscular', /^(External abdominal oblique|Rectus abdominis|Transversus abdominis) muscle\.[lr]$/));

// --- Pelvis ---
const hips = points('skeletal', /^Hip bone\.[lr]$/);
const pubis = hips.filter((p) => Math.abs(p[0]) < 0.012);
const pubicTop = pubis.reduce((a, b) => (b[1] > a[1] ? b : a));
const promontory = points('skeletal', /^Sacrum$/).filter((p) => Math.abs(p[0]) < 0.012 && p[1] > 0.955).reduce((a, b) => (b[2] > a[2] ? b : a));
/** The pelvic inlet slopes from the sacral promontory down to the top of the pubic bones. */
const inlet = (z: number) => lerp(pubicTop[1], promontory[1], (z - pubicTop[2]) / (promontory[2] - pubicTop[2]));
const pelvisSide = byHeight(levelsOf(0.83, 0.97).map((y) => [y, minOf(hips.filter((p) => Math.abs(p[1] - y) < 0.012 && p[2] < 0.02 && p[2] > -0.05).map((p) => Math.abs(p[0])))]));
const sacrumAndCoccyx = points('skeletal', /^(Sacrum|Coccyx)$/).filter((p) => Math.abs(p[0]) < 0.012);
const sacrumFront = byHeight(levelsOf(0.84, 0.97).map((y) => [y, maxOf(sacrumAndCoccyx.filter((p) => Math.abs(p[1] - y) < 0.012).map((p) => p[2]))]));
// The back of the pubic bones slants forward as it rises; above them the inlet is the limit.
const pubisBack = byHeight([...[0.832, 0.84, 0.848].map((y): [number, number] => [y, minOf(pubis.filter((p) => Math.abs(p[1] - y) < 0.006).map((p) => p[2]))]), [pubicTop[1] + 0.004, pubicTop[2]]]);
const PELVIC_FLOOR = 0.832;
console.log({ pubicTop, promontory, pubisBack: [0.832, 0.84, 0.848, 0.86].map(pubisBack) });

// --- Cavities ---
const thoracic: Solid = (x, y, z) => chest(x, y, z) && y > dome(x, z) && !inSpine(x, y, z);
const heart = inside(points('cardiovascular', /^(Left|Right) (atrium|ventricle)$/), 0.004);
const pericardial: Solid = (x, y, z) => heart(x, y, z) && y > dome(x, z) - 0.004;
const lung = { l: inside(points('visceral', /lobe of left lung$/), 0.002), r: inside(points('visceral', /lobe of right lung$/), 0.002) };
const pleural = (side: 'l' | 'r'): Solid => (x, y, z) =>
  lung[side](x, y, z) && y > dome(x, z) && !pericardial(x, y, z) && !inSpine(x, y, z) && (side === 'l' ? x > 0.017 : x < -0.013);
const [leftPleural, rightPleural] = [pleural('l'), pleural('r')];
// Everything between the lungs, from the spine to the breastbone.
const mediastinum: Solid = (x, y, z) => thoracic(x, y, z) && !leftPleural(x, y, z) && !rightPleural(x, y, z) && x > -0.045 && x < 0.075 && (pericardial(x, y, z) || (x > -0.03 && x < 0.036));
const pelvic: Solid = (x, y, z) => {
  if (y < PELVIC_FLOOR || y > inlet(z)) return false;
  const back = sacrumFront(y) + 0.003;
  const front = pubisBack(y) - 0.002;
  const middle = (back + front) / 2;
  return ((x / (pelvisSide(y) - 0.002)) ** 2 + ((z - middle) / ((front - back) / 2)) ** 2) <= 1;
};
const abdominal: Solid = (x, y, z) => innerWall(x, y, z) && y <= dome(x, z) - 0.004 && y > inlet(z) && y > pubicTop[1] && !inSpine(x, y, z);
const brain = inside(points('nervous', /gyr|sulcus|cuneus|parietal lobule|semilunar lobule|quadrangular lobule|gracile lobule|biventral lobule|pons|tonsil of cerebellum/i));
const cranial: Solid = (x, y, z) => brain(x, y, z);

const dura = points('nervous', /^Spinal dura$/);
const duraLow = minOf(dura.map((p) => p[1]));
const at = (pts: P[], y: number) => pts.filter((p) => Math.abs(p[1] - y) < 0.008).map((p) => p[2]);
const lowBack = (y: number) => minOf(at(midline, y));
const setBack = (minOf(at(dura, duraLow + 0.01)) + maxOf(at(dura, duraLow + 0.01))) / 2 - lowBack(duraLow + 0.01);
const canalZ = byHeight([
  ...levelsOf(duraLow + 0.01, 1.54, 0.01).map((y): [number, number] => [y, (minOf(at(dura, y)) + maxOf(at(dura, y))) / 2]),
  // Below the cord's covering, the canal keeps the same depth in the lumbar vertebrae and runs close under the back of the sacrum.
  [1.0, lowBack(1.0) + setBack], [0.965, lowBack(0.965) + setBack * 0.8], [0.93, lowBack(0.93) + 0.016], [0.89, lowBack(0.89) + 0.012],
]);
const vertebral: Solid = (x, y, z) => {
  const r = y < 0.95 ? lerp(0.008, 0.011, THREE.MathUtils.clamp((y - 0.88) / 0.07, 0, 1)) : 0.011;
  return y > 0.885 && y < 1.565 && x * x + (z - canalZ(y)) ** 2 < r * r;
};

// --- Abdominal regions: the midclavicular lines cross the subcostal and transtubercular planes ---
const clavicle = points('skeletal', /^Clavicle\.l$/).map((p) => p[0]);
const MIDCLAVICULAR = (minOf(clavicle) + maxOf(clavicle)) / 2;
const SUBCOSTAL = minOf(points('skeletal', /^Costal cartilage of tenth rib\.[lr]$/).map((p) => p[1]));
const TRANSTUBERCULAR = minOf(points('skeletal', /^Vertebra L4$/).map((p) => p[1])) - 0.005; // through the body of L5
const UMBILICUS = minOf(points('skeletal', /^Vertebra L3$/).map((p) => p[1])) + 0.004; // the disc between L3 and L4
const BOTTOM = pubicTop[1] - 0.01;
const GAP = 0.002;
console.log({ MIDCLAVICULAR, SUBCOSTAL, TRANSTUBERCULAR, UMBILICUS });
const front: Solid = (x, y, z) => outerWall(x, y, z) && y > BOTTOM && y < dome(x, z) && !inSpine(x, y, z) && z > -0.045;
const cell = (x0: number, x1: number, y0: number, y1: number): Solid => (x, y, z) => x > x0 + GAP && x < x1 - GAP && y > y0 + GAP && y < y1 - GAP && front(x, y, z);
const M = MIDCLAVICULAR;

const solids: Record<string, { group: string; solid: Solid }> = {
  'Cranial cavity': { group: 'cavity', solid: cranial },
  'Vertebral canal': { group: 'cavity', solid: vertebral },
  'Dorsal body cavity': { group: 'cavity', solid: (x, y, z) => cranial(x, y, z) || vertebral(x, y, z) },
  'Thoracic cavity': { group: 'cavity', solid: thoracic },
  'Pleural cavity.l': { group: 'cavity', solid: leftPleural },
  'Pleural cavity.r': { group: 'cavity', solid: rightPleural },
  'Pericardial cavity': { group: 'cavity', solid: pericardial },
  Mediastinum: { group: 'cavity', solid: mediastinum },
  'Abdominal cavity': { group: 'cavity', solid: abdominal },
  'Pelvic cavity': { group: 'cavity', solid: pelvic },
  'Abdominopelvic cavity': { group: 'cavity', solid: (x, y, z) => abdominal(x, y, z) || pelvic(x, y, z) },
  'Ventral body cavity': { group: 'cavity', solid: (x, y, z) => thoracic(x, y, z) || abdominal(x, y, z) || pelvic(x, y, z) },
  'Hypochondriac region.r': { group: 'region', solid: cell(-1, -M, SUBCOSTAL, 2) },
  'Epigastric region': { group: 'region', solid: cell(-M, M, SUBCOSTAL, 2) },
  'Hypochondriac region.l': { group: 'region', solid: cell(M, 1, SUBCOSTAL, 2) },
  'Lumbar region.r': { group: 'region', solid: cell(-1, -M, TRANSTUBERCULAR, SUBCOSTAL) },
  'Umbilical region': { group: 'region', solid: cell(-M, M, TRANSTUBERCULAR, SUBCOSTAL) },
  'Lumbar region.l': { group: 'region', solid: cell(M, 1, TRANSTUBERCULAR, SUBCOSTAL) },
  'Iliac region.r': { group: 'region', solid: cell(-1, -M, 0, TRANSTUBERCULAR) },
  'Hypogastric region': { group: 'region', solid: cell(-M, M, 0, TRANSTUBERCULAR) },
  'Iliac region.l': { group: 'region', solid: cell(M, 1, 0, TRANSTUBERCULAR) },
  'Upper quadrant.r': { group: 'quadrant', solid: cell(-1, 0, UMBILICUS, 2) },
  'Upper quadrant.l': { group: 'quadrant', solid: cell(0, 1, UMBILICUS, 2) },
  'Lower quadrant.r': { group: 'quadrant', solid: cell(-1, 0, 0, UMBILICUS) },
  'Lower quadrant.l': { group: 'quadrant', solid: cell(0, 1, 0, UMBILICUS) },
};

const box = (w: number, h: number, d: number, x: number, y: number, z: number, tilt = 0) =>
  new THREE.BoxGeometry(w, h, d).applyMatrix4(new THREE.Matrix4().makeRotationZ(tilt).setPosition(x, y, z));
const THIN = 0.003;
const Z = 0.01; // middle of the body, front to back
const planes: Record<string, { group: string; geometry: THREE.BufferGeometry }> = {
  'Median plane': { group: 'plane', geometry: box(THIN, 1.8, 0.42, 0, 0.87, Z) },
  'Parasagittal plane': { group: 'plane', geometry: box(THIN, 1.8, 0.42, 0.11, 0.87, Z) },
  'Frontal plane': { group: 'plane', geometry: box(0.8, 1.8, THIN, 0, 0.87, Z) },
  'Transverse plane': { group: 'plane', geometry: box(0.8, THIN, 0.42, 0, 1.3, Z) },
  'Oblique plane': { group: 'plane', geometry: box(0.72, THIN, 0.42, 0, 1.2, Z, 0.62) },
  'Midclavicular line.l': { group: 'line', geometry: box(0.006, 0.6, 0.006, M, 1.13, 0.135) },
  'Midclavicular line.r': { group: 'line', geometry: box(0.006, 0.6, 0.006, -M, 1.13, 0.135) },
  'Subcostal plane': { group: 'line', geometry: box(0.38, THIN, 0.26, 0, SUBCOSTAL, 0.03) },
  'Transtubercular plane': { group: 'line', geometry: box(0.38, THIN, 0.26, 0, TRANSTUBERCULAR, 0.03) },
};

// --- Write ---
const doc = new Document();
const buffer = doc.createBuffer();
const scene = doc.createScene('regions');
const material = doc.createMaterial('region');
function add(name: string, group: string, positions: Float32Array<ArrayBuffer>, normals: Float32Array<ArrayBuffer>, indices: Uint32Array<ArrayBuffer>): void {
  const prim = doc.createPrimitive().setMaterial(material)
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(indices).setBuffer(buffer))
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(positions).setBuffer(buffer))
    .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(normals).setBuffer(buffer));
  scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)).setExtras({ za_name: name, group }));
}
for (const [name, { group, solid }] of Object.entries(solids)) {
  const cellSize = /canal|Dorsal/.test(name) ? 0.004 : 0.006;
  const mesh = surfaceNets(solid, [-0.16, 0.8, -0.125], [0.16, 1.73, 0.145], cellSize, /canal/.test(name) ? 2 : /Cranial|Dorsal/.test(name) ? 4 : 3);
  if (mesh.indices.length === 0) throw new Error(`${name} is empty`);
  add(name, group, mesh.positions, mesh.normals, mesh.indices);
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
  g.computeBoundingBox();
  console.log(name.padEnd(26), String(mesh.indices.length / 3).padStart(6), `${(mesh.volume * 1e6).toFixed(0)} mL`.padStart(9), g.boundingBox!.min.toArray().map((n) => n.toFixed(2)).join(' '), '|', g.boundingBox!.max.toArray().map((n) => n.toFixed(2)).join(' '));
}
for (const [name, { group, geometry }] of Object.entries(planes)) {
  geometry.computeVertexNormals();
  add(name, group, Float32Array.from(geometry.attributes.position.array), Float32Array.from(geometry.attributes.normal.array), Uint32Array.from(geometry.index!.array));
}
doc.createExtension(KHRDracoMeshCompression).setRequired(true).setEncoderOptions({ quantizationBits: { POSITION: 12, NORMAL: 8 } });
await io.write(path('public/models/regions.glb'), doc);
