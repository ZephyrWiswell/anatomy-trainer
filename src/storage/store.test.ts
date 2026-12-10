import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { newCard } from '../srs/scheduler.ts';
import { backupOverdue, exportBackup, importBackup } from './backup.ts';
import { DEFAULT_SETTINGS, memoryStore, openStore, type Store } from './store.ts';

const now = new Date('2027-01-10T12:00:00Z');
let dbCount = 0;
const freshDb = (): Promise<Store> => openStore(`test-${dbCount++}`);
const freshMemory = async (): Promise<Store> => memoryStore();

describe.each([
  ['indexeddb', freshDb],
  ['memory', freshMemory],
])('%s store', (_name, make) => {
  it('saves and reads progress with dates intact', async () => {
    const store = await make();
    await store.putProgress({ itemId: 'femur-r', card: newCard(now), againCount: 2 });
    const all = await store.allProgress();
    expect(all.get('femur-r')?.againCount).toBe(2);
    expect(all.get('femur-r')?.card.due).toBeInstanceOf(Date);
  });

  it('returns defaults before settings are saved', async () => {
    expect(await (await make()).getSettings()).toEqual(DEFAULT_SETTINGS);
  });
});

describe('backup', () => {
  it('round-trips progress and settings and restores dates', async () => {
    const source = await freshDb();
    await source.putProgress({ itemId: 'femur-r', card: newCard(now), againCount: 1 });
    await source.putSettings({ ...DEFAULT_SETTINGS, newPerDay: 35 });
    const json = await exportBackup(source, now);

    const target = await freshDb();
    expect(await importBackup(target, json)).toBe(1);
    const restored = (await target.allProgress()).get('femur-r');
    expect(restored?.card.due).toBeInstanceOf(Date);
    expect(restored?.card.due.getTime()).toBe(now.getTime());
    expect((await target.getSettings()).newPerDay).toBe(35);
  });

  it('records the export date', async () => {
    const store = await freshDb();
    await exportBackup(store, now);
    expect((await store.getSettings()).lastExport).toBe(now.toISOString());
  });

  it('rejects files that are not backups', async () => {
    await expect(importBackup(await freshDb(), '{"hello":1}')).rejects.toThrow('not an Anatomy Trainer backup');
  });

  it('flags a backup as overdue after 7 days or when never exported', () => {
    expect(backupOverdue(DEFAULT_SETTINGS, now)).toBe(true);
    expect(backupOverdue({ ...DEFAULT_SETTINGS, lastExport: '2027-01-05T12:00:00Z' }, now)).toBe(false);
    expect(backupOverdue({ ...DEFAULT_SETTINGS, lastExport: '2027-01-03T12:00:00Z' }, now)).toBe(true);
  });
});
