import { describe, expect, it } from 'vitest';
import type { Unit } from '../content/types.ts';
import { buildNameIndex, cleanName, displayName, hiddenNodes, mirrorName, pieceKey } from './labels.ts';

describe('cleanName', () => {
  it('turns the side suffix into a word', () => {
    expect(cleanName('Rectus femoris muscle.l')).toBe('Left rectus femoris muscle');
    expect(cleanName('Calcaneal tendon.r')).toBe('Right calcaneal tendon');
  });
  it('keeps abbreviations capitalized', () => {
    expect(cleanName('C3 vertebra.l')).toBe('Left C3 vertebra');
    expect(cleanName('CN VII.r')).toBe('Right CN VII');
  });
  it('drops a .g suffix and leaves unsuffixed names alone', () => {
    expect(cleanName('Sternum.g')).toBe('Sternum');
    expect(cleanName('Sternum')).toBe('Sternum');
  });
});

describe('mirrorName', () => {
  it('swaps sides', () => {
    expect(mirrorName('Femur.l')).toBe('Femur.r');
    expect(mirrorName('Femur.r')).toBe('Femur.l');
  });
  it('has no mirror for unsided pieces', () => {
    expect(mirrorName('Sternum')).toBeNull();
    expect(mirrorName('Sternum.g')).toBeNull();
  });
});

const unit = (id: string, order: number, model: string, items: Unit['items']): Unit => ({ id, title: id, order, model, items });

describe('buildNameIndex', () => {
  const units = [
    unit('b', 2, 'muscular', [
      { id: 'delt-r', answer: 'Right deltoid', side: 'right', aliases: [], target: { kind: 'mesh', node: 'Deltoid.r', parts: ['Deltoid part 2.r'] } },
    ]),
    unit('a', 1, 'skeletal', [
      { id: 'femur-l', answer: 'Left femur', side: 'left', aliases: [], target: { kind: 'mesh', node: 'Femur.l' } },
      { id: 'femur-l-2', answer: 'Thigh bone', aliases: [], target: { kind: 'mesh', node: 'Femur.l' } },
      { id: 'gt', answer: 'Greater trochanter', aliases: [], target: { kind: 'landmark', node: 'Femur.r', point: [0, 0, 0], radius: 1 } },
    ]),
  ];
  const index = buildNameIndex(units);

  it('uses the course answer, side included', () => {
    expect(index.get(pieceKey('skeletal', 'Femur.l'))).toBe('Left femur');
  });
  it('covers every part of a multi-piece structure', () => {
    expect(index.get(pieceKey('muscular', 'Deltoid part 2.r'))).toBe('Right deltoid');
  });
  it('keeps the first item in unit order when two claim a piece', () => {
    expect(index.get(pieceKey('skeletal', 'Femur.l'))).toBe('Left femur');
  });
  it('lets the lower-order unit win even when it is listed later', () => {
    const claim = (answer: string) => [{ id: answer, answer, aliases: [], target: { kind: 'mesh' as const, node: 'Sternum' } }];
    const sorted = buildNameIndex([unit('late', 5, 'skeletal', claim('Late name')), unit('early', 2, 'skeletal', claim('Early name'))]);
    expect(sorted.get(pieceKey('skeletal', 'Sternum'))).toBe('Early name');
  });
  it('ignores landmark targets', () => {
    expect(index.has(pieceKey('skeletal', 'Femur.r'))).toBe(false);
  });
  it('falls back to the cleaned model name', () => {
    expect(displayName(index, 'skeletal', 'Femur.r')).toBe('Right femur');
    expect(displayName(index, 'skeletal', 'Femur.l')).toBe('Left femur');
  });
});

describe('hiddenNodes', () => {
  it('hides the target and its mirror', () => {
    expect(hiddenNodes(['Deltoid.r', 'Deltoid part 2.r'])).toEqual(new Set(['Deltoid.r', 'Deltoid.l', 'Deltoid part 2.r', 'Deltoid part 2.l']));
    expect(hiddenNodes(['Sternum'])).toEqual(new Set(['Sternum']));
  });
});
