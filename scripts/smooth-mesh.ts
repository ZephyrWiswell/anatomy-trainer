/** Mesh cleanup and smoothing used by smooth-models.ts. Positions are flat xyz arrays; triangles index into them. */
export interface TriMesh {
  positions: Float64Array;
  indices: Uint32Array;
}

/** Merges points closer than `eps`, then drops triangles that collapsed or appear twice. */
export function weld(mesh: TriMesh, eps: number): TriMesh {
  const { positions: p, indices } = mesh;
  const cells = new Map<string, number[]>();
  const kept: number[] = [];
  const remap = new Uint32Array(p.length / 3);
  const cell = (v: number) => Math.floor(v / eps);
  for (let i = 0; i < remap.length; i++) {
    const [x, y, z] = [p[3 * i], p[3 * i + 1], p[3 * i + 2]];
    const [cx, cy, cz] = [cell(x), cell(y), cell(z)];
    let found = -1;
    search: for (let a = cx - 1; a <= cx + 1; a++)
      for (let b = cy - 1; b <= cy + 1; b++)
        for (let c = cz - 1; c <= cz + 1; c++)
          for (const j of cells.get(`${a},${b},${c}`) ?? [])
            if (Math.hypot(kept[3 * j] - x, kept[3 * j + 1] - y, kept[3 * j + 2] - z) <= eps) {
              found = j;
              break search;
            }
    if (found < 0) {
      found = kept.length / 3;
      kept.push(x, y, z);
      const key = `${cx},${cy},${cz}`;
      const list = cells.get(key);
      if (list) list.push(found);
      else cells.set(key, [found]);
    }
    remap[i] = found;
  }
  const seen = new Set<string>();
  const tris: number[] = [];
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [remap[indices[t]], remap[indices[t + 1]], remap[indices[t + 2]]];
    if (a === b || b === c || a === c) continue;
    const key = [a, b, c].sort((m, n) => m - n).join();
    if (seen.has(key)) continue;
    seen.add(key);
    tris.push(a, b, c);
  }
  return { positions: Float64Array.from(kept), indices: Uint32Array.from(tris) };
}

interface Edge {
  a: number;
  b: number;
  /** The corner across from this edge in each triangle that uses it. */
  opposite: number[];
}

function edgesOf(mesh: TriMesh): { edges: Edge[]; ofTriangle: Uint32Array } {
  const { positions, indices } = mesh;
  const count = positions.length / 3;
  const ids = new Map<number, number>();
  const edges: Edge[] = [];
  const ofTriangle = new Uint32Array(indices.length);
  for (let t = 0; t < indices.length; t += 3)
    for (let j = 0; j < 3; j++) {
      const u = indices[t + j];
      const v = indices[t + ((j + 1) % 3)];
      const key = Math.min(u, v) * count + Math.max(u, v);
      let id = ids.get(key);
      if (id === undefined) {
        id = edges.length;
        ids.set(key, id);
        edges.push({ a: Math.min(u, v), b: Math.max(u, v), opposite: [] });
      }
      edges[id].opposite.push(indices[t + ((j + 2) % 3)]);
      ofTriangle[t + j] = id;
    }
  return { edges, ofTriangle };
}

/** Edges that don't join exactly two triangles: holes, borders and places where sheets meet. */
export function irregularEdges(mesh: TriMesh): number {
  return edgesOf(mesh).edges.filter((e) => e.opposite.length !== 2).length;
}

export function signedVolume({ positions: p, indices }: TriMesh): number {
  let v = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [3 * indices[t], 3 * indices[t + 1], 3 * indices[t + 2]];
    v +=
      p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) -
      p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) +
      p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
  }
  return v / 6;
}

/** Turns a sealed mesh right side out. Open meshes have no inside, so they're left alone. */
export function faceOutward(mesh: TriMesh): TriMesh {
  if (irregularEdges(mesh) > 0 || signedVolume(mesh) >= 0) return mesh;
  const indices = mesh.indices.slice();
  for (let t = 0; t < indices.length; t += 3) [indices[t + 1], indices[t + 2]] = [indices[t + 2], indices[t + 1]];
  return { positions: mesh.positions, indices };
}

