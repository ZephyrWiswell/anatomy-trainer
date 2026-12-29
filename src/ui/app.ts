import type { Unit } from '../content/types.ts';
import type { Mode } from '../quiz/match.ts';
import type { StationResult } from '../quiz/practical.ts';
import type { Store } from '../storage/store.ts';
import type { SyncManager } from '../sync/sync.ts';
import type { Viewer } from '../viewer/viewer.ts';

export interface StudyOptions {
  unitIds: string[];
  mode: Mode;
  /**
   * `review` (default): what's due plus new items. `missed`: the most-missed items, due or not.
   * `daily`: today's ten, picking up where it was left.
   * `practice`: type over the name shown, without affecting the schedule. `practical`: a mock lab exam.
   */
  kind?: 'review' | 'missed' | 'daily' | 'practice' | 'practical';
  /** Only these items, whether or not they're due. */
  itemIds?: string[];
  /** Mock practical: its name ("Practical 1"), number of stations, and seconds per station (0 for no limit). */
  title?: string;
  stations?: number;
  seconds?: number;
}

export type Screen =
  | { name: 'home' }
  | ({ name: 'study' } & StudyOptions)
  /** Browse the whole body. */
  | { name: 'explore' }
  /** Click the named structure. */
  | { name: 'find'; unitIds: string[] }
  | { name: 'practical-setup' }
  | { name: 'practical-results'; results: StationResult[]; options: StudyOptions }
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
