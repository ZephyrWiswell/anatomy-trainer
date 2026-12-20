import { describe, expect, it } from 'vitest';
import type { Unit } from '../content/types.ts';
import { newCard } from '../srs/scheduler.ts';
import type { ItemProgress } from '../storage/store.ts';
import { backfillActivity, calendarWeeks, greeting, practicalGroups, reviewsBetween, upcomingReviews, shadeLevel, streak, type DayActivity } from './activity.ts';

const day = (date: string, reviews = 5, correct = 4): [string, DayActivity] => [date, { date, reviews, correct }];
const at = (iso: string) => new Date(`${iso}T12:00:00`);

describe('greeting', () => {
  it('follows the time of day', () => {
    expect(greeting(4)).toBe('Up late?');
    expect(greeting(5)).toBe('Good morning');
    expect(greeting(11)).toBe('Good morning');
    expect(greeting(12)).toBe('Good afternoon');
    expect(greeting(16)).toBe('Good afternoon');
    expect(greeting(17)).toBe('Good evening');
    expect(greeting(21)).toBe('Good evening');
    expect(greeting(22)).toBe('Up late?');
  });
});

describe('shadeLevel', () => {
  it('buckets review counts', () => {
    expect([0, 1, 19, 20, 49, 50, 300].map(shadeLevel)).toEqual([0, 1, 1, 2, 2, 3, 3]);
  });
});

describe('streak', () => {
  it('counts consecutive days ending today', () => {
    const a = new Map([day('2027-01-08'), day('2027-01-09'), day('2027-01-10')]);
    expect(streak(a, at('2027-01-10'))).toBe(3);
  });
  it('keeps counting through yesterday when today has no practice yet', () => {
    const a = new Map([day('2027-01-08'), day('2027-01-09')]);
    expect(streak(a, at('2027-01-10'))).toBe(2);
  });
  it('is 0 after a missed day and ignores empty days', () => {
    expect(streak(new Map([day('2027-01-07')]), at('2027-01-10'))).toBe(0);
    expect(streak(new Map([day('2027-01-10', 0, 0)]), at('2027-01-10'))).toBe(0);
  });
});

describe('calendarWeeks', () => {
  it('ends with the week holding today, in its weekday row', () => {
    const weeks = calendarWeeks(at('2027-01-13'), 15); // a Wednesday
    expect(weeks).toHaveLength(15);
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    const last = weeks[14];
    expect(last[3]).toBe('2027-01-13');
    expect(last[0]).toBe('2027-01-10');
    expect(last.slice(4)).toEqual([null, null, null]);
    expect(weeks[0][0]).toBe('2026-10-04');
  });
  it('can add whole weeks ahead, filling in the rest of this week', () => {
    const weeks = calendarWeeks(at('2027-01-13'), 11, 4);
    expect(weeks).toHaveLength(15);
    expect(weeks[10][3]).toBe('2027-01-13');
    expect(weeks[10][6]).toBe('2027-01-16');
    expect(weeks[14][6]).toBe('2027-02-13');
    expect(weeks.flat()).not.toContain(null);
  });
});

describe('upcomingReviews', () => {
  const studied = (id: string, last: string, due: string): [string, ItemProgress] => [id, {
    itemId: id, againCount: 0, card: { ...newCard(at(last)), last_review: at(last), due: at(due) },
  }];
  const now = at('2027-01-30');
  const progress = new Map([
    studied('overdue', '2027-01-10', '2027-01-12'), studied('justDone', '2027-01-30', '2027-01-30'),
    studied('feb1', '2027-01-20', '2027-02-01'), studied('week', '2027-01-20', '2027-02-06'),
    studied('later', '2027-01-20', '2027-02-07'), studied('otherUnit', '2027-01-20', '2027-02-01'),
  ]);
  const items = ['overdue', 'justDone', 'feb1', 'week', 'later', 'neverSeen'].map((id) => ({ id }));

  it('counts each studied item of the given units on its next review day', () => {
    expect([...upcomingReviews(items, progress, now)].sort()).toEqual([
      ['2027-01-30', 1], ['2027-01-31', 1], ['2027-02-01', 1], ['2027-02-06', 1], ['2027-02-07', 1],
    ]);
  });
  it('totals a range of days ahead', () => {
    const due = upcomingReviews(items, progress, now);
    expect(reviewsBetween(due, now, 1, 1)).toBe(1);
    expect(reviewsBetween(due, now, 1, 7)).toBe(3);
  });
});

describe('practicalGroups', () => {
  const unit = (id: string, title: string, order: number): Unit => ({
    id, title, order, model: 'skeletal', items: [{ id: `${id}-x`, answer: 'X', aliases: [], target: { kind: 'mesh', node: 'X' } }],
  });
  it('groups by practical, skeleton first, practicals in number order', () => {
    const groups = practicalGroups([
      unit('p2', 'Practical 2 · Heart', 10), unit('skull', 'Skull', 1), unit('p1a', 'Practical 1 · Nerves', 7),
      unit('p1b', 'Practical 1 · Vessels', 8), unit('p10', 'Practical 10 · Test', 30),
    ]);
    expect(groups.map((g) => g.name)).toEqual(['Skeleton', 'Practical 1', 'Practical 2', 'Practical 10']);
    expect(groups[1].items.map((i) => i.id)).toEqual(['p1a-x', 'p1b-x']);
  });
});

describe('backfillActivity', () => {
  it('counts one review per item on its last review day', () => {
    const reviewed = (id: string, iso: string, lapses: number): ItemProgress => ({
      itemId: id, againCount: 0, card: { ...newCard(at(iso)), last_review: at(iso), lapses },
    });
    const days = backfillActivity([
      reviewed('a', '2027-01-08', 0), reviewed('b', '2027-01-08', 2), reviewed('c', '2027-01-09', 0),
      { itemId: 'd', againCount: 0, card: newCard(at('2027-01-09')) },
    ]);
    expect(days).toEqual([
      { date: '2027-01-08', reviews: 2, correct: 1 },
      { date: '2027-01-09', reviews: 1, correct: 1 },
    ]);
  });
});
