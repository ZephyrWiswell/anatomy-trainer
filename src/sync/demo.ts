// A stand-in for Firebase that keeps everything in this browser: used by tests, and by `npx vite --mode demo`.
import type { Board, ChallengeStore, MyChallenge } from './challenges.ts';
import type { RemoteDoc } from './merge.ts';
import type { AuthUser, Backend } from './sync.ts';

interface Data {
  boards: Record<string, Board>;
  lists: Record<string, Record<string, MyChallenge>>;
  progress: Record<string, RemoteDoc>;
}

export function demoChallenges(data: Pick<Data, 'boards' | 'lists'> = { boards: {}, lists: {} }, save = () => {}): ChallengeStore {
  const list = (uid: string, id: string, made: boolean) => ((data.lists[uid] ??= {})[id] = { id, made, at: Date.now() });
  const refuse = () => Object.assign(new Error('refused'), { code: 'permission-denied' });
  const store: ChallengeStore = {
    async create(uid, challenge, name, right) {
      const id = Array.from({ length: 20 }, () => Math.floor(Math.random() * 36).toString(36)).join('');
      data.boards[id] = { challenge: { ...challenge, owner: uid }, scores: [{ uid, name, right, total: challenge.itemIds.length, at: Date.now() }] };
      list(uid, id, true);
      save();
      return id;
    },
    async read(id) {
      return data.boards[id] ? structuredClone(data.boards[id]) : null;
    },
    async post(uid, id, name, right, total) {
      const board = data.boards[id];
      if (!board || board.scores.some((s) => s.uid === uid)) throw refuse();
      board.scores.push({ uid, name, right, total, at: Date.now() });
      list(uid, id, board.challenge.owner === uid);
      save();
    },
    async removeScore(uid, id, scoreUid) {
      const board = data.boards[id];
      if (uid !== scoreUid && board?.challenge.owner !== uid) throw refuse();
      if (board) board.scores = board.scores.filter((s) => s.uid !== scoreUid);
      if (uid === scoreUid && board?.challenge.owner !== uid) delete data.lists[uid]?.[id];
      save();
    },
    async remove(uid, id) {
      if (data.boards[id]?.challenge.owner !== uid) throw refuse();
      delete data.boards[id];
      delete data.lists[uid]?.[id];
      save();
    },
    async mine(uid) {
      return Object.values(data.lists[uid] ?? {}).sort((a, b) => b.at - a.at);
    },
    async forget(uid, id) {
      delete data.lists[uid]?.[id];
      save();
    },
    async removeAll(uid) {
      for (const { id } of await store.mine(uid)) {
        if (data.boards[id]?.challenge.owner === uid) await store.remove(uid, id);
        else await store.removeScore(uid, id, uid);
      }
    },
  };
  return store;
}

export function createDemoBackend(): Backend {
  const KEY = 'demo-backend';
  const data = JSON.parse(localStorage.getItem(KEY) ?? '{"boards":{},"lists":{},"progress":{}}') as Data;
  const save = () => localStorage.setItem(KEY, JSON.stringify(data));
  let tell: (user: AuthUser | null) => void = () => {};
  const signIn = async (email: string) => {
    localStorage.setItem(`${KEY}-user`, email);
    tell({ uid: `u-${email}`, email });
  };
  return {
    challenges: demoChallenges(data, save),
    async read(uid) { return data.progress[uid] ?? null; },
    async write(uid, doc) {
      data.progress[uid] = doc;
      save();
    },
    onAuth(cb) {
      tell = cb;
      const email = localStorage.getItem(`${KEY}-user`);
      cb(email ? { uid: `u-${email}`, email } : null);
    },
    signInGoogle: () => signIn('google@example.com'),
    signInEmail: signIn,
    createAccount: signIn,
    async resetPassword() {},
    async signOut() {
      localStorage.removeItem(`${KEY}-user`);
      tell(null);
    },
    async deleteAccount() {
      const email = localStorage.getItem(`${KEY}-user`);
      if (email) await this.challenges.removeAll(`u-${email}`);
      localStorage.removeItem(`${KEY}-user`);
      tell(null);
    },
  };
}
