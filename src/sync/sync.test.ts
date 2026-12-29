import { describe, expect, it } from 'vitest';
import { newCard } from '../srs/scheduler.ts';
import { memoryStore } from '../storage/store.ts';
import { demoChallenges } from './demo.ts';
import type { RemoteDoc } from './merge.ts';
import { SyncManager, type AuthUser, type Backend } from './sync.ts';

const at = (iso: string) => new Date(`${iso}T12:00:00Z`);

function fakeBackend(start: RemoteDoc | null = null) {
  let saved = start;
  let authCb: ((u: AuthUser | null) => void) | null = null;
  const calls = { reads: 0, writes: 0, failNext: false, refuseDelete: false };
  const backend: Backend = {
    challenges: demoChallenges(),
    async read() {
      calls.reads += 1;
      await new Promise((r) => setTimeout(r, 5));
      if (calls.failNext) {
        calls.failNext = false;
        throw new Error('offline');
      }
      return saved && JSON.parse(JSON.stringify(saved));
    },
    async write(_uid, doc) {
      calls.writes += 1;
      saved = JSON.parse(JSON.stringify(doc));
    },
    onAuth(cb) {
      authCb = cb;
    },
    async signInGoogle() { authCb?.({ uid: 'u1', email: 'me@example.com' }); },
    async signInEmail() { authCb?.({ uid: 'u1', email: 'me@example.com' }); },
    async createAccount() { authCb?.({ uid: 'u1', email: 'me@example.com' }); },
    async resetPassword() {},
    async signOut() { authCb?.(null); },
    async deleteAccount() {
      if (calls.refuseDelete) throw Object.assign(new Error('old'), { code: 'auth/requires-recent-login' });
      saved = null;
      authCb?.(null);
    },
  };
  return { backend, calls, saved: () => saved };
}

const memFlag = () => {
  let v = false;
  return { get: () => v, set: (x: boolean) => { v = x; } };
};

describe('SyncManager', () => {
  it('does nothing and loads nothing while signed out', async () => {
    let loads = 0;
    const sync = new SyncManager(memoryStore(), async () => { loads += 1; return fakeBackend().backend; }, memFlag());
    await sync.start();
    await sync.request();
    expect(loads).toBe(0);
    expect(sync.status.state).toBe('off');
  });

  it('merges remote progress in and saves local progress out after signing in', async () => {
    const store = memoryStore();
    await store.putProgress({ itemId: 'local', card: { ...newCard(at('2027-01-01')), last_review: at('2027-01-05') }, againCount: 0 });
    const remote: RemoteDoc = {
      version: 1, updatedAt: '', activity: { '2027-01-09': { phone: { reviews: 4, correct: 3 } } },
      items: { other: { card: JSON.parse(JSON.stringify({ ...newCard(at('2027-01-01')), last_review: at('2027-01-06') })), againCount: 2 } },
    };
    const fake = fakeBackend(remote);
    const sync = new SyncManager(store, async () => fake.backend, memFlag());
    await sync.start();
    await sync.signInEmail('me@example.com', 'pw');
    await sync.request();
    expect([...(await store.allProgress()).keys()].sort()).toEqual(['local', 'other']);
    expect(Object.keys(fake.saved()!.items).sort()).toEqual(['local', 'other']);
    expect((await store.allRemoteActivity()).get('2027-01-09')?.reviews).toBe(4);
    expect(sync.status.state).toBe('ok');
    expect((await store.getSettings()).deviceId).toBeTruthy();
  });

  it('runs at most one sync at a time and one more afterwards', async () => {
    const fake = fakeBackend();
    const sync = new SyncManager(memoryStore(), async () => fake.backend, memFlag());
    await sync.signInGoogle();
    await sync.request();
    fake.calls.reads = 0;
    await Promise.all([sync.request(), sync.request(), sync.request(), sync.request()]);
    await sync.request();
    expect(fake.calls.reads).toBeLessThanOrEqual(3);
  });

  it('reports a failure and recovers on the next request', async () => {
    const fake = fakeBackend();
    const sync = new SyncManager(memoryStore(), async () => fake.backend, memFlag());
    await sync.signInGoogle();
    await sync.request();
    fake.calls.failNext = true;
    await sync.request();
    expect(sync.status.state).toBe('error');
    await sync.request();
    expect(sync.status.state).toBe('ok');
  });

  it('deletes the account without a running sync writing the progress back', async () => {
    const flag = memFlag();
    const store = memoryStore();
    await store.putProgress({ itemId: 'local', card: newCard(at('2027-01-01')), againCount: 0 });
    const fake = fakeBackend();
    const sync = new SyncManager(store, async () => fake.backend, flag);
    await sync.signInGoogle();
    const running = sync.request();
    await sync.deleteAccount();
    await running;
    expect(fake.saved()).toBeNull();
    expect(sync.user).toBeNull();
    expect(flag.get()).toBe(false);
    expect((await store.allProgress()).size).toBe(1);
  });

  it('stays signed in when the account can’t be deleted yet', async () => {
    const fake = fakeBackend();
    const sync = new SyncManager(memoryStore(), async () => fake.backend, memFlag());
    await sync.signInGoogle();
    await sync.request();
    fake.calls.refuseDelete = true;
    await expect(sync.deleteAccount()).rejects.toThrow();
    expect(sync.user?.uid).toBe('u1');
    expect(fake.saved()).not.toBeNull();
  });

  it('restores a previous session on start and stops after signing out', async () => {
    const flag = memFlag();
    flag.set(true);
    let loads = 0;
    const fake = fakeBackend();
    const sync = new SyncManager(memoryStore(), async () => { loads += 1; return fake.backend; }, flag);
    await sync.start();
    expect(loads).toBe(1);
    await sync.signOut();
    expect(flag.get()).toBe(false);
    expect(sync.user).toBeNull();
  });
});
