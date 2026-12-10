import { DEFAULT_SETTINGS, type ItemProgress, type Settings, type Store } from './store.ts';

export const BACKUP_VERSION = 1;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

interface Backup {
  app: 'anatomy-trainer';
  version: number;
  exportedAt: string;
  progress: ItemProgress[];
  settings: Settings;
}

export async function exportBackup(store: Store, now: Date): Promise<string> {
  const progress = [...(await store.allProgress()).values()];
  const settings: Settings = { ...(await store.getSettings()), lastExport: now.toISOString() };
  await store.putSettings(settings);
  const backup: Backup = {
    app: 'anatomy-trainer',
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    progress,
    settings,
  };
  return JSON.stringify(backup, null, 2);
}

/** Replaces all progress and settings with the backup. Returns the number of items restored. */
export async function importBackup(store: Store, json: string): Promise<number> {
  const data = JSON.parse(json) as Partial<Backup>;
  if (data.app !== 'anatomy-trainer' || data.version !== BACKUP_VERSION || !Array.isArray(data.progress)) {
    throw new Error('This file is not an Anatomy Trainer backup.');
  }
  const progress: ItemProgress[] = data.progress.map((p) => ({
    ...p,
    card: {
      ...p.card,
      due: new Date(p.card.due),
      last_review: p.card.last_review ? new Date(p.card.last_review) : undefined,
    },
  }));
  await store.replaceAll(progress, { ...DEFAULT_SETTINGS, ...data.settings });
  return progress.length;
}

export function backupOverdue(settings: Settings, now: Date): boolean {
  if (!settings.lastExport) return true;
  return now.getTime() - new Date(settings.lastExport).getTime() >= WEEK_MS;
}
