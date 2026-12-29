// Tests firestore.rules and the real challenge code against Firebase's local emulator (never the live database).
// Needs Java and firebase-tools:  firebase emulators:exec --project demo-anatomy "node scripts/test-rules.ts"
import { deleteApp, initializeApp } from 'firebase/app';
import {
  collection, collectionGroup, connectFirestoreEmulator, deleteDoc, doc, type Firestore, getDoc, getDocs, getFirestore,
  limit, query, serverTimestamp, setDoc, setLogLevel, Timestamp, updateDoc, writeBatch,
} from 'firebase/firestore';
import type { Challenge } from '../src/sync/challenges.ts';
import { firebaseChallenges } from '../src/sync/firebase.ts';

if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run this through "firebase emulators:exec".');
const [host, port] = process.env.FIRESTORE_EMULATOR_HOST.split(':');
Object.defineProperty(globalThis.navigator, 'onLine', { value: true, configurable: true });
setLogLevel('silent');

const apps: ReturnType<typeof initializeApp>[] = [];
function as(uid: string | null): Firestore {
  const app = initializeApp({ projectId: 'demo-anatomy', apiKey: 'demo' }, uid ?? 'nobody');
  apps.push(app);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, host, Number(port), uid ? { mockUserToken: { sub: uid } } : {});
  return db;
}

