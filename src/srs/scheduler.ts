import { createEmptyCard, fsrs, generatorParameters, Rating, State, type Card, type Grade } from 'ts-fsrs';
import type { Verdict } from '../quiz/match.ts';
import { addDays, dayKey } from '../ui/dom.ts';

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

/**
 * The local day (`YYYY-MM-DD`) an item next comes up. Goes by calendar day, not by the minute: FSRS's short
 * learning steps (1–10 minutes) would otherwise bring items back the same day. The session already repeats
 * misses, so anything studied today waits until tomorrow. Overdue items count as today.
 */
export function nextReviewDay(card: Card, now: Date): string {
  const today = dayKey(now);
  const studiedToday = card.last_review !== undefined && dayKey(card.last_review) === today;
  const earliest = studiedToday ? dayKey(addDays(now, 1)) : today;
  const due = dayKey(card.due);
  return due > earliest ? due : earliest;
}

export function isDue(card: Card, now: Date): boolean {
  return nextReviewDay(card, now) === dayKey(now);
}
