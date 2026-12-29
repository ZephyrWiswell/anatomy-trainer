import type { DayActivity } from '../quiz/activity.ts';
import { isDayKey } from '../quiz/plan.ts';
import { DEFAULT_SETTINGS, type ItemProgress, type Settings, type Store } from './store.ts';

export const BACKUP_VERSION = 1;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

interface Backup {
  app: 'anatomy-trainer';
  version: number;
  exportedAt: string;
  progress: ItemProgress[];
  settings: Settings;
  activity: DayActivity[];
}

export async function exportBackup(store: Store, now: Date): Promise<string> {
  const progress = [...(await store.allProgress()).values()];
  const activity = [...(await store.allActivity()).values()];
  const settings: Settings = { ...(await store.getSettings()), lastExport: now.toISOString() };
  await store.putSettings(settings);
  const backup: Backup = {
    app: 'anatomy-trainer',
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    progress,
    settings,
    activity,
  };
  return JSON.stringify(backup, null, 2);
}

const NOT_A_BACKUP = 'This file is not an Anatomy Trainer backup.';

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function reviveDate(value: unknown): Date | null {
  if (typeof value !== 'string' && typeof value !== 'number' && !(value instanceof Date)) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Rebuilds one saved progress entry (dates may be strings), or null if it's malformed. */
export function parseEntry(raw: unknown): ItemProgress | null {
  if (!isObj(raw) || typeof raw.itemId !== 'string' || raw.itemId === '') return null;
  if (!isNum(raw.againCount) || !isObj(raw.card)) return null;
  const c = raw.card;
  const due = reviveDate(c.due);
  if (!due) return null;
  let lastReview: Date | undefined;
  if (c.last_review !== undefined && c.last_review !== null) {
    const d = reviveDate(c.last_review);
    if (!d) return null;
    lastReview = d;
  }
  if (![c.stability, c.difficulty, c.reps, c.lapses, c.state].every(isNum)) return null;
  const card = { ...c, due, last_review: lastReview } as unknown as ItemProgress['card'];
  return { itemId: raw.itemId, againCount: raw.againCount, card };
}

function sanitizeSettings(raw: unknown): Settings {
  const s: Settings = { ...DEFAULT_SETTINGS, newToday: { ...DEFAULT_SETTINGS.newToday } };
  if (!isObj(raw)) return s;
  if (isNum(raw.newPerDay) && raw.newPerDay >= 0) s.newPerDay = raw.newPerDay;
  if (raw.mode === 'lenient' || raw.mode === 'strict') s.mode = raw.mode;
  if (raw.level === 'core' || raw.level === 'detailed') s.level = raw.level;
  if (typeof raw.lastExport === 'string' || raw.lastExport === null) s.lastExport = raw.lastExport;
  if (isObj(raw.newToday) && typeof raw.newToday.date === 'string' && isNum(raw.newToday.count)) {
    s.newToday = { date: raw.newToday.date, count: raw.newToday.count };
  }
  if (Array.isArray(raw.unitSelection) && raw.unitSelection.every((u) => typeof u === 'string')) {
    s.unitSelection = raw.unitSelection as string[];
  }
  if (isObj(raw.examDates)) {
    s.examDates = Object.fromEntries(Object.entries(raw.examDates).filter((e): e is [string, string] => isDayKey(e[1])));
  }
  if (typeof raw.activityBackfilled === 'boolean') s.activityBackfilled = raw.activityBackfilled;
  return s;
}

/** Keeps well-formed practice-log days and drops the rest (older backups have none). */
function parseActivity(raw: unknown): DayActivity[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((d): d is Obj => isObj(d) && typeof d.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.date) && isNum(d.reviews) && isNum(d.correct))
    .map((d) => ({ date: d.date as string, reviews: d.reviews as number, correct: d.correct as number }));
}

/** Replaces all progress and settings with the backup. Returns the number of items restored. */
export async function importBackup(store: Store, json: string): Promise<number> {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error(NOT_A_BACKUP);
  }
  if (!isObj(data) || data.app !== 'anatomy-trainer' || data.version !== BACKUP_VERSION || !Array.isArray(data.progress)) {
    throw new Error(NOT_A_BACKUP);
  }
  const progress: ItemProgress[] = [];
  for (const raw of data.progress) {
    const entry = parseEntry(raw);
    if (!entry) throw new Error(NOT_A_BACKUP);
    progress.push(entry);
  }
  // Sync identity belongs to this browser, not to the file.
  const current = await store.getSettings();
  const settings = { ...sanitizeSettings(data.settings), deviceId: current.deviceId, lastSync: current.lastSync };
  await store.replaceAll(progress, settings, parseActivity(data.activity));
  return progress.length;
}

export function backupOverdue(settings: Settings, now: Date): boolean {
  if (!settings.lastExport) return true;
  const last = new Date(settings.lastExport).getTime();
  return Number.isNaN(last) || now.getTime() - last >= WEEK_MS;
}
