import { describe, expect, it } from 'vitest';
import { aliasesFor, draftSkeleton } from './draft.ts';
import { modelNodeNames } from './glb-names.ts';

const names = [
  'Femur.r', 'Femur.l', 'Vertebra C3', 'Upper canine.l', 'Costal cartilage of first rib.r', 'Fifth rib.l',
  'Humerus.r', 'Hamate bone.l', 'Distal phalanx of first finger of hand.r', 'Frontal bone', 'Sinus of frontal bone',
];

describe('draftSkeleton', () => {
  const units = draftSkeleton(names);
  const byId = Object.fromEntries(units.map((u) => [u.id, u]));
  const allNodes = units.flatMap((u) => u.items.map((i) => i.target.node));

  it('creates four ordered skeletal units', () => {
    expect(units.map((u) => u.id)).toEqual(['skull', 'vertebral-column-thorax', 'upper-limb', 'lower-limb']);
    expect(units.map((u) => u.order)).toEqual([1, 2, 3, 4]);
    expect(units.every((u) => u.model === 'skeletal')).toBe(true);
  });

  it('turns sided nodes into sided items, right before left', () => {
    expect(byId['lower-limb'].items.map((i) => i.id)).toEqual(['femur-r', 'femur-l']);
    expect(byId['lower-limb'].items[0]).toEqual({
      id: 'femur-r',
      answer: 'Right femur',
      side: 'right',
      aliases: [],
      target: { kind: 'mesh', node: 'Femur.r' },
    });
  });

  it('places bones in the right units', () => {
    expect(byId.skull.items.map((i) => i.target.node)).toEqual(['Frontal bone']);
    expect(byId['vertebral-column-thorax'].items.map((i) => i.target.node).sort()).toEqual(['Fifth rib.l', 'Vertebra C3']);
    expect(byId['upper-limb'].items.map((i) => i.target.node)).toEqual([
      'Hamate bone.l', 'Humerus.r', 'Distal phalanx of first finger of hand.r',
    ]);
  });

  it('leaves out teeth, cartilage, and sinuses', () => {
    expect(allNodes).not.toContain('Upper canine.l');
    expect(allNodes).not.toContain('Costal cartilage of first rib.r');
    expect(allNodes).not.toContain('Sinus of frontal bone');
  });

  it('matches the expected counts on the real model', () => {
    const real = draftSkeleton([...modelNodeNames('skeletal')]);
    expect(real.map((u) => u.items.length)).toEqual([29, 53, 64, 62]);
  });
});

describe('aliasesFor', () => {
  it('adds vertebra shorthand', () => {
    expect(aliasesFor('Vertebra C3')).toEqual(expect.arrayContaining(['c3', 'c3 vertebra', 'third cervical vertebra']));
  });
  it('drops a trailing "bone"', () => {
    expect(aliasesFor('Hamate bone')).toEqual(expect.arrayContaining(['hamate', 'unciform']));
  });
  it('adds thumb and toe names for phalanges', () => {
    expect(aliasesFor('Distal phalanx of first finger of hand')).toEqual(
      expect.arrayContaining(['distal phalanx of thumb', 'distal phalanx of pollex']),
    );
    expect(aliasesFor('Proximal phalanx of first finger of foot')).toEqual(
      expect.arrayContaining(['proximal phalanx of great toe', 'proximal phalanx of hallux']),
    );
  });
  it('adds common names for ossicles', () => {
    expect(aliasesFor('Malleus')).toContain('hammer');
    expect(aliasesFor('Incus')).toContain('anvil');
    expect(aliasesFor('Stapes')).toContain('stirrup');
  });
  it('adds finger and little-toe common names for phalanges', () => {
    expect(aliasesFor('Middle phalanx of second finger of hand')).toContain('middle phalanx of index finger');
    expect(aliasesFor('Distal phalanx of fifth finger of hand')).toEqual(
      expect.arrayContaining(['distal phalanx of little finger', 'distal phalanx of pinky']),
    );
    expect(aliasesFor('Proximal phalanx of fifth finger of foot')).toContain('proximal phalanx of little toe');
  });
  it('adds numbered rib names', () => {
    expect(aliasesFor('Fifth rib')).toEqual(['rib 5']);
  });
});
