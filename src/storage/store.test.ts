import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { Rating } from 'ts-fsrs';
import { newCard, review } from '../srs/scheduler.ts';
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

  it('logs practice per day', async () => {
    const store = await make();
    await store.addActivity('2027-01-10', true);
    await store.addActivity('2027-01-10', false);
    await store.addActivity('2027-01-11', true);
    const all = await store.allActivity();
    expect(all.get('2027-01-10')).toEqual({ date: '2027-01-10', reviews: 2, correct: 1 });
    expect(all.get('2027-01-11')).toEqual({ date: '2027-01-11', reviews: 1, correct: 1 });
  });

  it('saves many items at once and keeps other devices’ practice separately', async () => {
    const store = await make();
    await store.putProgressMany([
      { itemId: 'a', card: newCard(now), againCount: 0 },
      { itemId: 'b', card: newCard(now), againCount: 1 },
    ]);
    expect([...(await store.allProgress()).keys()].sort()).toEqual(['a', 'b']);
    await store.replaceRemoteActivity([{ date: '2027-01-09', reviews: 7, correct: 6 }]);
    await store.replaceRemoteActivity([{ date: '2027-01-10', reviews: 2, correct: 2 }]);
    expect([...(await store.allRemoteActivity()).keys()]).toEqual(['2027-01-10']);
    expect((await store.allActivity()).size).toBe(0);
  });

  it('replaces the practice log with replaceAll', async () => {
    const store = await make();
    await store.addActivity('2027-01-10', true);
    await store.replaceAll([], DEFAULT_SETTINGS, [{ date: '2027-01-02', reviews: 4, correct: 3 }]);
    expect([...(await store.allActivity()).keys()]).toEqual(['2027-01-02']);
    await store.replaceAll([], DEFAULT_SETTINGS);
    expect((await store.allActivity()).size).toBe(0);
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

  it('round-trips the practice log and unit selection', async () => {
    const source = await freshDb();
    await source.addActivity('2027-01-09', true);
    await source.putSettings({ ...DEFAULT_SETTINGS, unitSelection: ['skull'] });
    const target = await freshDb();
    await importBackup(target, await exportBackup(source, now));
    expect((await target.allActivity()).get('2027-01-09')?.reviews).toBe(1);
    expect((await target.getSettings()).unitSelection).toEqual(['skull']);
  });

  it('imports older backups that have no practice log', async () => {
    const old = JSON.stringify({ app: 'anatomy-trainer', version: 1, exportedAt: now.toISOString(), progress: [], settings: {} });
    const target = await freshDb();
    await target.addActivity('2027-01-09', true);
    await importBackup(target, old);
    expect((await target.allActivity()).size).toBe(0);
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
    expect(backupOverdue({ ...DEFAULT_SETTINGS, lastExport: 'not a date' }, now)).toBe(true);
  });

  it('rejects malformed JSON and null with the friendly message', async () => {
    const store = await freshDb();
    await expect(importBackup(store, '{not json')).rejects.toThrow('not an Anatomy Trainer backup');
    await expect(importBackup(store, 'null')).rejects.toThrow('not an Anatomy Trainer backup');
  });

  it('rejects a backup with an invalid date and keeps existing progress', async () => {
    const target = await freshDb();
    await target.putProgress({ itemId: 'keep-me', card: newCard(now), againCount: 7 });
    const source = await freshDb();
    await source.putProgress({ itemId: 'femur-r', card: newCard(now), againCount: 1 });
    const data = JSON.parse(await exportBackup(source, now));
    data.progress[0].card.due = 'garbage';
    await expect(importBackup(target, JSON.stringify(data))).rejects.toThrow('not an Anatomy Trainer backup');
    const all = await target.allProgress();
    expect(all.get('keep-me')?.againCount).toBe(7);
    expect(all.has('femur-r')).toBe(false);
  });

  it('replaces existing rows instead of merging', async () => {
    const source = await freshDb();
    await source.putProgress({ itemId: 'femur-r', card: newCard(now), againCount: 0 });
    const json = await exportBackup(source, now);
    const target = await freshDb();
    await target.putProgress({ itemId: 'stale-item', card: newCard(now), againCount: 0 });
    await importBackup(target, json);
    const all = await target.allProgress();
    expect(all.has('stale-item')).toBe(false);
    expect(all.has('femur-r')).toBe(true);
  });

  it('revives last_review dates', async () => {
    const source = await freshDb();
    const card = review(newCard(now), Rating.Good, now);
    await source.putProgress({ itemId: 'femur-r', card, againCount: 0 });
    const json = await exportBackup(source, now);
    const target = await freshDb();
    await importBackup(target, json);
    expect((await target.allProgress()).get('femur-r')?.card.last_review).toBeInstanceOf(Date);
  });

  it('falls back to defaults for invalid settings fields', async () => {
    const source = await freshDb();
    const data = JSON.parse(await exportBackup(source, now));
    data.settings.mode = 'chaos';
    data.settings.newPerDay = 'lots';
    data.settings.newToday = {};
    const target = await freshDb();
    await importBackup(target, JSON.stringify(data));
    const settings = await target.getSettings();
    expect(settings.mode).toBe('lenient');
    expect(settings.newPerDay).toBe(20);
    expect(settings.newToday).toEqual({ date: '', count: 0 });
  });
});
