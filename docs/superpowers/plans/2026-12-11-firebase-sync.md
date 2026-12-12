# Firebase Sync Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Signed-in users' progress and practice log sync through one Firestore document per user.

**Architecture:** Pure merge logic (`src/sync/merge.ts`) is tested without Firebase. A thin lazily imported wrapper (`src/sync/firebase.ts`) talks to Firebase Auth + Firestore. `SyncManager` (`src/sync/sync.ts`) takes a backend loader so it is tested with a fake. UI hooks into Settings, Home footer and Study.

**Tech Stack:** firebase 13 (modular SDK: `firebase/app`, `firebase/auth`, `firebase/firestore`), TypeScript, vitest.

Spec: `docs/superpowers/specs/2026-12-11-firebase-sync-design.md`

## Global Constraints
- Firestore path `users/{uid}/data/progress`; document `{ version: 1, updatedAt, items, activity }`.
- Item conflict: later `card.last_review` wins; missing loses; tie → higher `reps`, then local.
- Sync every 20 graded answers, on start, on home, on sign-in, on "Sync now".
- Firebase SDK loaded only through dynamic `import('./firebase.ts')`.

---

### Task 1: Merge logic
**Files:** Create `src/sync/merge.ts`, `src/sync/merge.test.ts`; export `parseEntry` from `src/storage/backup.ts`.
**Produces:**
- `interface RemoteDoc { version: 1; updatedAt: string; items: Record<string, { card: unknown; againCount: number }>; activity: Record<string, Record<string, { reviews: number; correct: number }>> }`
- `mergeItems(local, remote): Map<string, ItemProgress>`
- `docItems(doc: RemoteDoc | null): Map<string, ItemProgress>` (revives dates via `parseEntry`, skips bad entries)
- `buildDoc(items, ownActivity: DayActivity[], remoteDoc: RemoteDoc | null, deviceId, now): RemoteDoc`
- `otherDevicesActivity(doc: RemoteDoc | null, deviceId): DayActivity[]`
- [ ] Tests: newer review wins both directions; missing last_review loses; tie by reps; union; buildDoc keeps other devices and replaces own; otherDevicesActivity sums; docItems(buildDoc(...)) round-trips dates. Implement, pass, commit.

### Task 2: Local storage additions
**Files:** `src/storage/store.ts`, `src/storage/store.test.ts`, `src/storage/backup.ts`
**Produces:** `Settings.deviceId: string | null`, `Settings.lastSync: string | null`; `Store.putProgressMany(items)`, `Store.allRemoteActivity()`, `Store.replaceRemoteActivity(days)`. DB_VERSION 3 adds store `remoteActivity` (keyPath `date`).
- [ ] Tests for both stores; implement; pass; commit.

### Task 3: Firebase wrapper + SyncManager
**Files:** Create `src/sync/config.ts`, `src/sync/firebase.ts`, `src/sync/sync.ts`, `src/sync/sync.test.ts`; `npm install firebase@13`.
**Produces:**
- `interface AuthUser { uid: string; email: string | null }`
- `interface Backend { read(uid): Promise<RemoteDoc | null>; write(uid, doc): Promise<void>; onAuth(cb): void; signInGoogle(); signInEmail(e, p); createAccount(e, p); resetPassword(e); signOut() }`
- `class SyncManager(store, loadBackend)` with `user`, `status { state: 'off'|'syncing'|'ok'|'error'; lastSync; error }`, `start()`, `request()`, `onChange(fn)`, and the sign-in methods. `start()` loads the backend only when localStorage flag `anatomy-trainer.signed-in` is `1`.
- [ ] Tests with a fake backend: nothing when signed out; merge + write; coalescing; error then recovery. Implement; pass; commit.

### Task 4: UI wiring
**Files:** `src/ui/app.ts`, `src/main.ts`, `src/ui/settings.ts`, `src/ui/home.ts`, `src/ui/study.ts`, `src/styles.css`.
- [ ] Settings sync section; home footer status and own + remote activity in the calendar; study requests sync every 20 answers; home requests sync on draw (at most once a minute) and redraws on status change. tsc, tests, build.

### Task 5: End-to-end check against the real project
- [ ] Headless browser on localhost: create a throwaway email account, answer items, sign in from a second fresh context and see the progress; delete the test document and account. Commit, push, PR (based on `feature/home-redesign`).
