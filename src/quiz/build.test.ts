import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { modelNodeNames } from '../../scripts/glb-names.ts';
import type { Unit } from '../content/types.ts';
import { buildPuzzles } from './build.ts';

const units = ['skull', 'vertebral-column-thorax', 'upper-limb', 'lower-limb'].map(
  (id) => JSON.parse(readFileSync(new URL(`../../content/units/${id}.json`, import.meta.url), 'utf8')) as Unit,
);
const model = [...modelNodeNames('skeletal')];
const puzzles = buildPuzzles(units, model);
const puzzle = (id: string) => puzzles.find((p) => p.id === id)!;

describe('buildPuzzles', () => {
  it('has the right number of bones in each puzzle', () => {
    expect(Object.fromEntries(puzzles.map((p) => [p.id, p.pieces.length]))).toEqual({
      whole: 33, skull: 23, spine: 26, ribs: 27, arms: 12, hand: 27, legs: 12, foot: 26,
    });
  });
  it('uses only pieces the model has, each in one place', () => {
    for (const p of puzzles) {
      const nodes = [...p.pieces.flatMap((x) => x.nodes), ...p.given];
      expect(nodes.filter((n) => !model.includes(n)), p.id).toEqual([]);
      expect(new Set(nodes).size, p.id).toBe(nodes.length);
      expect(new Set(p.pieces.map((x) => x.name)).size, p.id).toBe(p.pieces.length);
    }
  });
  it('keeps teeth with their jaw and cartilage with its rib', () => {
    const nodesOf = (id: string, name: string) => puzzle(id).pieces.find((p) => p.name === name)!.nodes;
    expect(nodesOf('skull', 'Mandible')).toHaveLength(15);
    expect(nodesOf('skull', 'Right maxilla')).toHaveLength(8);
    expect(nodesOf('ribs', 'Left fifth rib')).toEqual(['Fifth rib.l', 'Costal cartilage of fifth rib.l']);
    expect(nodesOf('ribs', 'Left twelfth rib')).toEqual(['Twelfth rib.l']);
  });
  it('shortens names in the hand and foot', () => {
    const names = (id: string) => puzzle(id).pieces.map((p) => p.name);
    expect(names('hand')).toContain('Middle phalanx of second finger');
    expect(names('foot')).toContain('Middle phalanx of second toe');
    expect(names('foot')).toContain('Talus');
  });
  it('knows which bones need their name shown', () => {
    const lookalikes = (id: string) => puzzle(id).pieces.filter((p) => p.lookalike).length;
    expect(lookalikes('ribs')).toBe(24);
    expect(lookalikes('hand')).toBe(19); // all but the 8 carpals
    expect(lookalikes('whole')).toBe(0);
  });
});