let failed = 0;
let count = 0;
const report = (ok: boolean, name: string, why = '') => {
  count += 1;
  if (!ok) failed += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` ${why}`}`);
};
async function allowed(name: string, run: () => Promise<unknown>): Promise<void> {
  try {
    await run();
    report(true, `allowed: ${name}`);
  } catch (e) {
    report(false, `allowed: ${name}`, String(e));
  }
}
async function refused(name: string, run: () => Promise<unknown>): Promise<void> {
  try {
    await run();
    report(false, `refused: ${name}`, 'it went through');
  } catch (e) {
    const { code } = e as { code?: string };
    report(code === 'permission-denied', `refused: ${name}`, String(e));
  }
}

const maker = as('maker');
const friend = as('friend');
const other = as('other');
const nobody = as(null);
const ID = 'A'.repeat(20);
const newId = () => crypto.randomUUID().replaceAll('-', '').slice(0, 20);
const good = () => ({ owner: 'maker', kind: 'daily', itemIds: ['a', 'b', 'c'], mode: 'lenient', seconds: 0, created: serverTimestamp() });
const score = (change = {}) => ({ name: 'Bone Wizard', right: 2, total: 3, at: serverTimestamp(), ...change });
const scoreDoc = (db: Firestore, uid: string, id = ID) => doc(db, 'challenges', id, 'scores', uid);

// Private data
await allowed('own progress write', () => setDoc(doc(maker, 'users/maker/data/progress'), { version: 1 }));
await allowed('own progress read', () => getDoc(doc(maker, 'users/maker/data/progress')));
await refused("someone else's progress read", () => getDoc(doc(friend, 'users/maker/data/progress')));
await refused("someone else's progress write", () => setDoc(doc(friend, 'users/maker/data/progress'), {}));
await refused('signed-out progress read', () => getDoc(doc(nobody, 'users/maker/data/progress')));
await refused("someone else's challenge list", () => getDoc(doc(friend, 'users/maker/data/challenges')));
await refused('any other collection', () => setDoc(doc(maker, 'stuff/x'), {}));

// Making challenges
await refused('signed-out challenge', () => setDoc(doc(nobody, 'challenges', newId()), good()));
await refused('challenge in another name', () => setDoc(doc(friend, 'challenges', newId()), good()));
for (const [name, change] of Object.entries({
  'an extra field': { note: 'hi' }, 'unknown kind': { kind: 'x' }, 'no items': { itemIds: [] }, 'too many items': { itemIds: Array(51).fill('a') },
  'items that are not text': { itemIds: [1, 2] }, 'huge item text': { itemIds: ['x'.repeat(6000)] }, 'items not a list': { itemIds: 'abc' },
  'unknown spelling': { mode: 'x' }, 'negative time': { seconds: -1 }, 'time as text': { seconds: '60' }, 'made-up date': { created: Timestamp.fromMillis(0) },
})) await refused(`challenge with ${name}`, () => setDoc(doc(maker, 'challenges', newId()), { ...good(), ...change }));
await refused('challenge missing a field', () => {
  const { mode: _, ...rest } = good();
  return setDoc(doc(maker, 'challenges', newId()), rest);
});
await refused('short id', () => setDoc(doc(maker, 'challenges', 'short'), good()));
await allowed('good challenge', () => setDoc(doc(maker, 'challenges', ID), good()));
await refused('changing a challenge', () => updateDoc(doc(maker, 'challenges', ID), { mode: 'strict' }));

// Reading
await allowed('signed-out open by link', () => getDoc(doc(nobody, 'challenges', ID)));
await refused('listing challenges', () => getDocs(query(collection(nobody, 'challenges'), limit(5))));
await refused('listing challenges signed in', () => getDocs(query(collection(maker, 'challenges'), limit(5))));

// Scores
await refused('signed-out score', () => setDoc(scoreDoc(nobody, 'nobody'), score()));
await refused("posting as someone else", () => setDoc(scoreDoc(friend, 'other'), score()));
for (const [name, change] of Object.entries({
  'more right than total': { right: 4 }, 'wrong total': { total: 5 }, 'negative right': { right: -1 }, 'fractions': { right: 1.5 }, 'empty name': { name: '' },
  'long name': { name: 'x'.repeat(21) }, 'name not text': { name: 5 }, 'extra field': { email: 'x' }, 'made-up date': { at: Timestamp.fromMillis(0) },
})) await refused(`score with ${name}`, () => setDoc(scoreDoc(friend, 'friend'), score(change)));
await refused('score in a missing challenge', () => setDoc(scoreDoc(friend, 'friend', newId()), score()));
await allowed('good score', () => setDoc(scoreDoc(friend, 'friend'), score()));
await refused('changing a score', () => setDoc(scoreDoc(friend, 'friend'), score({ right: 3 })));
await allowed('signed-out score list', () => getDocs(query(collection(nobody, 'challenges', ID, 'scores'), limit(100))));
await refused('score list without a limit', () => getDocs(collection(nobody, 'challenges', ID, 'scores')));
await refused('scores across challenges', () => getDocs(query(collectionGroup(maker, 'scores'), limit(5))));
await refused("removing another's score", () => deleteDoc(scoreDoc(other, 'friend')));
await refused('signed-out score removal', () => deleteDoc(scoreDoc(nobody, 'friend')));
await allowed('removing own score', () => deleteDoc(scoreDoc(friend, 'friend')));
await setDoc(scoreDoc(friend, 'friend'), score());
await allowed('maker removing a score', () => deleteDoc(scoreDoc(maker, 'friend')));
await refused("deleting another's challenge", () => deleteDoc(doc(friend, 'challenges', ID)));
await allowed('deleting own challenge', () => deleteDoc(doc(maker, 'challenges', ID)));
await refused('sneaking a score into a bad new challenge', () => {
  const id = newId();
  const batch = writeBatch(maker);
  batch.set(doc(maker, 'challenges', id), good());
  batch.set(scoreDoc(maker, 'maker', id), score({ total: 9 }));
  return batch.commit();
});

// The app's own code
const made = firebaseChallenges(maker);
const joined = firebaseChallenges(friend);
const challenge: Challenge = { kind: 'practical', itemIds: ['a', 'b', 'c'], mode: 'strict', seconds: 30 };
let id = '';
const check = (name: string, ok: boolean) => report(ok, `app: ${name}`);
await allowed('app creates', async () => { id = await made.create('maker', challenge, 'M', 2); });
await allowed('app posts', () => joined.post('friend', id, 'F', 3, 3));
const board = await firebaseChallenges(nobody).read(id);
check('signed-out read shows both scores', board?.scores.length === 2 && board.challenge.seconds === 30 && board.scores.every((s) => s.at > 1e12));
check('lists are right', (await made.mine('maker'))[0]?.made === true && (await joined.mine('friend'))[0]?.made === false);
await refused('app posting twice', () => joined.post('friend', id, 'F', 3, 3));
await allowed('app removes own score', () => joined.removeScore('friend', id, 'friend'));
check('it leaves the list', (await joined.mine('friend')).length === 0);
await joined.post('friend', id, 'F', 3, 3);
await allowed('app deletes a challenge', () => made.remove('maker', id));
check('everything is gone', (await made.read(id)) === null && (await made.mine('maker')).length === 0 && !(await getDoc(scoreDoc(friend, 'friend', id)).then((s) => s.exists(), () => false)));
await allowed('app forgets a deleted challenge', () => joined.forget('friend', id));
const kept = await made.create('maker', challenge, 'M', 1);
await joined.post('friend', kept, 'F', 2, 3);
const own = await joined.create('friend', challenge, 'F', 2);
await made.post('maker', own, 'M', 3, 3);
const gone = await made.create('maker', challenge, 'M', 1);
await joined.post('friend', gone, 'F', 2, 3);
await made.remove('maker', gone);
await allowed('app clears an account', () => joined.removeAll('friend'));
check("a cleared account's score and challenge are gone, others' stay", (await made.read(own)) === null
  && (await made.read(kept))?.scores.map((s) => s.uid).join() === 'maker' && !(await getDoc(doc(friend, 'users/friend/data/challenges'))).exists());
check('missing challenge reads as none', (await joined.read(newId())) === null);

console.log(failed ? `${failed} of ${count} FAILED` : `All ${count} checks passed.`);
await Promise.all(apps.map((a) => deleteApp(a)));
process.exit(failed ? 1 : 0);
