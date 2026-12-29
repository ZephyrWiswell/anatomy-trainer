import { describe, expect, it } from 'vitest';
import { checkAnswer, editDistance, normalize, rivalNames } from './match.ts';

const femur = { answer: 'Right femur', side: 'right' as const, aliases: ['thigh bone'] };
const c3 = { answer: 'Vertebra C3', aliases: ['c3', 'third cervical vertebra'] };
const rib = { answer: 'Right fifth rib', side: 'right' as const, aliases: ['rib 5'] };
const metacarpal = { answer: 'Left fifth metacarpal bone', side: 'left' as const, aliases: ['fifth metacarpal'] };

describe('normalize', () => {
  it('lowercases, strips punctuation, and collapses spaces', () => {
    expect(normalize('  Atlas  (C1)! ')).toBe('atlas c1');
  });
  it('turns ordinal words into numerals', () => {
    expect(normalize('Fifth rib')).toBe('5th rib');
    expect(normalize('5th rib')).toBe('5th rib');
  });
});

describe('editDistance', () => {
  it('counts a transposition as one edit', () => {
    expect(editDistance('femur', 'fmeur')).toBe(1);
  });
  it('counts substitutions', () => {
    expect(editDistance('humerus', 'humorus')).toBe(1);
  });
});

describe('checkAnswer', () => {
  it('never treats a different number as close', () => {
    expect(checkAnswer('right 6th rib', rib, 'lenient')).toBe('wrong');
    expect(checkAnswer('c4', c3, 'lenient')).toBe('wrong');
    expect(checkAnswer('vertebra c4', c3, 'lenient')).toBe('wrong');
    expect(checkAnswer('left 6th metacarpal', metacarpal, 'lenient')).toBe('wrong');
  });
  it('still allows typos in words next to a correct number', () => {
    expect(checkAnswer('right 5th rbi', rib, 'lenient')).toBe('close');
    expect(checkAnswer('right fifth ribb', rib, 'lenient')).toBe('close');
  });
  it('gives very short names no typo allowance', () => {
    expect(checkAnswer('c', c3, 'lenient')).toBe('wrong');
  });
  it('accepts the exact answer in any case', () => {
    expect(checkAnswer('right FEMUR', femur, 'strict')).toBe('correct');
  });
  it('accepts the side in any position and as a single letter', () => {
    expect(checkAnswer('femur right', femur, 'strict')).toBe('correct');
    expect(checkAnswer('r femur', femur, 'strict')).toBe('correct');
  });
  it('accepts aliases with the side', () => {
    expect(checkAnswer('right thigh bone', femur, 'strict')).toBe('correct');
  });
  it('rejects a missing side even in lenient mode', () => {
    expect(checkAnswer('femur', femur, 'lenient')).toBe('wrong');
  });
  it('rejects the wrong side even in lenient mode', () => {
    expect(checkAnswer('left femur', femur, 'lenient')).toBe('wrong');
  });
  it('rejects both sides at once', () => {
    expect(checkAnswer('left right femur', femur, 'lenient')).toBe('wrong');
  });
  it('marks small misspellings close in lenient mode', () => {
    expect(checkAnswer('right femer', femur, 'lenient')).toBe('close');
  });
  it('marks small misspellings wrong in strict mode', () => {
    expect(checkAnswer('right femer', femur, 'strict')).toBe('wrong');
  });
  it('rejects a different bone in lenient mode', () => {
    expect(checkAnswer('right tibia', femur, 'lenient')).toBe('wrong');
  });
  it('treats ordinal words and numerals as equal', () => {
    expect(checkAnswer('left 5th metacarpal bone', metacarpal, 'strict')).toBe('correct');
    expect(checkAnswer('left fifth metacarpal', metacarpal, 'strict')).toBe('correct');
  });
  it('handles unsided items and their aliases', () => {
    expect(checkAnswer('vertebra c3', c3, 'strict')).toBe('correct');
    expect(checkAnswer('C3', c3, 'strict')).toBe('correct');
    expect(checkAnswer('3rd cervical vertebra', c3, 'strict')).toBe('correct');
  });
  it('rejects empty input and a bare side word', () => {
    expect(checkAnswer('   ', c3, 'lenient')).toBe('wrong');
    expect(checkAnswer('right', femur, 'lenient')).toBe('wrong');
  });
});

describe('rival names', () => {
  const mesh = (id: string, answer: string, aliases: string[] = [], node = id, side?: 'left' | 'right') =>
    ({ id, answer, aliases, side, target: { kind: 'mesh' as const, node } });
  const all = [mesh('svc', 'Superior vena cava'), mesh('ivc', 'Inferior vena cava'), mesh('ivc2', 'Inferior caval vein', [], 'ivc'),
    mesh('acl', 'Right anterior cruciate ligament', ['ACL'], 'acl.r', 'right'), mesh('pcl', 'Right posterior cruciate ligament', ['PCL'], 'pcl.r', 'right')];
  const verdict = (input: string, id: string) => {
    const item = all.find((i) => i.id === id)!;
    return checkAnswer(input, item, 'lenient', rivalNames(item, all));
  };
  it("doesn't take another structure for a misspelling", () => {
    expect(verdict('superior vena cava', 'ivc')).toBe('wrong');
    expect(verdict('superior vena cav', 'ivc')).toBe('wrong');
    expect(verdict('right posterior cruciate ligament', 'acl')).toBe('wrong');
  });
  it('still forgives real misspellings', () => {
    expect(verdict('inferior vena cavva', 'ivc')).toBe('close');
    expect(verdict('right anterior crusiate ligament', 'acl')).toBe('close');
  });
  it('tells apart two parts that share a short name', () => {
    const bellies = [mesh('ant', 'Anterior belly of digastric', ['digastric']), mesh('post', 'Posterior belly of digastric', ['digastric'])];
    const rivals = rivalNames(bellies[0], bellies);
    expect(checkAnswer('posterior belly of digastric', bellies[0], 'lenient', rivals)).toBe('wrong');
    expect(checkAnswer('digastric', bellies[0], 'lenient', rivals)).toBe('correct');
  });
  it('leaves out other entries for the same structure', () => {
    expect([...rivalNames(all[1], all)]).not.toContain('inferior caval vein');
  });
});
