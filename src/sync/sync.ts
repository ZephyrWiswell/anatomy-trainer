import type { ItemProgress, Store } from '../storage/store.ts';
import type { ChallengeStore } from './challenges.ts';
import { buildDoc, docItems, mergeItems, otherDevicesActivity, type RemoteDoc } from './merge.ts';

export interface AuthUser {
  uid: string;
  email: string | null;
}

/** What sync needs from Firebase. The real one lives in firebase.ts and is loaded only when needed. */
export interface Backend {
  read(uid: string): Promise<RemoteDoc | null>;
  write(uid: string, doc: RemoteDoc): Promise<void>;
  onAuth(cb: (user: AuthUser | null) => void): void;
  signInGoogle(): Promise<void>;
  signInEmail(email: string, password: string): Promise<void>;
  createAccount(email: string, password: string): Promise<void>;
  resetPassword(email: string): Promise<void>;
  signOut(): Promise<void>;
  readonly challenges: ChallengeStore;
  /** Deletes the signed-in user's challenges, scores and synced progress, then the account itself. */
  deleteAccount(): Promise<void>;
}

export interface SyncStatus {
  state: 'off' | 'syncing' | 'ok' | 'error';
  lastSync: string | null;
  error: string | null;
}

/** Remembers on this device that someone signed in, so Firebase is only downloaded for them. */
export interface SignedInFlag {
  get(): boolean;
  set(on: boolean): void;
}

const FLAG_KEY = 'anatomy-trainer.signed-in';
export const localFlag: SignedInFlag = {
  get: () => {
    try {
      return localStorage.getItem(FLAG_KEY) === '1';
    } catch {
      return false;
    }
  },
  set: (on) => {
    try {
      if (on) localStorage.setItem(FLAG_KEY, '1');
      else localStorage.removeItem(FLAG_KEY);
    } catch {
      // storage blocked: sign-in still works for this visit
    }
  },
};

const MESSAGES: Record<string, string> = {
  'auth/invalid-credential': 'That email and password don’t match.',
  'auth/wrong-password': 'That email and password don’t match.',
  'auth/user-not-found': 'There’s no account with that email. Try “Create account”.',
  'auth/email-already-in-use': 'There’s already an account with that email. Try signing in.',
  'auth/weak-password': 'Use a password with at least 6 characters.',
  'auth/invalid-email': 'That doesn’t look like an email address.',
  'auth/missing-password': 'Enter a password.',
  'auth/network-request-failed': 'Couldn’t reach the internet. Check your connection.',
  'auth/too-many-requests': 'Too many tries. Wait a minute and try again.',
  'auth/requires-recent-login': 'For safety, sign out and back in, then delete the account within a few minutes.',
  'auth/popup-closed-by-user': 'Sign-in was closed before it finished.',
  'unavailable': 'Couldn’t reach the server. It will try again later.',
  'permission-denied': 'The server refused access. Try signing out and back in.',
};

/** A plain-words message for a Firebase (or other) error. */
export function friendlyError(e: unknown): string {
  const code = (e as { code?: string })?.code;
  if (code && MESSAGES[code]) return MESSAGES[code];
  return (e as Error)?.message || 'Something went wrong.';
}

export class SyncManager {
  user: AuthUser | null = null;
  status: SyncStatus = { state: 'off', lastSync: null, error: null };
  private backend: Backend | null = null;
  private running: Promise<void> | null = null;
  private next: Promise<void> | null = null;
  private readonly listeners = new Set<() => void>();

  private readonly store: Store;
  private readonly loadBackend: () => Promise<Backend>;
  private readonly flag: SignedInFlag;

  constructor(store: Store, loadBackend: () => Promise<Backend>, flag: SignedInFlag = localFlag) {
    this.store = store;
    this.loadBackend = loadBackend;
    this.flag = flag;
  }

  /** Restores the last sync time, and the signed-in session if this device has one. */
  async start(): Promise<void> {
    this.status = { ...this.status, lastSync: (await this.store.getSettings()).lastSync };
    if (this.flag.get()) {
      try {
        await this.ensureBackend();
      } catch (e) {
        this.setStatus({ state: 'error', error: friendlyError(e) });
      }
    }
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Syncs now, or right after the sync that's already running. Never throws. */
  request(): Promise<void> {
    if (!this.user || !this.backend) return Promise.resolve();
    if (this.running) {
      // Everyone who asks during a sync shares one follow-up sync that starts when it ends.
      this.next ??= this.running.then(() => {
        this.next = null;
        return this.request();
      });
      return this.next;
    }
    this.running = this.run().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  async signInGoogle(): Promise<void> {
    this.flag.set(true); // set first: Google may leave the page to sign in and come back
    await (await this.ensureBackend()).signInGoogle();
  }

  async signInEmail(email: string, password: string): Promise<void> {
    await (await this.ensureBackend()).signInEmail(email, password);
  }

  async createAccount(email: string, password: string): Promise<void> {
    await (await this.ensureBackend()).createAccount(email, password);
  }

  async resetPassword(email: string): Promise<void> {
    await (await this.ensureBackend()).resetPassword(email);
  }

  async signOut(): Promise<void> {
    this.flag.set(false);
    if (this.backend) await this.backend.signOut();
    this.user = null;
    this.setStatus({ state: 'off', error: null });
  }

  /** Challenges with friends. Loads Firebase if needed, since opening one doesn't take an account. */
  async challenges(): Promise<ChallengeStore> {
    return (await this.ensureBackend()).challenges;
  }

  /** Deletes the account and everything synced to it. Progress on this device stays. */
  async deleteAccount(): Promise<void> {
    const user = this.user;
    if (!user || !this.backend) return;
    this.user = null; // no new sync can start and write the progress back
    try {
      await this.running;
      await this.backend.deleteAccount();
    } catch (e) {
      this.user = user;
      this.emit();
      throw e;
    }
    this.flag.set(false);
    this.setStatus({ state: 'off', error: null });
  }

  private async ensureBackend(): Promise<Backend> {
    if (this.backend) return this.backend;
    const backend = await this.loadBackend();
    this.backend = backend;
    backend.onAuth((user) => {
      this.user = user;
      if (user) {
        this.flag.set(true);
        void this.request();
      } else {
        this.setStatus({ state: 'off', error: null });
      }
      this.emit();
    });
    return backend;
  }

  private async run(): Promise<void> {
    const user = this.user, backend = this.backend;
    if (!user || !backend) return;
    this.setStatus({ state: 'syncing' });
    try {
      let settings = await this.store.getSettings();
      const deviceId = settings.deviceId ?? crypto.randomUUID();
      const remote = await backend.read(user.uid);
      const local = await this.store.allProgress();
      const merged = mergeItems(local, docItems(remote));
      const own = [...(await this.store.allActivity()).values()];
      const now = new Date();
      await backend.write(user.uid, buildDoc(merged, own, remote, deviceId, now));

      const changed: ItemProgress[] = [];
      for (const [id, p] of merged) if (local.get(id) !== p) changed.push(p);
      if (changed.length) await this.store.putProgressMany(changed);
      await this.store.replaceRemoteActivity(otherDevicesActivity(remote, deviceId));

      settings = await this.store.getSettings();
      await this.store.putSettings({ ...settings, deviceId, lastSync: now.toISOString() });
      this.setStatus({ state: 'ok', lastSync: now.toISOString(), error: null });
    } catch (e) {
      this.setStatus({ state: 'error', error: friendlyError(e) });
    }
  }

  private setStatus(change: Partial<SyncStatus>): void {
    this.status = { ...this.status, ...change };
    this.emit();
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }
}
