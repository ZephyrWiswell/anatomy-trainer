import type { Item } from '../content/types.ts';
import { examPlan, isDayKey, type ExamPlan } from '../quiz/plan.ts';
import type { ItemProgress, Settings } from '../storage/store.ts';
import { dayKey, h } from './dom.ts';

function planText({ days, fresh, perDay }: ExamPlan, limit: number): string {
  if (days < 0) return 'Done';
  const when = days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : `${days} days`;
  if (fresh === 0) return `${when} · everything started, keep reviewing`;
  const over = perDay > limit ? ` (your limit is ${limit})` : '';
  return `${when} · ${fresh} left to start, ${perDay} a day${over}`;
}

/** Exam dates for each practical, with how many new structures a day it takes to be ready a week ahead. */
export function examCard(
  groups: { name: string; items: Item[] }[],
  progress: Map<string, ItemProgress>,
  settings: Settings,
  now: Date,
  save: (dates: Record<string, string>) => void,
): HTMLElement {
  const card = h('section', { className: 'stat-card bars' }, h('div', { className: 'stat-title', textContent: 'Exam dates' }));
  for (const { name, items } of groups) {
    if (!name.startsWith('Practical')) continue;
    const date = settings.examDates[name];
    const input = h('input', { type: 'date', value: date ?? '', id: `exam-${name.replace(' ', '-').toLowerCase()}` });
    input.onchange = () => {
      const dates = { ...settings.examDates };
      if (isDayKey(input.value)) dates[name] = input.value;
      else delete dates[name];
      save(dates);
    };
    const plan = isDayKey(date) ? planText(examPlan(items, progress, date, dayKey(now)), settings.newPerDay) : '';
    card.append(h('div', { className: 'exam-row' }, h('label', {}, h('span', { textContent: name }), input), h('span', { className: 'muted small', textContent: plan })));
  }
  return card;
}
