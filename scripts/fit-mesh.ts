/** Fits one scanned bone onto another model of the same bone. Used by fit-ct-bones.ts. */
import * as THREE from 'three';
import { normalsOf, type TriMesh } from './smooth-mesh.ts';

export interface Sample {
  p: THREE.Vector3;
  n: THREE.Vector3;
}

const at = (a: ArrayLike<number>, i: number) => new THREE.Vector3(a[3 * i], a[3 * i + 1], a[3 * i + 2]);

/** Evenly spread points on the surface, the same ones every run. */
export function sampleSurface(mesh: TriMesh, count: number): Sample[] {
  const { positions, indices } = mesh;
  const normals = normalsOf(mesh);
  const sums: number[] = [];
  let area = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const a = at(positions, indices[t]);
    area += at(positions, indices[t + 1]).sub(a).cross(at(positions, indices[t + 2]).sub(a)).length();
    sums.push(area);
  }
  const out: Sample[] = [];
  let tri = 0;
  for (let i = 0; i < count; i++) {
    const goal = ((i + 0.5) / count) * area;
    while (sums[tri] < goal && tri < sums.length - 1) tri++;
    let [u, v] = [(i * 0.7548776662) % 1, (i * 0.5698402910) % 1];
    if (u + v > 1) [u, v] = [1 - u, 1 - v];
    const w = [1 - u - v, u, v];
    const mix = (from: ArrayLike<number>) =>
      w.reduce((s, k, j) => s.addScaledVector(at(from, indices[3 * tri + j]), k), new THREE.Vector3());
    out.push({ p: mix(positions), n: mix(normals).normalize() });
  }
  return out;
}

const center = (points: THREE.Vector3[]) => points.reduce((s, p) => s.add(p), new THREE.Vector3()).divideScalar(points.length);

/** The rotation, even scale and move that best carry each `from` point to its `to` partner (Horn's method). Never mirrors. */
export function bestTransform(from: THREE.Vector3[], to: THREE.Vector3[]): THREE.Matrix4 {
  const [cf, ct] = [center(from), center(to)];
  const s = [0, 1, 2].map(() => [0, 0, 0]);
  let spread = 0;
  from.forEach((p, i) => {
    const a = p.clone().sub(cf);
    const b = to[i].clone().sub(ct).toArray();
    spread += a.lengthSq();
    a.toArray().forEach((x, r) => b.forEach((y, c) => (s[r][c] += x * y)));
  });
  const [[xx, xy, xz], [yx, yy, yz], [zx, zy, zz]] = s;
  const m = [
    [xx + yy + zz, yz - zy, zx - xz, xy - yx],
    [yz - zy, xx - yy - zz, xy + yx, zx + xz],
    [zx - xz, xy + yx, -xx + yy - zz, yz + zy],
    [xy - yx, zx + xz, yz + zy, -xx - yy + zz],
  ];
  // Largest eigenvector by power iteration, shifted so the largest eigenvalue is also the largest in size.
  const shift = Math.max(...m.map((r) => r.reduce((t, v) => t + Math.abs(v), 0)));
  let q = [0.9, 0.3, 0.2, 0.1];
  for (let k = 0; k < 2000; k++) {
    const next = m.map((r, i) => r.reduce((t, v, j) => t + v * q[j], shift * q[i]));
    const len = Math.hypot(...next);
    q = next.map((v) => v / len);
  }
  const turn = new THREE.Quaternion(q[1], q[2], q[3], q[0]);
  let along = 0;
  from.forEach((p, i) => (along += p.clone().sub(cf).applyQuaternion(turn).dot(to[i].clone().sub(ct))));
  const scale = along / spread;
  const move = ct.clone().sub(cf.clone().applyQuaternion(turn).multiplyScalar(scale));
  return new THREE.Matrix4().compose(move, turn, new THREE.Vector3(scale, scale, scale));
}

/** Nearest sample whose surface faces roughly the same way, so the two sides of a thin plate don't get mixed up. */
function partner(s: Sample, list: Sample[]): { i: number; d: number } {
  let best = { i: -1, d: Infinity };
  list.forEach((t, i) => {
    const d = s.p.distanceToSquared(t.p);
    if (d < best.d && s.n.dot(t.n) > 0.3) best = { i, d };
  });
  return { i: best.i, d: Math.sqrt(best.d) };
}

const moved = (list: Sample[], m: THREE.Matrix4): Sample[] =>
  list.map(({ p, n }) => ({ p: p.clone().applyMatrix4(m), n: n.clone().transformDirection(m) }));

function pairs(a: Sample[], b: Sample[]): { a: number; b: number; d: number }[] {
  const out: { a: number; b: number; d: number }[] = [];
  a.forEach((s, i) => {
    const m = partner(s, b);
    if (m.i >= 0) out.push({ a: i, b: m.i, d: m.d });
  });
  b.forEach((s, i) => {
    const m = partner(s, a);
    if (m.i >= 0) out.push({ a: m.i, b: i, d: m.d });
  });
  return out;
}

/** Average distance between two surfaces, measured both ways. */
export function gap(a: Sample[], b: Sample[]): number {
  const list = pairs(a, b);
  return list.reduce((s, m) => s + m.d, 0) / list.length;
}

/** Lines `scan` up with `target` (turn, even scale, move). They must already face roughly the same way. */
export function align(scan: Sample[], target: Sample[], rounds = 40): THREE.Matrix4 {
  const spread = (l: Sample[], c: THREE.Vector3) => Math.sqrt(l.reduce((s, x) => s + x.p.distanceToSquared(c), 0) / l.length);
  const [cs, ct] = [center(scan.map((s) => s.p)), center(target.map((s) => s.p))];
  const k = spread(target, ct) / spread(scan, cs);
  let m = new THREE.Matrix4().makeScale(k, k, k).setPosition(ct.clone().addScaledVector(cs, -k));
  for (let r = 0; r < rounds; r++) {
    const list = pairs(moved(scan, m), target);
    m = bestTransform(list.map((x) => scan[x.a].p), list.map((x) => target[x.b].p));
  }
  return m;
}

/**
 * Bends the scan's overall shape toward the target without touching its fine detail: every point moves
 * by the average pull of a wide neighbourhood (`reach`), so only broad differences are taken up.
 * Returns a function that moves any point the same way.
 */
export function bend(scan: Sample[], target: Sample[], reach: number, rounds = 12): (p: THREE.Vector3) => THREE.Vector3 {
  const steps: { from: THREE.Vector3[]; pull: THREE.Vector3[] }[] = [];
  let now = scan.map((s) => ({ p: s.p.clone(), n: s.n }));
  const apply = (p: THREE.Vector3, step: (typeof steps)[number]) => {
    const sum = new THREE.Vector3();
    let weight = 0;
    step.from.forEach((c, i) => {
      const w = Math.exp(-p.distanceToSquared(c) / (2 * reach * reach));
      sum.addScaledVector(step.pull[i], w);
      weight += w;
    });
    return weight > 0 ? p.clone().addScaledVector(sum, 1 / weight) : p.clone();
  };
  for (let r = 0; r < rounds; r++) {
    const list = pairs(now, target);
    const step = { from: list.map((x) => now[x.a].p), pull: list.map((x) => target[x.b].p.clone().sub(now[x.a].p)) };
    steps.push(step);
    now = now.map((s) => ({ p: apply(s.p, step), n: s.n }));
  }
  return (p) => steps.reduce((q, step) => apply(q, step), p);
}
