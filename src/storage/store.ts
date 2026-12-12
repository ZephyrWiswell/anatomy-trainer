import { openDB, type IDBPDatabase } from 'idb';
import type { DayActivity } from '../quiz/activity.ts';
import type { Mode } from '../quiz/match.ts';
import type { Card } from '../srs/scheduler.ts';

export interface ItemProgress {
  itemId: string;
  card: Card;
  againCount: number;
}

export interface Settings {
  newPerDay: number;
  mode: Mode;
  lastExport: string | null;
  newToday: { date: string; count: number };
  /** Units the home screen's Study button covers; null means every unit. */
  unitSelection: string[] | null;
  /** Set once the practice log has been filled in from existing progress. */
  activityBackfilled: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  newPerDay: 20,
  mode: 'lenient',
  lastExport: null,
  newToday: { date: '', count: 0 },
  unitSelection: null,
  activityBackfilled: false,
};

export interface Store {
  readonly persistent: boolean;
  allProgress(): Promise<Map<string, ItemProgress>>;
  putProgress(p: ItemProgress): Promise<void>;
  getSettings(): Promise<Settings>;
  putSettings(s: Settings): Promise<void>;
  /** The practice log, keyed by local day (`YYYY-MM-DD`). */
  allActivity(): Promise<Map<string, DayActivity>>;
  /** Counts one graded answer on that day. */
  addActivity(date: string, correct: boolean): Promise<void>;
  /** Replaces progress, settings and the practice log (an omitted log is cleared). */
  replaceAll(progress: ItemProgress[], settings: Settings, activity?: DayActivity[]): Promise<void>;
}

const DB_VERSION = 2;
const SETTINGS_KEY = 'settings';

export async function openStore(name = 'anatomy-trainer'): Promise<Store> {
  const db = await openDB(name, DB_VERSION, {
    upgrade(database) {
      if (!database.objectStoreNames.contains('progress')) database.createObjectStore('progress', { keyPath: 'itemId' });
      if (!database.objectStoreNames.contains('settings')) database.createObjectStore('settings');
      if (!database.objectStoreNames.contains('activity')) database.createObjectStore('activity', { keyPath: 'date' });
    },
  });
  return idbStore(db);
}

const bump = (day: DayActivity | undefined, date: string, correct: boolean): DayActivity => ({
  date,
  reviews: (day?.reviews ?? 0) + 1,
  correct: (day?.correct ?? 0) + (correct ? 1 : 0),
});

function idbStore(db: IDBPDatabase): Store {
  return {
    persistent: true,
    async allProgress() {
      const rows = (await db.getAll('progress')) as ItemProgress[];
      return new Map(rows.map((r): [string, ItemProgress] => [r.itemId, r]));
    },
    async putProgress(p) {
      await db.put('progress', p);
    },
    async getSettings() {
      const saved = (await db.get('settings', SETTINGS_KEY)) as Partial<Settings> | undefined;
      return { ...DEFAULT_SETTINGS, ...saved };
    },
    async putSettings(s) {
      await db.put('settings', s, SETTINGS_KEY);
    },
    async allActivity() {
      const rows = (await db.getAll('activity')) as DayActivity[];
      return new Map(rows.map((r): [string, DayActivity] => [r.date, r]));
    },
    async addActivity(date, correct) {
      const tx = db.transaction('activity', 'readwrite');
      await tx.store.put(bump((await tx.store.get(date)) as DayActivity | undefined, date, correct));
      await tx.done;
    },
    async replaceAll(progress, settings, activity = []) {
      const tx = db.transaction(['progress', 'settings', 'activity'], 'readwrite');
      const progressStore = tx.objectStore('progress');
      await progressStore.clear();
      for (const p of progress) await progressStore.put(p);
      await tx.objectStore('settings').put(settings, SETTINGS_KEY);
      const activityStore = tx.objectStore('activity');
      await activityStore.clear();
      for (const day of activity) await activityStore.put(day);
      await tx.done;
    },
  };
}

/** Fallback when IndexedDB is unavailable. Nothing survives a page reload. */
export function memoryStore(): Store {
  const progress = new Map<string, ItemProgress>();
  const activity = new Map<string, DayActivity>();
  let settings: Settings = { ...DEFAULT_SETTINGS };
  return {
    persistent: false,
    async allProgress() {
      return new Map(progress);
    },
    async putProgress(p) {
      progress.set(p.itemId, p);
    },
    async getSettings() {
      return { ...settings };
    },
    async putSettings(s) {
      settings = { ...s };
    },
    async allActivity() {
      return new Map(activity);
    },
    async addActivity(date, correct) {
      activity.set(date, bump(activity.get(date), date, correct));
    },
    async replaceAll(rows, s, days = []) {
      progress.clear();
      for (const p of rows) progress.set(p.itemId, p);
      settings = { ...s };
      activity.clear();
      for (const d of days) activity.set(d.date, { ...d });
    },
  };
}
