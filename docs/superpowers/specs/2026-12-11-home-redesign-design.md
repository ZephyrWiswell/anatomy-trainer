# Home page redesign — design

Approved by the user on 2026-12-11 (layout option C, "Today first", chosen from mockups).

## Goal
Make the first screen cleaner and more useful: one obvious way to start studying, visual progress
indicators, and the backup reminder moved out of the way. Keep the existing minimal look (warm beige
background, dark text, no heavy chrome).

## Layout (top to bottom, one column; same order on phone and Mac)
1. **Greeting**, by the device's local hour: 5:00–11:59 "Good morning", 12:00–16:59 "Good afternoon",
   17:00–21:59 "Good evening", otherwise "Up late?". Below it a summary line:
   "34 due today · 20 new available" (counts for the chosen units; "new available" is capped by
   today's remaining new-item allowance).
2. **Big button** "Study N", where N = due + new available for the chosen units. When N is 0 it reads
   "All caught up for today" and is disabled. It starts a study session on the chosen units, using the
   saved spelling mode. Disabled with the existing 3D-unavailable message when the viewer is missing.
3. **"Choose units ▾"** toggles the existing unit checklist (with "Everything" and per-unit stats).
   The selection is saved in settings (`unitSelection`, list of unit ids) and restored on every visit.
   Default (nothing saved yet): every unit. Unit ids that no longer exist are dropped when read.
   Choosing zero units disables the big button with the label "Choose at least one unit".
4. **Stats row**, two cards side by side on wide screens, stacked on narrow (< 560 px):
   - **Progress ring** over all units: mastered / learning / new shares as a conic gradient, with the
     mastered percentage in the middle and a three-line legend. Uses the existing `unitStats` definitions.
   - **Practice calendar**: the last 15 weeks as a GitHub-style grid (columns = weeks, rows = weekdays,
     today in the last column). Cell shade has 4 levels by review count: 0, 1–19, 20–49, 50+.
     Title shows the current streak: consecutive days with ≥1 review ending today, or ending yesterday
     if today has none yet ("12-day streak"; "Start a streak today" when 0). Tapping/hovering a cell
     shows "Dec 3 · 42 reviews · 88% correct" (or "Dec 3 · no practice").
5. **By practical**: one bar per practical (units grouped by the "Practical N" prefix of their title;
   units without that prefix are grouped as "Skeleton"), showing percent mastered of that group's items.
6. **Footer status line**: a dot (green if the last export is under 7 days old, amber otherwise or if
   never), "Last backup 9 days ago" / "Never backed up", a small "Back up" button (downloads the backup
   as today), and "⚙ Settings" on the right. The not-persistent-storage warning stays a banner at the top
   because it risks data loss right now. The old "week since your last backup" banner is removed.

## Settings page (new route `settings`)
Spelling mode (lenient / strict, saved immediately), new items per day, Export backup, Import backup,
Progress details (existing progress page), About & credits, and in dev mode Landmark editor and Quit.
A "← Back" button returns home. This page is where Firebase sign-in will be added later.

## Data: daily activity log
- New IndexedDB object store `activity`, key = local date string `YYYY-MM-DD`, value
  `{ date, reviews, correct }`. The database version goes up by one; the upgrade only adds the store.
- `Store` gains `allActivity(): Promise<Map<string, DayActivity>>` and
  `addActivity(date, correct: boolean)` (increments, creating the day if missing). The memory store
  implements the same.
- The study screen calls `addActivity` each time an answer is graded (same place progress is saved).
  "Correct" means the verdict counted as correct on the first try.
- **Backfill**, once: when the activity store is empty but progress exists, count each item's
  `card.last_review` day as one review (correct = item has no lapses). Marked done with a settings
  flag `activityBackfilled: true` so it never runs twice.
- **Backups** include `activity` as a list. Import accepts files with or without it (old backups import
  with an empty log, then backfill runs). Import replaces activity along with progress.

## Code organization
- `src/ui/home.ts` — rewritten to the new layout; keeps unit checklist logic.
- `src/ui/settings.ts` — new settings page (moves export/import/mode/new-per-day out of home).
- `src/ui/widgets.ts` — small DOM builders: progress ring, calendar grid, practical bars.
- `src/quiz/activity.ts` — pure functions: `greeting(hour)`, `streak(activity, today)`,
  `calendarWeeks(activity, today, weeks)`, `shadeLevel(count)`, `practicalGroups(units, progress)`,
  `backfillActivity(progress)`.
- `src/storage/store.ts`, `src/storage/backup.ts` — activity store + backup format.
- `src/styles.css` — new classes for the ring, calendar, bars and footer.

## Testing
- Unit tests for every function in `activity.ts` (hour boundaries, streak ending today vs yesterday,
  calendar alignment to weekdays, shade thresholds, practical grouping, backfill).
- Store tests for `addActivity`/`allActivity`; backup round-trip with and without `activity`.
- Headless-browser screenshots of the home and settings pages at phone (390×844) and desktop sizes.

## Out of scope
Firebase sign-in and sync (next project, separate spec). No change to the study screen beyond logging.
