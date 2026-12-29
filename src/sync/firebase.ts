// The only file that imports Firebase. main.ts loads it with import() so people who never sign in don't download it.
import { initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  deleteUser,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  type Firestore,
  getDoc,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
  type Timestamp,
  writeBatch,
} from 'firebase/firestore';
import { MAX_SCORES, parseChallenge, type ChallengeStore, type MyChallenge, type Score } from './challenges.ts';
import type { RemoteDoc } from './merge.ts';
import type { Backend } from './sync.ts';

// Web config for the app's Firebase project. Not a secret: the Firestore rules decide who can read what.
const config = {
  apiKey: 'AIzaSyCSvfSbENGkVG5hpah7QenYn93MLzbuhI4',
  authDomain: 'anatomy-trainer-b9567.firebaseapp.com',
  projectId: 'anatomy-trainer-b9567',
  storageBucket: 'anatomy-trainer-b9567.firebasestorage.app',
  messagingSenderId: '40617619019',
  appId: '1:40617619019:web:0162af8f5d009b70c1a7ce',
};

// Firebase only deletes an account soon after sign-in (about 5 minutes); this stays inside that.
const RECENT_SIGN_IN_MS = 4 * 60_000;

/** Saving waits forever without a connection, so say so instead. */
function needConnection(): void {
  if (!navigator.onLine) throw Object.assign(new Error('offline'), { code: 'auth/network-request-failed' });
}

/**
 * challenges/{id} holds the questions, challenges/{id}/scores/{uid} one score per person, and
 * users/{uid}/data/challenges the ones that person made or joined. firestore.rules says who can do what.
 */
export function firebaseChallenges(db: Firestore): ChallengeStore {
  const challengeDoc = (id: string) => doc(db, 'challenges', id);
  const scores = (id: string) => collection(db, 'challenges', id, 'scores');
  const listDoc = (uid: string) => doc(db, 'users', uid, 'data', 'challenges');
  const listed = (id: string, made: boolean) => ({ [id]: { made, at: Date.now() } });
  const store: ChallengeStore = {
    async create(uid, challenge, name, right) {
      needConnection();
      const { kind, itemIds, mode, seconds } = challenge;
      const ref = doc(collection(db, 'challenges'));
      const batch = writeBatch(db);
      batch.set(ref, { owner: uid, kind, itemIds, mode, seconds, created: serverTimestamp() });
      batch.set(doc(scores(ref.id), uid), { name, right, total: itemIds.length, at: serverTimestamp() });
      batch.set(listDoc(uid), listed(ref.id, true), { merge: true });
      await batch.commit();
      return ref.id;
    },
    async read(id) {
      const snap = await getDoc(challengeDoc(id));
      const challenge = snap.exists() ? parseChallenge(snap.data()) : null;
      if (!challenge) return null;
      const found = await getDocs(query(scores(id), limit(MAX_SCORES)));
      return {
        challenge,
        scores: found.docs.map((d): Score => {
          const s = d.data() as { name: string; right: number; total: number; at: Timestamp | null };
          return { uid: d.id, name: s.name, right: s.right, total: s.total, at: s.at?.toMillis() ?? Date.now() };
        }),
      };
    },
    async post(uid, id, name, right, total) {
      needConnection();
      const made = (await getDoc(challengeDoc(id))).data()?.owner === uid;
      const batch = writeBatch(db);
      batch.set(doc(scores(id), uid), { name, right, total, at: serverTimestamp() });
      batch.set(listDoc(uid), listed(id, made), { merge: true });
      await batch.commit();
    },
    async removeScore(uid, id, scoreUid) {
      needConnection();
      const made = (await getDoc(challengeDoc(id))).data()?.owner === uid;
      const batch = writeBatch(db);
      batch.delete(doc(scores(id), scoreUid));
      if (uid === scoreUid && !made) batch.set(listDoc(uid), { [id]: deleteField() }, { merge: true });
      await batch.commit();
    },
    async remove(uid, id) {
      needConnection();
      // Scores first: once the challenge is gone, nobody but the players could remove them.
      for (;;) {
        const found = await getDocs(query(scores(id), limit(MAX_SCORES)));
        if (found.empty) break;
        const batch = writeBatch(db);
        for (const d of found.docs) batch.delete(d.ref);
        await batch.commit();
      }
      const batch = writeBatch(db);
      batch.delete(challengeDoc(id));
      batch.set(listDoc(uid), { [id]: deleteField() }, { merge: true });
      await batch.commit();
    },
    async mine(uid) {
      const list = ((await getDoc(listDoc(uid))).data() ?? {}) as Record<string, Omit<MyChallenge, 'id'>>;
      return Object.entries(list).map(([id, entry]) => ({ id, ...entry })).sort((a, b) => b.at - a.at);
    },
    async forget(uid, id) {
      needConnection();
      await setDoc(listDoc(uid), { [id]: deleteField() }, { merge: true });
    },
    async removeAll(uid) {
      for (const { id } of await store.mine(uid)) {
        const owner = (await getDoc(challengeDoc(id))).data()?.owner;
        if (owner === uid) await store.remove(uid, id);
        else if (owner !== undefined) await store.removeScore(uid, id, uid);
      }
      await deleteDoc(listDoc(uid));
    },
  };
  return store;
}

export function createFirebaseBackend(): Backend {
  const app = initializeApp(config);
  const auth = getAuth(app);
  const db = getFirestore(app);
  const progressDoc = (uid: string) => doc(db, 'users', uid, 'data', 'progress');
  const challenges = firebaseChallenges(db);
  // Finishes a Google sign-in that went through a full-page redirect (used when popups are blocked).
  getRedirectResult(auth).catch(() => {});

  return {
    challenges,
    async read(uid) {
      const snap = await getDoc(progressDoc(uid));
      return snap.exists() ? (snap.data() as RemoteDoc) : null;
    },
    async write(uid, data) {
      await setDoc(progressDoc(uid), data);
    },
    onAuth(cb) {
      onAuthStateChanged(auth, (u) => cb(u ? { uid: u.uid, email: u.email } : null));
    },
    async signInGoogle() {
      const provider = new GoogleAuthProvider();
      try {
        await signInWithPopup(auth, provider);
      } catch (e) {
        const code = (e as { code?: string }).code;
        if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
          await signInWithRedirect(auth, provider);
          return;
        }
        throw e;
      }
    },
    async signInEmail(email, password) {
      await signInWithEmailAndPassword(auth, email, password);
    },
    async createAccount(email, password) {
      await createUserWithEmailAndPassword(auth, email, password);
    },
    async resetPassword(email) {
      await sendPasswordResetEmail(auth, email);
    },
    async signOut() {
      await signOut(auth);
    },
    async deleteAccount() {
      const user = auth.currentUser;
      if (!user) throw new Error('Sign in first.');
      // Checked before anything is deleted, so a refusal can't leave an account with its progress already gone.
      const signedInAt = Date.parse(user.metadata.lastSignInTime ?? '');
      if (!(Date.now() - signedInAt < RECENT_SIGN_IN_MS)) throw Object.assign(new Error('Sign in again first.'), { code: 'auth/requires-recent-login' });
      await challenges.removeAll(user.uid);
      await deleteDoc(progressDoc(user.uid));
      await deleteUser(user);
    },
  };
}
