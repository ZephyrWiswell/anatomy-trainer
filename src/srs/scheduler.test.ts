import { describe, expect, it } from 'vitest';
import { Rating, State } from 'ts-fsrs';
import { gradeFor, isDue, isMastered, newCard, nextReviewDay, review } from './scheduler.ts';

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

describe('isDue', () => {
  // Local times: "the next day" means the next calendar day where the user is.
  const afternoon = new Date(2027, 0, 10, 15, 0);
  const laterToday = new Date(2027, 0, 10, 23, 59);
  const nextMorning = new Date(2027, 0, 11, 7, 0);

  for (const grade of [Rating.Again, Rating.Hard, Rating.Good] as const) {
    it(`holds a new item graded ${Rating[grade]} until the next day`, () => {
      const card = review(newCard(afternoon), grade, afternoon);
      expect(isDue(card, laterToday)).toBe(false);
      expect(isDue(card, nextMorning)).toBe(true);
    });
  }

  it('holds a missed review until the next day', () => {
    const card = { ...review(newCard(afternoon), Rating.Good, new Date(2027, 0, 1)), state: State.Review, stability: 5, learning_steps: 0 };
    const missed = review(card, Rating.Again, afternoon);
    expect(isDue(missed, laterToday)).toBe(false);
    expect(isDue(missed, nextMorning)).toBe(true);
  });

  it('is due all day, not only from the hour it was last studied', () => {
    const card = { ...newCard(afternoon), last_review: afternoon, due: new Date(2027, 0, 11, 15, 0) };
    expect(isDue(card, nextMorning)).toBe(true);
  });

  it('waits for the due day when it is further off', () => {
    const card = { ...newCard(afternoon), last_review: afternoon, due: new Date(2027, 0, 13, 15, 0) };
    expect(isDue(card, nextMorning)).toBe(false);
    expect(isDue(card, new Date(2027, 0, 13, 0, 1))).toBe(true);
  });
});

describe('nextReviewDay', () => {
  const today = new Date(2027, 0, 31, 15, 0);
  const card = (last: Date | undefined, due: Date) => ({ ...newCard(today), last_review: last, due });

  it('is the due day when that is ahead', () => {
    expect(nextReviewDay(card(new Date(2027, 0, 20), new Date(2027, 1, 4, 9, 0)), today)).toBe('2027-02-04');
  });
  it('rolls overdue items to today', () => {
    expect(nextReviewDay(card(new Date(2027, 0, 20), new Date(2027, 0, 25)), today)).toBe('2027-01-31');
  });
  it('moves items studied today to tomorrow at the earliest', () => {
    expect(nextReviewDay(card(today, new Date(2027, 0, 31, 15, 10)), today)).toBe('2027-02-01');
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
