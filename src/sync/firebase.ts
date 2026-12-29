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
import { deleteDoc, doc, getDoc, getFirestore, setDoc } from 'firebase/firestore';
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

export function createFirebaseBackend(): Backend {
  const app = initializeApp(config);
  const auth = getAuth(app);
  const db = getFirestore(app);
  const progressDoc = (uid: string) => doc(db, 'users', uid, 'data', 'progress');
  // Finishes a Google sign-in that went through a full-page redirect (used when popups are blocked).
  getRedirectResult(auth).catch(() => {});

  return {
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
      await deleteDoc(progressDoc(user.uid));
      await deleteUser(user);
    },
  };
}
