# Upcoming reviews in the calendar

Approved by the user on 2026-12-20.

- The home calendar keeps its 15 columns: 11 weeks up to and including this week, then 4 weeks ahead.
- Past days stay green by practice count. Future days are blue by reviews due (same 1/20/50 buckets). Today is outlined.
- Tapping or hovering a future day shows "Dec 23 · 34 reviews due"; today shows what is done and what is still due.
- A line under the grid always shows "Tomorrow: 18 · Next 7 days: 96" (tomorrow through seven days from now).
- Counts cover the chosen units only, matching the Study button. Overdue items count under today. New items are not
  included, and each item counts once, on its next review day.
- `nextReviewDay(card, now)` in `srs/scheduler.ts` is the single rule; `isDue` uses it too.
