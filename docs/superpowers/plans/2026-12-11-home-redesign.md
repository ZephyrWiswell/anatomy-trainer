# Home Page Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the home screen with the "Today first" layout (greeting, one Study button, progress ring, practice calendar, per-practical bars, backup status footer) plus a Settings page, backed by a new daily activity log.

**Architecture:** Pure date/stat logic lives in `src/quiz/activity.ts` (fully unit-tested). Storage gains an `activity` IndexedDB store and backup field. UI is split into `home.ts` (layout), `widgets.ts` (ring, calendar, bars), and `settings.ts`.

**Tech Stack:** TypeScript, Vite, idb (IndexedDB), vitest + fake-indexeddb, plain DOM via the `h()` helper.

Spec: `docs/superpowers/specs/2026-12-11-home-redesign-design.md`

## Global Constraints
- Dates are local-day keys `YYYY-MM-DD` from the existing `dayKey(date)` in `src/ui/dom.ts`.
- Greeting hours: 5–11 "Good morning", 12–16 "Good afternoon", 17–21 "Good evening", else "Up late?".
- Calendar: 15 weeks, rows = Sunday..Saturday, shade levels 0 / 1–19 / 20–49 / 50+.
- Backup stays version 1; `activity` is optional on import.
- Keep existing look: CSS variables in `src/styles.css`, light and dark mode.

---

### Task 1: Activity logic (`src/quiz/activity.ts`)

**Files:** Create `src/quiz/activity.ts`, `src/quiz/activity.test.ts`

**Produces:**
- `interface DayActivity { date: string; reviews: number; correct: number }`
- `greeting(hour: number): string`
- `shadeLevel(reviews: number): 0 | 1 | 2 | 3`
- `streak(activity: Map<string, DayActivity>, today: Date): number`
- `calendarWeeks(today: Date, weeks: number): (string | null)[][]` — columns of 7 day keys (Sun..Sat); days after today are `null`.
- `practicalGroups(units: Unit[]): { name: string; items: Item[] }[]` — grouped by `/^Practical \d+/` title prefix, else "Skeleton"; Skeleton first, then practicals in number order.
- `backfillActivity(progress: Iterable<ItemProgress>): DayActivity[]`

- [ ] Write tests: hour boundaries (4, 5, 11, 12, 16, 17, 21, 22); shade thresholds (0, 1, 19, 20, 49, 50); streak through today, through yesterday when today is empty, 0 after a gap; calendar has 15 columns, last column holds today in its weekday row, later cells null; grouping order and names; backfill counts per `last_review` day with correct = lapses 0.
- [ ] Run `npx vitest run src/quiz/activity.test.ts` → FAIL (module missing).
- [ ] Implement; rerun → PASS. Commit.

### Task 2: Storage and backup

**Files:** Modify `src/storage/store.ts`, `src/storage/backup.ts`, `src/storage/store.test.ts`

**Produces:** on `Store`: `allActivity(): Promise<Map<string, DayActivity>>`, `addActivity(date: string, correct: boolean): Promise<void>`, `replaceAll(progress, settings, activity?: DayActivity[])` (omitted → activity cleared). `Settings` gains `unitSelection: string[] | null` (default null = all units) and `activityBackfilled: boolean` (default false). `DB_VERSION` 2; the upgrade creates the `activity` store (keyPath `date`) when missing. Backup gains `activity: DayActivity[]`; import skips malformed entries and treats a missing list as empty.

- [ ] Tests (both stores): `addActivity` creates and increments a day; `replaceAll` replaces activity. Backup: round trip keeps activity and `unitSelection`; a backup without `activity` imports with an empty log.
- [ ] Run → FAIL; implement; run all tests → PASS. Commit.

### Task 3: Record activity while studying, backfill once

**Files:** Modify `src/ui/study.ts` (`record()`), `src/ui/home.ts`

- [ ] In `record()`, inside the existing try after `putProgress`, call `app.store.addActivity(dayKey(now), verdict === 'correct' && revealed <= 1)`.
- [ ] On home load, when `settings.activityBackfilled` is false: if activity is empty and progress is not, call `replaceAll(progressList, {...settings, activityBackfilled: true}, backfillActivity(progress.values()))`; otherwise just save the flag.

### Task 4: Widgets and styles

**Files:** Create `src/ui/widgets.ts`; modify `src/styles.css`

**Produces:** `progressRing(stats: UnitStats): HTMLElement`, `practiceCalendar(activity: Map<string, DayActivity>, today: Date): HTMLElement` (streak title + caption updated on hover/tap), `practicalBars(groups, progress): HTMLElement`.

- [ ] Ring via CSS conic-gradient; calendar via CSS grid (`.cal`, cells `.l0`–`.l3`); bars `.pbar`. Colors from CSS variables so dark mode works.

### Task 5: Home and Settings pages

**Files:** Rewrite `src/ui/home.ts`; create `src/ui/settings.ts`; modify `src/ui/app.ts` (Screen `settings`), `src/main.ts` (route).

- [ ] Home in spec order: greeting + summary, Study button, "Choose units" toggle with checklist (saves `unitSelection` on change), stats row, practical bars, footer (dot, last-backup text, Back up, ⚙ Settings). Storage warning banner stays at top.
- [ ] Settings: spelling mode, new per day, Export, Import, Progress, About, dev-only Landmark editor + Quit, ← Back.
- [ ] `npm test`, `npx tsc --noEmit`, `npm run build`; headless screenshots at 390×844 and 1280×800 with seeded progress. Commit, push, open PR.
