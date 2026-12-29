import { describe, expect, it } from 'vitest';
import { faceOutward, irregularEdges, normalsOf, patchSize, signedVolume, subdivide, weld, type TriMesh } from './smooth-mesh.ts';

const octahedron = (): TriMesh => ({
  positions: Float64Array.from([1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1]),
  indices: Uint32Array.from([0, 2, 4, 2, 1, 4, 1, 3, 4, 3, 0, 4, 2, 0, 5, 1, 2, 5, 3, 1, 5, 0, 3, 5]),
});

/** The same shape with every triangle holding its own copies of the corners, slightly off. */
function unwelded(): TriMesh {
  const { positions, indices } = octahedron();
  const out = [...indices].flatMap((v, i) => [0, 1, 2].map((k) => positions[3 * v + k] + (i % 3) * 1e-6));
  return { positions: Float64Array.from(out), indices: Uint32Array.from(indices.keys()) };
}

describe('weld', () => {
  it('joins separate patches into a sealed surface', () => {
    expect(irregularEdges(unwelded())).toBe(24);
    const mesh = weld(unwelded(), 1e-4);
    expect(mesh.positions.length / 3).toBe(6);
    expect(irregularEdges(mesh)).toBe(0);
  });

  it('drops collapsed and repeated triangles', () => {
    const { positions, indices } = octahedron();
    const mesh = weld({ positions, indices: Uint32Array.from([...indices, 0, 0, 2, 0, 2, 4]) }, 1e-4);
    expect(mesh.indices.length).toBe(24);
  });
});

describe('faceOutward', () => {
  it('flips an inside-out mesh and leaves a good one alone', () => {
    const good = octahedron();
    expect(signedVolume(good)).toBeGreaterThan(0);
    expect(faceOutward(good)).toBe(good);
    const bad = { ...good, indices: good.indices.slice().reverse() };
    expect(signedVolume(faceOutward(bad))).toBeCloseTo(signedVolume(good));
  });
});

describe('subdivide', () => {
  it('splits each triangle in four and stays sealed and outward', () => {
    const mesh = subdivide(octahedron());
    expect(mesh.indices.length / 3).toBe(32);
    expect(irregularEdges(mesh)).toBe(0);
    expect(signedVolume(mesh)).toBeGreaterThan(0);
  });

  it('barely changes the size of a mesh as detailed as a small bone', () => {
    const bone = subdivide(subdivide(octahedron())); // 128 triangles; the coarsest bone has 134
    const smooth = subdivide(bone);
    expect(Math.abs(signedVolume(smooth) / signedVolume(bone) - 1)).toBeLessThan(0.05);
    const moved = bone.positions.map((v, k) => Math.abs(smooth.positions[k] - v));
    expect(Math.max(...moved)).toBeLessThan(0.03);
  });

  it('never moves the border of an open sheet', () => {
    const sheet: TriMesh = { positions: Float64Array.from([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), indices: Uint32Array.from([0, 1, 2, 0, 2, 3]) };
    const mesh = subdivide(sheet);
    expect([...mesh.positions.slice(0, 12)]).toEqual([...sheet.positions]);
    expect(irregularEdges(mesh)).toBe(8);
  });
});

describe('patchSize', () => {
  it('halves with each subdivision and ignores tiny details', () => {
    const flat = { positions: Float64Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0]), indices: Uint32Array.from([0, 1, 2]) };
    expect(patchSize(subdivide(flat))).toBeCloseTo(patchSize(flat) / 2);
    const detail = { positions: Float64Array.from([...flat.positions, 5, 0, 0, 5.001, 0, 0, 5, 0.001, 0]), indices: Uint32Array.from([0, 1, 2, 3, 4, 5]) };
    expect(patchSize(detail)).toBeCloseTo(patchSize(flat));
  });
});

describe('normalsOf', () => {
  it('points outward with length 1', () => {
    const n = normalsOf(octahedron());
    expect(n[0]).toBeCloseTo(1);
    expect(n[4]).toBeCloseTo(0);
    expect(n[5]).toBeCloseTo(0);
  });
});
