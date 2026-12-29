/** Whether a point is inside a shape. */
export type Solid = (x: number, y: number, z: number) => boolean;
type P = [number, number, number];

export interface NetMesh {
  positions: Float32Array<ArrayBuffer>;
  normals: Float32Array<ArrayBuffer>;
  indices: Uint32Array<ArrayBuffer>;
  volume: number;
}

/**
 * A smooth closed surface around a shape ("surface nets"): samples it on a grid of `cell`-sized cubes between two
 * corners, blurs the samples, then puts one vertex in every cube the surface passes through.
 */
export function surfaceNets(solid: Solid, min: P, max: P, cell: number, blur = 1): NetMesh {
  const [nx, ny, nz] = [0, 1, 2].map((a) => Math.ceil((max[a] - min[a]) / cell) + 1);
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  let field = new Float32Array(nx * ny * nz);
  // The outermost layer stays empty so the surface always closes.
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    if (solid(min[0] + i * cell, min[1] + j * cell, min[2] + k * cell)) field[at(i, j, k)] = 1;
  }
  for (let pass = 0; pass < blur; pass++) {
    for (const step of [1, nx, nx * ny]) {
      const next = new Float32Array(field.length);
      for (let n = step; n < field.length - step; n++) next[n] = (field[n - step] + 2 * field[n] + field[n + step]) / 4;
      field = next;
    }
  }
  const LEVEL = 0.5;
  const positions: number[] = [];
  const normals: number[] = [];
  const vertexOf = new Map<number, number>();
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const v = [0, 1, 2, 3, 4, 5, 6, 7].map((c) => field[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))]);
    const inside = v.filter((x) => x > LEVEL).length;
    if (inside === 0 || inside === 8) continue;
    // The vertex goes in the middle of the points where the cube's edges cross the surface.
    const sum = [0, 0, 0];
    let crossings = 0;
    for (let a = 0; a < 8; a++) for (const bit of [1, 2, 4]) {
      const b = a | bit;
      if (a & bit || v[a] > LEVEL === v[b] > LEVEL) continue;
      const t = (LEVEL - v[a]) / (v[b] - v[a]);
      [1, 2, 4].forEach((axis, n) => (sum[n] += (a & axis ? 1 : 0) + (axis === bit ? t : 0)));
      crossings++;
    }
    vertexOf.set(at(i, j, k), positions.length / 3);
    positions.push(...[i, j, k].map((n, axis) => min[axis] + (n + sum[axis] / crossings) * cell));
    // Normals point out of the shape: against the way the samples rise.
    const g = [1, 2, 4].map((axis) => v.reduce((s, x, c) => s + (c & axis ? -x : x), 0));
    const length = Math.hypot(...g) || 1;
    normals.push(...g.map((x) => x / length));
  }
  const indices: number[] = [];
  const steps = [[1, nx, nx * ny], [nx, nx * ny, 1], [nx * ny, 1, nx]]; // an edge's direction, then the two across it
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const n = at(i, j, k);
    for (const [along, u, w] of steps) {
      const [a, b] = [field[n] > LEVEL, field[n + along] > LEVEL];
      if (a === b) continue;
      const quad = [n - u - w, n - w, n, n - u].map((c) => vertexOf.get(c)!);
      const [p, q, r, s] = a ? quad : [...quad].reverse();
      indices.push(p, q, r, p, r, s);
    }
  }
  let volume = 0;
  for (let n = 0; n < indices.length; n += 3) {
    const [a, b, c] = [0, 1, 2].map((o) => positions.slice(indices[n + o] * 3, indices[n + o] * 3 + 3));
    volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
  }
  return { positions: Float32Array.from(positions), normals: Float32Array.from(normals), indices: Uint32Array.from(indices), volume };
}
