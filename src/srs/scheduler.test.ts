import { describe, expect, it } from 'vitest';
import { Rating, State } from 'ts-fsrs';
import { gradeFor, isDue, isMastered, newCard, review } from './scheduler.ts';

const now = new Date('2027-01-10T12:00:00Z');

describe('gradeFor', () => {
  it('maps verdicts to FSRS grades', () => {
    expect(gradeFor('wrong', false)).toBe(Rating.Again);
    expect(gradeFor('wrong', true)).toBe(Rating.Again);
    expect(gradeFor('close', false)).toBe(Rating.Hard);
    expect(gradeFor('correct', true)).toBe(Rating.Hard);
    expect(gradeFor('correct', false)).toBe(Rating.Good);
  });
});

describe('review', () => {
  it('makes a new card due immediately', () => {
    expect(isDue(newCard(now), now)).toBe(true);
  });

  it('schedules Good later than Again', () => {
    const card = newCard(now);
    const good = review(card, Rating.Good, now);
    const again = review(card, Rating.Again, now);
    expect(good.due.getTime()).toBeGreaterThan(again.due.getTime());
    expect(good.reps).toBe(1);
  });

  it('counts a lapse when a review card is failed', () => {
    let card = newCard(now);
    let t = now;
    for (let i = 0; i < 4; i++) {
      card = review(card, Rating.Good, t);
      t = card.due;
    }
    expect(card.state).toBe(State.Review);
    expect(review(card, Rating.Again, t).lapses).toBe(1);
  });
});

describe('isMastered', () => {
  it('requires the Review state and at least 21 days of stability', () => {
    const base = newCard(now);
    expect(isMastered({ ...base, state: State.Review, stability: 30 })).toBe(true);
    expect(isMastered({ ...base, state: State.Review, stability: 5 })).toBe(false);
    expect(isMastered({ ...base, state: State.Learning, stability: 30 })).toBe(false);
  });
});
