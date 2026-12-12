import type { DayActivity } from '../quiz/activity.ts';
import { parseEntry } from '../storage/backup.ts';
import type { ItemProgress } from '../storage/store.ts';

/** The one Firestore document that holds a person's progress (`users/{uid}/data/progress`). */
export interface RemoteDoc {
  version: 1;
  updatedAt: string;
  items: Record<string, { card: unknown; againCount: number }>;
  /** Practice per day, kept separately for each device so counts add up instead of overwriting. */
  activity: Record<string, Record<string, { reviews: number; correct: number }>>;
}

const reviewedAt = (p: ItemProgress) => (p.card.last_review ? new Date(p.card.last_review).getTime() : -Infinity);

/** True when `b` should replace `a`: reviewed more recently, or same time with more reviews. */
function newer(b: ItemProgress, a: ItemProgress): boolean {
  const tb = reviewedAt(b), ta = reviewedAt(a);
  if (tb !== ta) return tb > ta;
  return b.card.reps > a.card.reps;
}

/** Every item from both sides; where both have one, the more recently reviewed copy wins (ties keep local). */
export function mergeItems(local: Map<string, ItemProgress>, remote: Map<string, ItemProgress>): Map<string, ItemProgress> {
  const merged = new Map(local);
  for (const [id, r] of remote) {
    const l = merged.get(id);
    if (!l || newer(r, l)) merged.set(id, r);
  }
  return merged;
}

/** Items stored in a document, with dates revived. Malformed entries are skipped. */
export function docItems(doc: RemoteDoc | null): Map<string, ItemProgress> {
  const out = new Map<string, ItemProgress>();
  if (!doc || typeof doc.items !== 'object' || doc.items === null) return out;
  for (const [itemId, entry] of Object.entries(doc.items)) {
    const parsed = parseEntry({ itemId, ...(entry as object) });
    if (parsed) out.set(itemId, parsed);
  }
  return out;
}

/** The document to save: the merged items, this device's practice, and other devices' practice unchanged. */
export function buildDoc(items: Map<string, ItemProgress>, ownActivity: DayActivity[], remote: RemoteDoc | null, deviceId: string, now: Date): RemoteDoc {
  const activity: RemoteDoc['activity'] = {};
  for (const [date, devices] of Object.entries(remote?.activity ?? {})) {
    const others = Object.fromEntries(Object.entries(devices).filter(([id]) => id !== deviceId));
    if (Object.keys(others).length) activity[date] = others;
  }
  for (const d of ownActivity) activity[d.date] = { ...activity[d.date], [deviceId]: { reviews: d.reviews, correct: d.correct } };

  const docItemsOut: RemoteDoc['items'] = {};
  // JSON turns dates into ISO strings and drops undefined fields, which Firestore won't store.
  for (const [id, p] of items) docItemsOut[id] = { card: JSON.parse(JSON.stringify(p.card)), againCount: p.againCount };
  return { version: 1, updatedAt: now.toISOString(), items: docItemsOut, activity };
}

/** Practice from every other device, summed per day. */
export function otherDevicesActivity(doc: RemoteDoc | null, deviceId: string): DayActivity[] {
  const out: DayActivity[] = [];
  for (const [date, devices] of Object.entries(doc?.activity ?? {})) {
    let reviews = 0, correct = 0;
    for (const [id, c] of Object.entries(devices)) {
      if (id === deviceId) continue;
      reviews += Number(c?.reviews) || 0;
      correct += Number(c?.correct) || 0;
    }
    if (reviews > 0) out.push({ date, reviews, correct });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
