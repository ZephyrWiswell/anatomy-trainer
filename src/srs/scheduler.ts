import { createEmptyCard, fsrs, generatorParameters, Rating, State, type Card, type Grade } from 'ts-fsrs';
import type { Verdict } from '../quiz/match.ts';

export type { Card };

export const MASTERED_STABILITY_DAYS = 21;

const scheduler = fsrs(generatorParameters({ enable_fuzz: true }));

export function gradeFor(verdict: Verdict, hintExtended: boolean): Grade {
  if (verdict === 'wrong') return Rating.Again;
  if (verdict === 'close' || hintExtended) return Rating.Hard;
  return Rating.Good;
}

export function newCard(now: Date): Card {
  return createEmptyCard(now);
}

export function review(card: Card, grade: Grade, now: Date): Card {
  return scheduler.next(card, now, grade).card;
}

export function isMastered(card: Card): boolean {
  return card.state === State.Review && card.stability >= MASTERED_STABILITY_DAYS;
}

export function isDue(card: Card, now: Date): boolean {
  return card.due.getTime() <= now.getTime();
}