// How much of the shrinkage to undo. All of it would leave false ridges running between the old corners.
const REGROW = 0.5;

/**
 * One round of Loop subdivision: every triangle becomes four and the surface is rounded. Points on
 * irregular edges stay exactly where they are, so nothing tears there. Plain Loop shrinks a mesh
 * slightly; the corners are first pushed out to make up for part of it, so size and landmarks hold.
 */
export function subdivide(mesh: TriMesh): TriMesh {
  const { positions, indices } = mesh;
  const count = positions.length / 3;
  const { edges, ofTriangle } = edgesOf(mesh);
  const valence = new Uint32Array(count);
  const pinned = new Uint8Array(count);
  for (const { a, b, opposite } of edges) {
    valence[a]++;
    valence[b]++;
    if (opposite.length !== 2) pinned[a] = pinned[b] = 1;
  }

  const smoothCorners = (p: Float64Array): Float64Array => {
    const sum = new Float64Array(p.length);
    for (const { a, b } of edges)
      for (let k = 0; k < 3; k++) {
        sum[3 * a + k] += p[3 * b + k];
        sum[3 * b + k] += p[3 * a + k];
      }
    const out = p.slice();
    for (let i = 0; i < count; i++) {
      const n = valence[i];
      if (pinned[i] || n < 3) continue;
      const beta = (5 / 8 - (3 / 8 + Math.cos((2 * Math.PI) / n) / 4) ** 2) / n;
      for (let k = 0; k < 3; k++) out[3 * i + k] = (1 - n * beta) * p[3 * i + k] + beta * sum[3 * i + k];
    }
    return out;
  };

  const smoothed = smoothCorners(positions);
  const control = positions.map((v, i) => v + REGROW * (v - smoothed[i]));

  const out = new Float64Array(positions.length + edges.length * 3);
  out.set(smoothCorners(control));
  edges.forEach(({ a, b, opposite }, e) => {
    for (let k = 0; k < 3; k++)
      out[3 * (count + e) + k] =
        opposite.length === 2
          ? (3 * (control[3 * a + k] + control[3 * b + k]) + control[3 * opposite[0] + k] + control[3 * opposite[1] + k]) / 8
          : (positions[3 * a + k] + positions[3 * b + k]) / 2;
  });

  const tris = new Uint32Array(indices.length * 4);
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t], indices[t + 1], indices[t + 2]];
    const [ab, bc, ca] = [count + ofTriangle[t], count + ofTriangle[t + 1], count + ofTriangle[t + 2]];
    tris.set([a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca], t * 4);
  }
  return { positions: out, indices: tris };
}

/** Typical triangle width across the visible surface: each triangle counts by its area, so big flat patches aren't hidden by tiny details. */
export function patchSize({ positions: p, indices }: TriMesh): number {
  let area = 0;
  let total = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [3 * indices[t], 3 * indices[t + 1], 3 * indices[t + 2]];
    const [ux, uy, uz] = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]];
    const [vx, vy, vz] = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
    const own = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
    area += own;
    total += own * Math.sqrt(own);
  }
  return area === 0 ? 0 : total / area;
}

/** Smooth per-point normals, weighted by triangle area. */
export function normalsOf({ positions: p, indices }: TriMesh): Float32Array {
  const n = new Float64Array(p.length);
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [3 * indices[t], 3 * indices[t + 1], 3 * indices[t + 2]];
    const [ux, uy, uz] = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]];
    const [vx, vy, vz] = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
    const cross = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    for (const i of [a, b, c]) for (let k = 0; k < 3; k++) n[i + k] += cross[k];
  }
  const out = new Float32Array(p.length);
  for (let i = 0; i < p.length; i += 3) {
    const len = Math.hypot(n[i], n[i + 1], n[i + 2]);
    if (len === 0) out[i + 1] = 1;
    else for (let k = 0; k < 3; k++) out[i + k] = n[i + k] / len;
  }
  return out;
}
