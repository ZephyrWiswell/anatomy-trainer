import type { Unit } from '../content/types.ts';
import type { Mode } from '../quiz/match.ts';
import type { StationResult } from '../quiz/practical.ts';
import type { Store } from '../storage/store.ts';
import type { SyncManager } from '../sync/sync.ts';
import type { Viewer } from '../viewer/viewer.ts';
import type { Draft } from './challenges.ts';

export interface StudyOptions {
  unitIds: string[];
  mode: Mode;
  /**
   * `review` (default): what's due plus new items. `missed`: the most-missed items, due or not.
   * `random`: any structures, due or not. `daily`: today's ten, picking up where it was left.
   * `practice`: type over the name shown, without affecting the schedule. `practical`: a mock lab exam.
   * `challenge`: a friend's Daily 10, which leaves the schedule alone.
   */
  kind?: 'review' | 'missed' | 'random' | 'daily' | 'practice' | 'practical' | 'challenge';
  /** Only these items, whether or not they're due. */
  itemIds?: string[];
  /** Mock practical: its name ("Practical 1"), number of stations, and seconds per station (0 for no limit). */
  title?: string;
  stations?: number;
  seconds?: number;
  /** The friend's challenge this round is for. */
  challengeId?: string;
}

export type Screen =
  | { name: 'home' }
  | ({ name: 'study' } & StudyOptions)
  /** Browse the whole body. */
  | { name: 'explore' }
  /** Click the named structure. */
  | { name: 'find'; unitIds: string[]; challenge?: { id: string; itemIds: string[] } }
  /** Put loose bones back in place. */
  | { name: 'build' }
  | { name: 'practical-setup' }
  | { name: 'practical-results'; results: StationResult[]; options: StudyOptions }
  | { name: 'challenges' }
  /** Turns a finished round into a challenge; without `draft`, the one left unfinished. */
  | { name: 'challenge-new'; draft?: Draft }
  | { name: 'challenge'; id: string }
  | { name: 'progress' }
  | { name: 'settings' }
  | { name: 'about' }
  | { name: 'privacy' }
  | { name: 'terms' }
  | { name: 'editor' };

export type Cleanup = () => void;

export interface App {
  units: Unit[];
  store: Store;
  viewer: Viewer | null;
  sync: SyncManager;
  root: HTMLElement;
  go(screen: Screen): void;
}
