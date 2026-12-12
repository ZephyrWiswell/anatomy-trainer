# Firebase progress sync — design

Approved by the user on 2026-12-11. Builds on the home redesign (Settings page, daily activity log).

## Goal
Anyone using the app can sign in and have their progress follow them between devices (phone, Mac,
other browsers) without backup files. Each person sees only their own data. The project owner can view
all accounts and data in the Firebase console (Authentication → Users; Firestore → Data).

## Firebase project
`anatomy-trainer-b9567`. Google and Email/Password sign-in are enabled; `zephyrwiswell.github.io` is
an authorized domain (localhost is authorized by default). Firestore rules allow read/write of
`users/{uid}/**` only by that signed-in user. The web config (not secret) is committed in
`src/sync/config.ts`.

## User experience
- **Settings → "Sync across devices"**:
  - Signed out: "Sign in with Google" button; "Sign in with email" opens email + password fields with
    "Sign in", "Create account" and "Forgot password?" (sends a reset email). Below: "Your progress is
    stored in this app's Firebase project; the app's owner can see it."
  - Signed in: "Signed in as name@example.com", last sync time, "Sync now", "Sign out".
  - Errors show in plain words (wrong password, no account with that email, network problem,
    popup blocked → falls back to a full-page redirect sign-in).
- **Home footer**: when signed in, the status shows a green dot and "Synced 2 min ago" (or "Sync
  failed · will retry", amber) instead of the backup line. When signed out, the backup line stays as
  today with a small "Set up sync" link to Settings.
- Signing out keeps local progress; it only stops syncing.

## When sync runs (only while signed in)
On app start (after auth restores the session), on returning to the home screen, every 20 graded
answers during a session, on "Sync now", and right after sign-in. Runs in the background; studying
never waits on it. Overlapping requests are coalesced (one in flight, at most one queued). Failures
(offline, etc.) are recorded and retried at the next trigger.

## Data in Firestore
One document per user: `users/{uid}/data/progress`:
```
{ version: 1,
  updatedAt: <ISO time>,
  items:    { <itemId>: { card: <FSRS card, dates as ISO strings>, againCount } },
  activity: { <YYYY-MM-DD>: { <deviceId>: { reviews, correct } } } }
```
About 250 bytes per item; the full content (~1,400 items) is well under Firestore's 1 MB limit.

## Merge rules (pure functions, unit-tested)
- **Items**: union by itemId. When both sides have an item, keep the one with the later
  `card.last_review`; a missing `last_review` loses; ties keep the higher `reps`, then local.
- **Activity**: each device's per-day counts live under a stable random `deviceId` (saved in
  settings). In the merged document this device's entries are replaced by local counts; other
  devices' entries are kept. Locally, other devices' counts are stored in a separate IndexedDB store
  `remoteActivity` (`{ date, reviews, correct }` summed over other devices). The calendar shows own +
  remote per day.
- **Settings are not synced** (spelling mode, new per day, unit choice stay per device).
- Sync = read remote doc (missing → empty) → merge with local → write merged doc → replace local
  items with merged items and `remoteActivity` with other devices' sums.

## Local storage changes
- `Settings` gains `deviceId: string | null` (generated on first use) and `lastSync: string | null`.
- New IndexedDB store `remoteActivity` (keyPath `date`), DB version 3. `Store` gains
  `allRemoteActivity()` and `replaceRemoteActivity(days)`, and `putProgressMany(items)`.
- Backup files keep only this device's practice log; other devices' counts return on the next sync.

## Code organization
- `src/sync/config.ts` — Firebase web config.
- `src/sync/merge.ts` — pure merge + (de)serialization of the Firestore document. No Firebase imports.
- `src/sync/firebase.ts` — lazy-loaded wrapper: init, auth state, Google/email sign-in, sign-out,
  password reset, read/write the progress document.
- `src/sync/sync.ts` — `SyncManager`: watches auth, runs/coalesces syncs, exposes status + listeners.
  The Firebase SDK is loaded with dynamic `import()`; the auth check on start is the only always-on cost.
- `src/ui/settings.ts` — sync section. `src/ui/home.ts` — footer status. `src/ui/study.ts` — trigger
  every 20 answers.

## Testing
- Unit tests for merge (newer review wins, union, ties, activity per device, round-trip of the
  document format with dates).
- SyncManager tests with a fake remote (coalescing, error then retry, nothing runs when signed out).
- Manual end-to-end against the real project: create an email account in a headless browser on
  localhost, study, confirm the Firestore document, sign in from a second fresh browser profile and
  confirm the progress appears. Delete the test account afterwards.

## Out of scope
In-app admin view of all accounts (use the Firebase console). Real-time live updates while two devices
are open at once.
