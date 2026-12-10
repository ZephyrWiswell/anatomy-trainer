import { openDB, type IDBPDatabase } from 'idb';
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
}

export const DEFAULT_SETTINGS: Settings = {
  newPerDay: 20,
  mode: 'lenient',
  lastExport: null,
  newToday: { date: '', count: 0 },
};

export interface Store {
  readonly persistent: boolean;
  allProgress(): Promise<Map<string, ItemProgress>>;
  putProgress(p: ItemProgress): Promise<void>;
  getSettings(): Promise<Settings>;
  putSettings(s: Settings): Promise<void>;
  replaceAll(progress: ItemProgress[], settings: Settings): Promise<void>;
}

const DB_VERSION = 1;
const SETTINGS_KEY = 'settings';

export async function openStore(name = 'anatomy-trainer'): Promise<Store> {
  const db = await openDB(name, DB_VERSION, {
    upgrade(database) {
      database.createObjectStore('progress', { keyPath: 'itemId' });
      database.createObjectStore('settings');
    },
  });
  return idbStore(db);
}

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
    async replaceAll(progress, settings) {
      const tx = db.transaction(['progress', 'settings'], 'readwrite');
      const progressStore = tx.objectStore('progress');
      await progressStore.clear();
      for (const p of progress) await progressStore.put(p);
      await tx.objectStore('settings').put(settings, SETTINGS_KEY);
      await tx.done;
    },
  };
}

/** Fallback when IndexedDB is unavailable. Nothing survives a page reload. */
export function memoryStore(): Store {
  const progress = new Map<string, ItemProgress>();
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
    async replaceAll(rows, s) {
      progress.clear();
      for (const p of rows) progress.set(p.itemId, p);
      settings = { ...s };
    },
  };
}
