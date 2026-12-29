import type { Mode } from '../quiz/match.ts';

export type ChallengeKind = 'daily' | 'find' | 'practical';

/** The questions everyone in a challenge gets, and the conditions they get them under. */
export interface Challenge {
  kind: ChallengeKind;
  itemIds: string[];
  mode: Mode;
  /** Seconds per station in a timed practical; 0 for no limit. */
  seconds: number;
}

export interface Score {
  uid: string;
  name: string;
  right: number;
  total: number;
  /** When it was posted (ms). */
  at: number;
}

export interface Board {
  challenge: Challenge & { owner: string };
  scores: Score[];
}

export interface MyChallenge {
  id: string;
  made: boolean;
  at: number;
}

/** Challenges kept online. The real one is in firebase.ts; its access rules are in firestore.rules. */
export interface ChallengeStore {
  /** Saves a challenge with its maker's score and returns its id. */
  create(uid: string, challenge: Challenge, name: string, right: number): Promise<string>;
  /** Null if it doesn't exist (any more). */
  read(id: string): Promise<Board | null>;
  post(uid: string, id: string, name: string, right: number, total: number): Promise<void>;
  /** Removes `scoreUid`'s score: one's own, or anyone's from a challenge one made. */
  removeScore(uid: string, id: string, scoreUid: string): Promise<void>;
  /** Deletes a challenge one made, with everyone's scores. */
  remove(uid: string, id: string): Promise<void>;
  /** The challenges someone made or joined, newest first. */
  mine(uid: string): Promise<MyChallenge[]>;
  /** Deletes every challenge someone made and every score they posted. */
  removeAll(uid: string): Promise<void>;
  /** Takes a challenge off that list. */
  forget(uid: string, id: string): Promise<void>;
}

export const MAX_ITEMS = 50;
export const MAX_NAME = 20;
export const MAX_SCORES = 100;

/** Checks a challenge read from the server, which anyone signed in can write. Null if it isn't one. */
export function parseChallenge(data: Record<string, unknown>): Board['challenge'] | null {
  const { owner, kind, itemIds, mode, seconds } = data;
  if (typeof owner !== 'string' || (kind !== 'daily' && kind !== 'find' && kind !== 'practical')) return null;
  if (!Array.isArray(itemIds) || itemIds.length === 0 || itemIds.length > MAX_ITEMS || !itemIds.every((i) => typeof i === 'string')) return null;
  if (new Set(itemIds).size !== itemIds.length) return null;
  if ((mode !== 'lenient' && mode !== 'strict') || typeof seconds !== 'number' || !(seconds >= 0)) return null;
  return { owner, kind, itemIds, mode, seconds };
}

/** A nickname with extra spaces removed, cut to what the server accepts. */
export const cleanName = (name: string): string => name.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME).trim();

/** Best score first, earlier first among equals, with equal scores sharing a place. */
export function ranked(scores: Score[]): (Score & { place: number })[] {
  const sorted = [...scores].sort((a, b) => b.right - a.right || a.at - b.at);
  return sorted.map((s) => ({ ...s, place: sorted.findIndex((o) => o.right === s.right) + 1 }));
}

const HASH = /^#challenge-([A-Za-z0-9]{20})$/;
export const challengeHash = (id: string): string => `#challenge-${id}`;
export const challengeFromHash = (hash: string): string | null => HASH.exec(hash)?.[1] ?? null;
