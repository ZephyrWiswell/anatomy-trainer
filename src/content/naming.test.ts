import { describe, expect, it } from 'vitest';
import { baseOfNode, sideOfNode, sidedAnswer, slug } from './naming.ts';

describe('naming', () => {
  it('reads the side from .l / .r suffixes', () => {
    expect(sideOfNode('Femur.r')).toBe('right');
    expect(sideOfNode('Femur.l')).toBe('left');
    expect(sideOfNode('Vertebra C3')).toBeUndefined();
  });

  it('strips the side suffix for the base name', () => {
    expect(baseOfNode('Fifth metacarpal bone.l')).toBe('Fifth metacarpal bone');
    expect(baseOfNode('Sacrum')).toBe('Sacrum');
  });

  it('builds answers with the side first', () => {
    expect(sidedAnswer('Femur', 'right')).toBe('Right femur');
    expect(sidedAnswer('greater trochanter', 'left')).toBe('Left greater trochanter');
    expect(sidedAnswer('Atlas (C1)', undefined)).toBe('Atlas (C1)');
    expect(sidedAnswer('sacral promontory', undefined)).toBe('Sacral promontory');
  });

  it('makes URL-safe ids', () => {
    expect(slug('Femur.r')).toBe('femur-r');
    expect(slug('Atlas (C1)')).toBe('atlas-c1');
    expect(slug('Greater trochanter')).toBe('greater-trochanter');
  });
});
