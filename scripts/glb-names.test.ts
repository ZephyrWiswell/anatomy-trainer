import { describe, expect, it } from 'vitest';
import { modelNodeNames, readNodeNames } from './glb-names.ts';

describe('readNodeNames', () => {
  it('reads every node name from the skeleton model', () => {
    const names = modelNodeNames('skeletal');
    expect(names.size).toBe(277);
    expect(names.has('Femur.r')).toBe(true);
    expect(names.has('Vertebra C3')).toBe(true);
  });

  it('rejects files that are not GLB', () => {
    expect(() => readNodeNames(new TextEncoder().encode('not a glb file at all'))).toThrow('not a GLB file');
  });
});
