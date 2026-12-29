import type { Unit } from '../content/types.ts';
import type { Mode } from '../quiz/match.ts';
import type { Store } from '../storage/store.ts';
import type { SyncManager } from '../sync/sync.ts';
import type { Viewer } from '../viewer/viewer.ts';

export type Screen =
  | { name: 'home' }
  /** `missed`: practice the most-missed items of these units now, whether or not they're due. */
  | { name: 'study'; unitIds: string[]; mode: Mode; missed?: boolean }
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
