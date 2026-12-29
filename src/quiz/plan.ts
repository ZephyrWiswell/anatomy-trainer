import type { ItemProgress } from '../storage/store.ts';
import { dayKey } from '../ui/dom.ts';

/** New items should all be started this many days before the exam, leaving the rest for review. */
export const REVIEW_DAYS = 7;

export interface ExamPlan {
  /** Days until the exam (0 today, negative once it's past). */
  days: number;
  /** Items not started yet. */
  fresh: number;
  /** New items to start each day to finish in time. */
  perDay: number;
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isDayKey(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const m = DAY.exec(value);
  return m !== null && dayKey(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) === value;
}

/** Whole calendar days between two day keys (unaffected by daylight saving). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export function examPlan(items: { id: string }[], progress: Map<string, ItemProgress>, exam: string, today: string): ExamPlan {
  const days = daysBetween(today, exam);
  const fresh = items.filter((i) => !progress.has(i.id)).length;
  const learningDays = Math.max(1, days - REVIEW_DAYS);
  return { days, fresh, perDay: days < 0 ? 0 : Math.ceil(fresh / learningDays) };
}
