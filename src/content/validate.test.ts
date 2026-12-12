import { describe, expect, it } from 'vitest';
import type { Unit } from './types.ts';
import { validateUnits } from './validate.ts';

const nodes = { skeletal: new Set(['Femur.r', 'Femur.l', 'Sacrum']) };

function unit(items: Unit['items'], overrides: Partial<Unit> = {}): Unit {
  return { id: 'legs', title: 'Legs', order: 1, model: 'skeletal', items, ...overrides };
}

const femurR = {
  id: 'femur-r',
  answer: 'Right femur',
  side: 'right' as const,
  aliases: [],
  target: { kind: 'mesh' as const, node: 'Femur.r' },
};

describe('validateUnits: landmark facing', () => {
  const mark = (facing: unknown) => ({
    ...femurR,
    id: 'fossa-r',
    target: { kind: 'landmark' as const, node: 'Femur.r', point: [0, 1, 0] as [number, number, number], radius: 0.02, facing } as never,
  });
  it('accepts a three-number facing and rejects anything else', () => {
    expect(validateUnits([unit([mark([0, 0, 1])])], nodes)).toEqual([]);
    expect(validateUnits([unit([mark([0, 1])])], nodes).some((e) => e.includes('facing'))).toBe(true);
  });
});

describe('validateUnits: multi-piece targets', () => {
  const withParts = (parts: string[]) => ({ ...femurR, target: { kind: 'mesh' as const, node: 'Femur.r', parts } });
  const multi = { skeletal: new Set(['Femur.r', 'Femur.l', 'Tibia.r']) };

  it('accepts parts on the same side', () => {
    expect(validateUnits([unit([withParts(['Tibia.r'])])], multi)).toEqual([]);
  });

  it('rejects missing parts and parts on the other side', () => {
    const errors = validateUnits([unit([withParts(['Fibula.r', 'Femur.l'])])], multi);
    expect(errors.some((e) => e.includes('part "Fibula.r" not found'))).toBe(true);
    expect(errors.some((e) => e.includes('part "Femur.l" is on a different side'))).toBe(true);
  });

  it('accepts an unsided item that shows both sides (e.g. the thalamus)', () => {
    const both = { id: 'femurs', answer: 'Femurs', aliases: [], target: { kind: 'mesh' as const, node: 'Femur.r', parts: ['Femur.l', 'Tibia.r'] } };
    expect(validateUnits([unit([both])], multi)).toEqual([]);
  });

  it('still requires a side when an unsided item shows only one side', () => {
    const one = { id: 'femur', answer: 'Femur', aliases: [], target: { kind: 'mesh' as const, node: 'Femur.r', parts: ['Tibia.r'] } };
    expect(validateUnits([unit([one])], multi).join('\n')).toContain('implies "right"');
  });
});

describe('validateUnits', () => {
  it('accepts valid content', () => {
    const trochanter = {
      ...femurR,
      id: 'greater-trochanter-femur-r',
      answer: 'Right greater trochanter',
      target: { kind: 'landmark' as const, node: 'Femur.r', point: [0, 1, 0] as [number, number, number], radius: 0.02 },
    };
    const sacrum = { id: 'sacrum', answer: 'Sacrum', aliases: [], target: { kind: 'mesh' as const, node: 'Sacrum' } };
    expect(validateUnits([unit([femurR, trochanter, sacrum])], nodes)).toEqual([]);
  });

  it('reports unknown models and missing nodes', () => {
    expect(validateUnits([unit([], { model: 'nope' })], nodes)[0]).toContain('unknown model "nope"');
    const missing = { ...femurR, target: { kind: 'mesh' as const, node: 'Femur.x' } };
    expect(validateUnits([unit([missing])], nodes).join('\n')).toContain('node "Femur.x" not found');
  });

  it('reports duplicate unit and item ids', () => {
    const errors = validateUnits([unit([femurR]), unit([femurR])], nodes).join('\n');
    expect(errors).toContain('duplicate unit id');
    expect(errors).toContain('duplicate item id');
  });

  it('reports side mismatches', () => {
    const wrongSide = { ...femurR, side: 'left' as const, answer: 'Left femur' };
    expect(validateUnits([unit([wrongSide])], nodes).join('\n')).toContain('implies "right"');
    const noSideWord = { ...femurR, answer: 'Femur' };
    expect(validateUnits([unit([noSideWord])], nodes).join('\n')).toContain('answer must start with "right"');
  });

  it('reports bad landmarks', () => {
    const bad = {
      ...femurR,
      target: { kind: 'landmark' as const, node: 'Femur.r', point: [0, 1] as unknown as [number, number, number], radius: 0 },
    };
    const errors = validateUnits([unit([bad])], nodes).join('\n');
    expect(errors).toContain('point must be three numbers');
    expect(errors).toContain('radius must be positive');
  });
});
