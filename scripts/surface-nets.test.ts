import { expect, it } from 'vitest';
import { surfaceNets } from './surface-nets.ts';

it('wraps a ball in a closed surface that faces outward', () => {
  const mesh = surfaceNets((x, y, z) => Math.hypot(x, y, z) < 1, [-1.5, -1.5, -1.5], [1.5, 1.5, 1.5], 0.1);
  expect(mesh.volume).toBeGreaterThan(3.8); // 4.19 for a perfect ball
  expect(mesh.volume).toBeLessThan(4.4);
  const edges = new Map<string, number>();
  for (let i = 0; i < mesh.indices.length; i += 3) {
    for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
      const [p, q] = [mesh.indices[i + a], mesh.indices[i + b]];
      edges.set(`${p}>${q}`, (edges.get(`${p}>${q}`) ?? 0) + 1);
    }
  }
  for (const [edge, n] of edges) expect(edges.get(edge.split('>').reverse().join('>'))).toBe(n); // every edge has a neighbor
  for (let i = 0; i < mesh.positions.length; i += 3) {
    const dot = [0, 1, 2].reduce((s, a) => s + mesh.positions[i + a] * mesh.normals[i + a], 0);
    expect(dot).toBeGreaterThan(0.8);
  }
});

it('finds nothing where there is nothing', () => {
  expect(surfaceNets(() => false, [0, 0, 0], [1, 1, 1], 0.25).indices).toHaveLength(0);
});
