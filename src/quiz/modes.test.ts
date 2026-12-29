import { describe, expect, it } from 'vitest';
import type { Item, Target } from '../content/types.ts';
import { exportBackup, importBackup } from '../storage/backup.ts';
import { DEFAULT_SETTINGS, memoryStore } from '../storage/store.ts';
import { newCard } from '../srs/scheduler.ts';
import type { ItemProgress } from '../storage/store.ts';
import { findRound, judgeFind } from './find.ts';
import { daysBetween, examPlan, isDayKey } from './plan.ts';
import { clock, pickStations, score } from './practical.ts';
import { search, type SearchEntry } from './search.ts';
import { practiceQueue } from './session.ts';

const item = (id: string, answer = id): Item => ({ id, answer, aliases: [], target: { kind: 'mesh', node: id } });
const at = (node: string | null, x = 0) => ({ node, point: [x, 0, 0] as [number, number, number] });

describe('judgeFind', () => {
  const femur: Target = { kind: 'mesh', node: 'Femur.r', parts: ['Femur part.r'] };
  const spot: Target = { kind: 'landmark', node: 'Femur.r', point: [0, 0, 0], radius: 1 };
  it('accepts any piece of the structure', () => {
    expect(judgeFind(femur, at('Femur.r'))).toBe('correct');
    expect(judgeFind(femur, at('Femur part.r'))).toBe('correct');
  });
  it('tells the wrong side from the wrong structure', () => {
    expect(judgeFind(femur, at('Femur.l'))).toBe('side');
    expect(judgeFind(femur, at('Tibia.r'))).toBe('wrong');
    expect(judgeFind(femur, at(null))).toBe('wrong');
  });
  it('needs a marking to be clicked near its spot', () => {
    expect(judgeFind(spot, at('Femur.r', 1.2))).toBe('correct');
    expect(judgeFind(spot, at('Femur.r', 2))).toBe('spot');
    expect(judgeFind(spot, at('Femur.r', 2), 1.6)).toBe('correct'); // drawn bigger than stored
    expect(judgeFind(spot, at('Femur.l'))).toBe('side');
  });
});

describe('findRound', () => {
  it('picks different items without changing the list', () => {
    const items = ['a', 'b', 'c', 'd'].map((i) => item(i));
    const round = findRound(items, 3);
    expect(new Set(round.map((i) => i.id)).size).toBe(3);
    expect(items.map((i) => i.id)).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('pickStations', () => {
  const pairs = ['Femur', 'Tibia'].flatMap((n) => [item(`${n}-r`, `Right ${n}`), item(`${n}-l`, `Left ${n}`)]);
  it('avoids both sides of one structure while others remain', () => {
    const names = pickStations(pairs, 2).map((i) => i.answer.split(' ')[1]);
    expect(new Set(names).size).toBe(2);
  });
  it('fills up with the other side when needed', () => {
    expect(pickStations(pairs, 10)).toHaveLength(4);
  });
});

describe('score and clock', () => {
  it('counts close spellings and handles an empty exam', () => {
    const r = (verdict: 'correct' | 'close' | 'wrong') => ({ itemId: 'a', answer: 'a', typed: '', verdict });
    expect(score([r('correct'), r('close'), r('wrong')])).toEqual({ right: 2, total: 3, percent: 67 });
    expect(score([]).percent).toBe(0);
  });
  it('formats time', () => {
    expect([clock(65), clock(9.2), clock(-1)]).toEqual(['1:05', '0:10', '0:00']);
  });
});

describe('examPlan', () => {
  const items = Array.from({ length: 20 }, (_, i) => item(`i${i}`));
  it('spreads new items over the days before the review week', () => {
    expect(examPlan(items, new Map(), '2027-02-17', '2027-01-31')).toEqual({ days: 17, fresh: 20, perDay: 2 });
  });
  it('asks for everything now when time is short, and nothing after the exam', () => {
    expect(examPlan(items, new Map(), '2027-02-03', '2027-01-31').perDay).toBe(20);
    expect(examPlan(items, new Map(), '2027-01-30', '2027-01-31')).toMatchObject({ days: -1, perDay: 0 });
  });
  it('counts calendar days across a clock change and rejects impossible dates', () => {
    expect(daysBetween('2027-03-13', '2027-03-15')).toBe(2);
    expect(isDayKey('2027-02-30')).toBe(false);
    expect(isDayKey('2027-02-28')).toBe(true);
    expect(isDayKey(5)).toBe(false);
  });
});

describe('search', () => {
  const entries: SearchEntry<number>[] = [
    { label: 'Right deep femoral artery', aliases: ['profunda femoris'], value: 1 },
    { label: 'Right femur', aliases: [], value: 2 },
    { label: 'Right femoral nerve', aliases: [], value: 3 },
  ];
  const ids = (q: string) => search(entries, q).map((e) => e.value);
  it('matches the start of any word, best first', () => {
    expect(ids('fem')).toEqual([2, 3, 1]);
    expect(ids('Femur')).toEqual([2]);
    expect(ids('right fem ner')).toEqual([3]);
  });
  it('finds other names and ignores empty searches', () => {
    expect(ids('profunda')).toEqual([1]);
    expect(ids('  ')).toEqual([]);
    expect(ids('emur')).toEqual([]);
  });
});

describe('practiceQueue', () => {
  const items = ['a', 'b', 'c'].map((i) => item(i));
  const seen = (id: string, stability: number): [string, ItemProgress] => [id, { itemId: id, againCount: 0, card: { ...newCard(new Date()), stability } }];
  it('starts with new structures', () => {
    expect(practiceQueue(items, new Map([seen('a', 1)]), 5).map((i) => i.id)).toEqual(['b', 'c']);
  });
  it('falls back to the shakiest ones', () => {
    expect(practiceQueue(items, new Map([seen('a', 9), seen('b', 1), seen('c', 5)]), 2).map((i) => i.id)).toEqual(['b', 'c']);
  });
});

describe('exam dates in a backup', () => {
  it('come back, without unreadable ones', async () => {
    const source = memoryStore();
    await source.putSettings({ ...DEFAULT_SETTINGS, examDates: { 'Practical 1': '2027-02-16', 'Practical 2': 'soon' } });
    const target = memoryStore();
    await importBackup(target, await exportBackup(source, new Date()));
    expect((await target.getSettings()).examDates).toEqual({ 'Practical 1': '2027-02-16' });
  });
});
