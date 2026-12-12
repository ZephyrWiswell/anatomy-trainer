import type { Unit } from '../content/types.ts';
import type { Mode } from '../quiz/match.ts';
import type { Store } from '../storage/store.ts';
import type { SyncManager } from '../sync/sync.ts';
import type { Viewer } from '../viewer/viewer.ts';

export type Screen =
  | { name: 'home' }
  | { name: 'study'; unitIds: string[]; mode: Mode }
  | { name: 'progress' }
  | { name: 'settings' }
  | { name: 'about' }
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
