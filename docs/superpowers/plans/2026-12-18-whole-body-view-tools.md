# Whole-body view tools — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a spread slider, tap-to-name and movable pieces to the whole-body (locator) view, as specified in `docs/superpowers/specs/2026-12-18-spread-slider-design.md`.

**Architecture:** Three small pure modules (`explode.ts`, `labels.ts`, and `pieceDrag.ts`, which pairs pure math with a pointer-gesture class) hold the logic and are unit tested. `Locator` places every mesh by writing its matrix directly: rest world matrix, then piece rotation about its center, then spread offset plus manual offset. That stays correct whatever the glTF hierarchy is, because meshes are leaves (`splitNestedMeshes` guarantees no mesh has children). `study.ts` adds the slider, the name label with its Move/Spin toggle, and the Reset button.

**Tech Stack:** TypeScript 5.9, three.js 0.187, Vite 8, Vitest 5, Node 24.

## Global Constraints

- Only the whole-body view changes. The big study view (`Viewer` main scene) must behave exactly as before.
- Spread: `SPREAD_GAP = 0.04`, `SPREAD_SCALE = 0.5`, offset `t · (GAP · bodyHeight · d̂ + SCALE · d)`, zero-length fallback direction `(0, 1, 0)`.
- Slider value saved in `localStorage` key `anatomy-trainer.body-spread`, default 0, invalid → 0.
- Tap threshold: under 6 CSS px of movement.
- Selection color `SELECT_COLOR = 0xd23cd2`.
- Quizzed label text: `? — that's the one you're naming`. Mirror label text: `? — hidden until you answer`.
- Branch `feature/spread-slider`. Never commit to `main`. Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- A local "Fact-Forcing Gate" hook asks for facts (callers, no duplicate, data touched, the user's instruction) before the first Bash command, new files and edits. State them and retry.

---

### Task 1: Spread math (`explode.ts`)

**Files:**
- Create: `src/viewer/explode.ts`
- Test: `src/viewer/explode.test.ts`

**Interfaces:**
- Produces: `SPREAD_GAP: number`, `SPREAD_SCALE: number`, `spreadOffset(center: THREE.Vector3, focus: THREE.Vector3, t: number, bodyHeight: number): THREE.Vector3` (a new vector, world space).

- [ ] **Step 1: Write the failing test** — `src/viewer/explode.test.ts`:

```ts
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SPREAD_GAP, SPREAD_SCALE, spreadOffset } from './explode.ts';

const focus = new THREE.Vector3(0, 1, 0);

describe('spreadOffset', () => {
  it('is zero when the slider is at Together', () => {
    expect(spreadOffset(new THREE.Vector3(1, 2, 3), focus, 0, 1.7).length()).toBe(0);
  });

  it('points away from the focus', () => {
    const center = new THREE.Vector3(0.3, 1, 0);
    const offset = spreadOffset(center, focus, 1, 1.7);
    expect(offset.x).toBeGreaterThan(0);
    expect(Math.abs(offset.y)).toBeLessThan(1e-9);
  });

  it('is the fixed gap plus the proportional spread', () => {
    const offset = spreadOffset(new THREE.Vector3(0.2, 1, 0), focus, 1, 2);
    expect(offset.x).toBeCloseTo(SPREAD_GAP * 2 + SPREAD_SCALE * 0.2);
  });

  it('grows with the slider and with distance', () => {
    const near = new THREE.Vector3(0.1, 1, 0);
    const far = new THREE.Vector3(0.5, 1, 0);
    expect(spreadOffset(near, focus, 0.5, 1.7).length()).toBeLessThan(spreadOffset(near, focus, 1, 1.7).length());
    expect(spreadOffset(near, focus, 1, 1.7).length()).toBeLessThan(spreadOffset(far, focus, 1, 1.7).length());
  });

  it('pushes a piece at the focus straight up instead of failing', () => {
    const offset = spreadOffset(focus.clone(), focus, 1, 2);
    expect(Number.isFinite(offset.y)).toBe(true);
    expect(offset.y).toBeCloseTo(SPREAD_GAP * 2);
  });
});
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npx vitest run src/viewer/explode.test.ts`
Expected: FAIL, cannot resolve `./explode.ts`.

- [ ] **Step 3: Implement** — `src/viewer/explode.ts`:

```ts
import * as THREE from 'three';

/** Fixed gap, as a share of body height: touching neighbours separate as soon as the slider moves. */
export const SPREAD_GAP = 0.04;
/** Proportional spread: at full spread the body is about 1.5× its size around the focus. */
export const SPREAD_SCALE = 0.5;
const UP = new THREE.Vector3(0, 1, 0);

/**
 * How far to move a piece whose resting center is `center` when the body is spread by `t` (0–1)
 * around `focus`, the highlighted structure's center. World space.
 */
export function spreadOffset(center: THREE.Vector3, focus: THREE.Vector3, t: number, bodyHeight: number): THREE.Vector3 {
  const away = new THREE.Vector3().subVectors(center, focus);
  const length = away.length();
  const direction = length > 1e-9 ? away.clone().divideScalar(length) : UP.clone();
  return away.multiplyScalar(SPREAD_SCALE * t).addScaledVector(direction, SPREAD_GAP * bodyHeight * t);
}
```

- [ ] **Step 4: Run the tests**

Run: `npx vitest run src/viewer/explode.test.ts`
Expected: 5 passed.

- [ ] **Step 5: Commit**

```bash
git add src/viewer/explode.ts src/viewer/explode.test.ts
git commit -m "Add the spread math for the whole-body view

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Piece names (`labels.ts`)

**Files:**
- Create: `src/viewer/labels.ts`
- Test: `src/viewer/labels.test.ts`

**Interfaces:**
- Consumes: `Unit`, `targetNodes` from `src/content/types.ts`.
- Produces:
  - `QUIZZED_LABEL = "? — that's the one you're naming"`, `HIDDEN_LABEL = '? — hidden until you answer'`
  - `cleanName(zaName: string): string`
  - `mirrorName(zaName: string): string | null`
  - `pieceKey(model: string, node: string): string` → `` `${model}/${node}` ``
  - `buildNameIndex(units: Unit[]): Map<string, string>` keyed by `pieceKey`
  - `displayName(index: Map<string, string>, model: string, node: string): string`
  - `hiddenNodes(nodes: string[]): Set<string>` (node names, not keys)

- [ ] **Step 1: Write the failing test** — `src/viewer/labels.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import type { Unit } from '../content/types.ts';
import { buildNameIndex, cleanName, displayName, hiddenNodes, mirrorName, pieceKey } from './labels.ts';

describe('cleanName', () => {
  it('turns the side suffix into a word', () => {
    expect(cleanName('Rectus femoris muscle.l')).toBe('Left rectus femoris muscle');
    expect(cleanName('Calcaneal tendon.r')).toBe('Right calcaneal tendon');
  });
  it('keeps abbreviations capitalized', () => {
    expect(cleanName('C3 vertebra.l')).toBe('Left C3 vertebra');
    expect(cleanName('CN VII.r')).toBe('Right CN VII');
  });
  it('drops a .g suffix and leaves unsuffixed names alone', () => {
    expect(cleanName('Sternum.g')).toBe('Sternum');
    expect(cleanName('Sternum')).toBe('Sternum');
  });
});

describe('mirrorName', () => {
  it('swaps sides', () => {
    expect(mirrorName('Femur.l')).toBe('Femur.r');
    expect(mirrorName('Femur.r')).toBe('Femur.l');
  });
  it('has no mirror for unsided pieces', () => {
    expect(mirrorName('Sternum')).toBeNull();
    expect(mirrorName('Sternum.g')).toBeNull();
  });
});

const unit = (id: string, order: number, model: string, items: Unit['items']): Unit => ({ id, title: id, order, model, items });

describe('buildNameIndex', () => {
  const units = [
    unit('b', 2, 'muscular', [
      { id: 'delt-r', answer: 'Right deltoid', side: 'right', aliases: [], target: { kind: 'mesh', node: 'Deltoid.r', parts: ['Deltoid part 2.r'] } },
    ]),
    unit('a', 1, 'skeletal', [
      { id: 'femur-l', answer: 'Left femur', side: 'left', aliases: [], target: { kind: 'mesh', node: 'Femur.l' } },
      { id: 'femur-l-2', answer: 'Thigh bone', aliases: [], target: { kind: 'mesh', node: 'Femur.l' } },
      { id: 'gt', answer: 'Greater trochanter', aliases: [], target: { kind: 'landmark', node: 'Femur.r', point: [0, 0, 0], radius: 1 } },
    ]),
  ];
  const index = buildNameIndex(units);

  it('uses the course answer, side included', () => {
    expect(index.get(pieceKey('skeletal', 'Femur.l'))).toBe('Left femur');
  });
  it('covers every part of a multi-piece structure', () => {
    expect(index.get(pieceKey('muscular', 'Deltoid part 2.r'))).toBe('Right deltoid');
  });
  it('keeps the first item in unit order when two claim a piece', () => {
    expect(index.get(pieceKey('skeletal', 'Femur.l'))).toBe('Left femur');
  });
  it('ignores landmark targets', () => {
    expect(index.has(pieceKey('skeletal', 'Femur.r'))).toBe(false);
  });
  it('falls back to the cleaned model name', () => {
    expect(displayName(index, 'skeletal', 'Femur.r')).toBe('Right femur');
    expect(displayName(index, 'skeletal', 'Femur.l')).toBe('Left femur');
  });
});

describe('hiddenNodes', () => {
  it('hides the target and its mirror', () => {
    expect(hiddenNodes(['Deltoid.r', 'Deltoid part 2.r'])).toEqual(new Set(['Deltoid.r', 'Deltoid.l', 'Deltoid part 2.r', 'Deltoid part 2.l']));
    expect(hiddenNodes(['Sternum'])).toEqual(new Set(['Sternum']));
  });
});
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npx vitest run src/viewer/labels.test.ts`
Expected: FAIL, cannot resolve `./labels.ts`.

- [ ] **Step 3: Implement** — `src/viewer/labels.ts`:

```ts
import { targetNodes, type Unit } from '../content/types.ts';

export const QUIZZED_LABEL = "? — that's the one you're naming";
export const HIDDEN_LABEL = '? — hidden until you answer';

const SUFFIX = /\.(l|r|g)$/;

/** Z-Anatomy's piece name as a reader would say it: "Rectus femoris muscle.l" → "Left rectus femoris muscle". */
export function cleanName(zaName: string): string {
  const match = SUFFIX.exec(zaName);
  if (!match) return zaName;
  const base = zaName.slice(0, -2);
  if (match[1] === 'g') return base;
  const second = base.charAt(1);
  const keepCase = /[A-Z0-9]/.test(second); // "C3", "CN": abbreviations keep their capital
  const rest = keepCase ? base : base.charAt(0).toLowerCase() + base.slice(1);
  return `${match[1] === 'l' ? 'Left' : 'Right'} ${rest}`;
}

/** The same piece on the other side ("Femur.l" ↔ "Femur.r"), or null for an unsided piece. */
export function mirrorName(zaName: string): string | null {
  if (zaName.endsWith('.l')) return `${zaName.slice(0, -2)}.r`;
  if (zaName.endsWith('.r')) return `${zaName.slice(0, -2)}.l`;
  return null;
}

export function pieceKey(model: string, node: string): string {
  return `${model}/${node}`;
}

/** The course's name for every model piece that some mesh item points at (first item in unit order wins). */
export function buildNameIndex(units: Unit[]): Map<string, string> {
  const index = new Map<string, string>();
  for (const unit of [...units].sort((a, b) => a.order - b.order)) {
    for (const item of unit.items) {
      if (item.target.kind !== 'mesh') continue;
      for (const node of targetNodes(item.target)) {
        const key = pieceKey(unit.model, node);
        if (!index.has(key)) index.set(key, item.answer);
      }
    }
  }
  return index;
}

export function displayName(index: Map<string, string>, model: string, node: string): string {
  return index.get(pieceKey(model, node)) ?? cleanName(node);
}

/** Pieces whose names would give the answer away: the quizzed structure and the same structure on the other side. */
export function hiddenNodes(nodes: string[]): Set<string> {
  const hidden = new Set<string>();
  for (const node of nodes) {
    hidden.add(node);
    const mirror = mirrorName(node);
    if (mirror) hidden.add(mirror);
  }
  return hidden;
}
```

- [ ] **Step 4: Run the tests**

Run: `npx vitest run src/viewer/labels.test.ts`
Expected: all passed.

- [ ] **Step 5: Commit**

```bash
git add src/viewer/labels.ts src/viewer/labels.test.ts
git commit -m "Add piece naming for the whole-body view

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Gestures (`pieceDrag.ts`)

**Files:**
- Create: `src/viewer/pieceDrag.ts`
- Test: `src/viewer/pieceDrag.test.ts`

**Interfaces:**
- Produces:
  - `TAP_SLOP_PX = 6`, `isTap(dx: number, dy: number): boolean`
  - `spinAngles(dx: number, dy: number, viewWidth: number): { yaw: number; pitch: number }` (radians, one full turn per view width)
  - `slideAmounts(dx: number, dy: number, viewHeight: number, fovDeg: number, depth: number): { right: number; up: number }` (world units along camera right/up)
  - `type DragMode = 'move' | 'spin'`
  - `interface PieceDragHost { canDrag(x: number, y: number): boolean; tap(x: number, y: number): void; slide(dx: number, dy: number): void; spin(dx: number, dy: number): void }`. Coordinates are client px; deltas are px.
  - `class PieceDrag { mode: DragMode; constructor(container: HTMLElement, surface: HTMLElement, host: PieceDragHost); dispose(): void }`

- [ ] **Step 1: Write the failing test** — `src/viewer/pieceDrag.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { isTap, slideAmounts, spinAngles, TAP_SLOP_PX } from './pieceDrag.ts';

describe('isTap', () => {
  it('counts tiny movements as a tap and larger ones as a drag', () => {
    expect(isTap(0, 0)).toBe(true);
    expect(isTap(3, 4)).toBe(true); // 5 px
    expect(isTap(TAP_SLOP_PX, 0)).toBe(false);
    expect(isTap(5, 5)).toBe(false); // ~7 px
  });
});

describe('spinAngles', () => {
  it('turns once per view width', () => {
    expect(spinAngles(400, 0, 400).yaw).toBeCloseTo(2 * Math.PI);
    expect(spinAngles(0, 100, 400).pitch).toBeCloseTo(Math.PI / 2);
  });
});

describe('slideAmounts', () => {
  it('keeps the piece under the pointer', () => {
    // 90° vertical field of view at depth 1: the view is 2 world units tall.
    const { right, up } = slideAmounts(50, 50, 100, 90, 1);
    expect(right).toBeCloseTo(1);
    expect(up).toBeCloseTo(-1); // screen y grows downward
  });
});
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npx vitest run src/viewer/pieceDrag.test.ts`
Expected: FAIL, cannot resolve `./pieceDrag.ts`.

- [ ] **Step 3: Implement** — `src/viewer/pieceDrag.ts`:

```ts
export const TAP_SLOP_PX = 6;

export function isTap(dx: number, dy: number): boolean {
  return Math.hypot(dx, dy) < TAP_SLOP_PX;
}

/** Trackball spin: dragging across the whole view turns the piece once. */
export function spinAngles(dx: number, dy: number, viewWidth: number): { yaw: number; pitch: number } {
  const perPx = (2 * Math.PI) / Math.max(1, viewWidth);
  return { yaw: dx * perPx, pitch: dy * perPx };
}

/** World distance along the camera's right/up axes that keeps a piece at `depth` under the pointer. */
export function slideAmounts(dx: number, dy: number, viewHeight: number, fovDeg: number, depth: number): { right: number; up: number } {
  const perPx = (2 * depth * Math.tan((fovDeg * Math.PI) / 360)) / Math.max(1, viewHeight);
  return { right: dx * perPx, up: -dy * perPx };
}

export type DragMode = 'move' | 'spin';

export interface PieceDragHost {
  /** True when a drag starting here should move the selected piece rather than turn the view. */
  canDrag(x: number, y: number): boolean;
  tap(x: number, y: number): void;
  slide(dx: number, dy: number): void;
  spin(dx: number, dy: number): void;
}

/**
 * Pointer handling for the whole-body view. Listens on the container in the capture phase, so it sees
 * presses before OrbitControls on the canvas does: a press on the selected piece is kept from reaching
 * OrbitControls (the view doesn't turn), every other press passes through untouched. Taps are
 * recognised either way. A right-button drag always spins.
 */
export class PieceDrag {
  mode: DragMode = 'move';
  private readonly pointers = new Set<number>();
  private tapStart: { x: number; y: number } | null = null;
  private drag: { id: number; x: number; y: number; mode: DragMode } | null = null;

  constructor(
    private readonly container: HTMLElement,
    private readonly surface: HTMLElement,
    private readonly host: PieceDragHost,
  ) {
    container.addEventListener('pointerdown', this.onDown, true);
    container.addEventListener('pointermove', this.onMove, true);
    container.addEventListener('pointerup', this.onUp, true);
    container.addEventListener('pointercancel', this.onUp, true);
    surface.addEventListener('contextmenu', this.onContextMenu);
  }

  dispose(): void {
    this.container.removeEventListener('pointerdown', this.onDown, true);
    this.container.removeEventListener('pointermove', this.onMove, true);
    this.container.removeEventListener('pointerup', this.onUp, true);
    this.container.removeEventListener('pointercancel', this.onUp, true);
    this.surface.removeEventListener('contextmenu', this.onContextMenu);
  }

  private readonly onContextMenu = (e: Event) => e.preventDefault();

  private readonly onDown = (e: PointerEvent) => {
    if (e.target !== this.surface) return; // the name label and buttons work as normal
    this.pointers.add(e.pointerId);
    if (this.pointers.size > 1) {
      this.tapStart = null; // a pinch is never a tap
      return;
    }
    this.tapStart = e.button === 0 ? { x: e.clientX, y: e.clientY } : null;
    const spin = e.button === 2;
    if ((e.button === 0 || spin) && this.host.canDrag(e.clientX, e.clientY)) {
      e.stopPropagation();
      e.preventDefault();
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, mode: spin ? 'spin' : this.mode };
      this.container.setPointerCapture(e.pointerId);
    }
  };

  private readonly onMove = (e: PointerEvent) => {
    const drag = this.drag;
    if (!drag || drag.id !== e.pointerId) return;
    e.stopPropagation();
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    drag.x = e.clientX;
    drag.y = e.clientY;
    if (drag.mode === 'spin') this.host.spin(dx, dy);
    else this.host.slide(dx, dy);
  };

  private readonly onUp = (e: PointerEvent) => {
    if (!this.pointers.has(e.pointerId)) return;
    const start = this.tapStart;
    const tap = e.type === 'pointerup' && this.pointers.size === 1 && start !== null && isTap(e.clientX - start.x, e.clientY - start.y);
    this.pointers.delete(e.pointerId);
    if (this.pointers.size === 0) this.tapStart = null;
    if (this.drag?.id === e.pointerId) {
      e.stopPropagation();
      if (this.container.hasPointerCapture(e.pointerId)) this.container.releasePointerCapture(e.pointerId);
      this.drag = null;
    }
    if (tap) this.host.tap(e.clientX, e.clientY);
  };
}
```

- [ ] **Step 4: Run the tests and type check**

Run: `npx vitest run src/viewer/pieceDrag.test.ts && npx tsc --noEmit`
Expected: tests pass, no type errors.

- [ ] **Step 5: Commit**

```bash
git add src/viewer/pieceDrag.ts src/viewer/pieceDrag.test.ts
git commit -m "Add tap / slide / spin gesture handling for the whole-body view

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Spread slider working end to end

**Files:**
- Modify: `src/viewer/locator.ts` (imports, helper, fields, `add`, `show`, `frame`, new `setSpread`/`applySpread`/`placeMesh`)
- Modify: `src/viewer/viewer.ts` (`spread` field, `mount`, new `setSpread`, new `body` getter)
- Modify: `src/ui/study.ts` (new `setupSpread`, called next to `setupLayers`)
- Modify: `src/styles.css` (after the `.layer-vessels[aria-pressed='true']` rule)

**Interfaces:**
- Consumes: `spreadOffset`, `SPREAD_GAP`, `SPREAD_SCALE` (Task 1); `pieceKey` (Task 2).
- Produces: `Locator.setSpread(t: number): void`; `Viewer.setSpread(t: number): void`; `Viewer.body: Locator | null` (getter). Mesh `userData` fields `restWorld: THREE.Matrix4`, `parentInverse: THREE.Matrix4`, `pieceCenter: THREE.Vector3`, `pieceKey: string`, `locatorModel: string`; Tasks 5 and 6 rely on these. Module helper `namedOwner(obj)`. `Locator.applySpread()` (private) is the single place that positions meshes; Task 6 extends it.

- [ ] **Step 1: Locator imports and helper.** In `src/viewer/locator.ts` replace the import line for `./nodes.ts` with:

```ts
import { SPREAD_GAP, SPREAD_SCALE, spreadOffset } from './explode.ts';
import { pieceKey } from './labels.ts';
import { indexNodes, meshesBox, nodeName, ownMeshes, VIEW_FRONT } from './nodes.ts';
```

Add a module-level helper below the constants:

```ts
/** The nearest object at or above `obj` that carries a Z-Anatomy name: the piece a mesh belongs to. */
function namedOwner(obj: THREE.Object3D): THREE.Object3D | null {
  let o: THREE.Object3D | null = obj;
  while (o && nodeName(o) === undefined) o = o.parent;
  return o;
}
```

- [ ] **Step 2: Locator field.** Add to the `Locator` class fields:

```ts
  private spread = 0;
```

- [ ] **Step 3: Record rest placement in `add`.** Replace the body of `add` up to and including `root.updateMatrixWorld(true);` with:

```ts
    const root = source.clone(true);
    root.updateMatrixWorld(true);
    const meshes: THREE.Mesh[] = [];
    const byPiece = new Map<string, THREE.Mesh[]>();
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      // The viewer's prepared material carries the system color; keep the color, use a faded material.
      const color = (mesh.material as THREE.MeshStandardMaterial).color?.getHex() ?? 0xe9dfc9;
      mesh.userData.locatorColor = color;
      mesh.material = this.fadedFor(mesh);
      // Meshes are leaves (splitNestedMeshes), so each one is placed by writing its matrix directly.
      mesh.matrixAutoUpdate = false;
      mesh.userData.restWorld = mesh.matrixWorld.clone();
      mesh.userData.parentInverse = mesh.parent!.matrixWorld.clone().invert();
      mesh.userData.locatorModel = model;
      const owner = namedOwner(mesh);
      const key = owner ? pieceKey(model, nodeName(owner)!) : `${model}/#${mesh.uuid}`;
      mesh.userData.pieceKey = key;
      const group = byPiece.get(key) ?? [];
      group.push(mesh);
      byPiece.set(key, group);
      meshes.push(mesh);
    });
    // Every mesh of a piece spreads by the piece's center, so split pieces never come apart.
    for (const group of byPiece.values()) {
      const center = meshesBox(group).getCenter(new THREE.Vector3());
      for (const mesh of group) mesh.userData.pieceCenter = center;
    }
```

Keep the rest of `add` (scene add, models map, framing). At its end, replace the final `this.applyVisibility();` with:

```ts
    this.applyVisibility();
    this.applySpread();
```

- [ ] **Step 4: Spread methods.** Add these methods to `Locator` (after `setModel`):

```ts
  /** How far the body is pulled apart around the highlighted structure, 0 (together) to 1. */
  setSpread(t: number): void {
    this.spread = Math.min(1, Math.max(0, Number.isFinite(t) ? t : 0));
    this.applySpread();
  }

  /** Puts every mesh where it belongs: at rest for the highlighted structure, moved away from it for the rest. */
  private applySpread(): void {
    if (!this.framedBox) return;
    const lit = new Set<THREE.Object3D>(this.highlighted);
    for (const mesh of this.highlighted) this.placeMesh(mesh, new THREE.Vector3());
    const focus = this.highlighted.length > 0 ? meshesBox(this.highlighted).getCenter(new THREE.Vector3()) : this.framedBox.getCenter(new THREE.Vector3());
    const height = this.framedBox.getSize(new THREE.Vector3()).y;
    for (const { meshes } of this.models.values()) {
      for (const mesh of meshes) {
        if (lit.has(mesh)) continue;
        const offset = this.spread > 0 ? spreadOffset(mesh.userData.pieceCenter as THREE.Vector3, focus, this.spread, height) : new THREE.Vector3();
        this.placeMesh(mesh, offset);
      }
    }
  }

  /** world = translate(offset) · rest world. Writes both the local and the world matrix (meshes are leaves). */
  private placeMesh(mesh: THREE.Mesh, offset: THREE.Vector3): void {
    const world = new THREE.Matrix4().makeTranslation(offset.x, offset.y, offset.z).multiply(mesh.userData.restWorld as THREE.Matrix4);
    mesh.matrix.multiplyMatrices(mesh.userData.parentInverse as THREE.Matrix4, world);
    mesh.matrixWorld.copy(world);
    mesh.matrixWorldNeedsUpdate = false;
  }
```

- [ ] **Step 5: Re-spread on a new highlight.** In `show`, directly after the loop that sets `mesh.material = this.highlight` (before `this.applyVisibility()`), insert:

```ts
    this.applySpread(); // the new structure sits at rest; the box below is measured there
```

- [ ] **Step 6: Allow zooming out to the spread body.** In `frame`, replace

```ts
    this.controls.maxDistance = bodyDistance * 2; // a zoomed-in start can still zoom out to the whole body
```

with

```ts
    // A zoomed-in start can still zoom out to the whole body, fully spread.
    this.controls.maxDistance = bodyDistance * 2 * (1 + SPREAD_SCALE + SPREAD_GAP);
```

- [ ] **Step 7: Viewer pass-through.** In `src/viewer/viewer.ts`, add a field next to `private layers`:

```ts
  private spread = 0;
```

In `mount`, after `if (this.layers) this.locator.setLayers(this.layers);` add:

```ts
      this.locator.setSpread(this.spread);
```

After `setLayers`, add:

```ts
  /** How far the whole-body view is spread apart (0–1). */
  setSpread(t: number): void {
    this.spread = t;
    this.locator?.setSpread(t);
  }

  /** The whole-body view, once mounted with one. */
  get body(): Locator | null {
    return this.locator;
  }
```

- [ ] **Step 8: Slider UI.** In `src/ui/study.ts`, add next to `LAYERS_KEY`:

```ts
const SPREAD_KEY = 'anatomy-trainer.body-spread';
```

Add below `setupLayers`:

```ts
/** "Together ↔ Spread" slider that pulls the whole-body view apart around the structure. The setting is remembered. */
function setupSpread(bar: HTMLElement, viewer: Viewer): void {
  const saved = Number(localStorage.getItem(SPREAD_KEY));
  const start = Number.isFinite(saved) && saved >= 0 && saved <= 1 ? saved : 0;
  const slider = h('input', { type: 'range', min: '0', max: '1', step: 'any', value: String(start), className: 'spread-slider' });
  slider.setAttribute('aria-label', 'Spread the body apart');
  slider.addEventListener('input', () => viewer.setSpread(Number(slider.value)));
  slider.addEventListener('change', () => localStorage.setItem(SPREAD_KEY, slider.value));
  // Hand the keyboard back after a drag, so arrow keys pick Left/Right and typing reaches the answer.
  slider.addEventListener('pointerup', () => slider.blur());
  bar.append(h('label', { className: 'spread' }, h('span', { textContent: 'Together' }), slider, h('span', { textContent: 'Spread' })));
  viewer.setSpread(start);
}
```

Replace

```ts
  setupLayers(layerBar, viewer); // before mounting, so switched-off layers are never downloaded
```

with

```ts
  setupLayers(layerBar, viewer); // before mounting, so switched-off layers are never downloaded
  setupSpread(layerBar, viewer);
```

- [ ] **Step 9: Styles.** In `src/styles.css`, after `.layer-vessels[aria-pressed='true'] { … }`, add:

```css
.spread { display: inline-flex; align-items: center; gap: 6px; margin-left: auto; font-size: 0.8rem; color: var(--muted); }
.spread-slider { width: 120px; accent-color: #1fd65f; }
```

- [ ] **Step 10: Verify.**

Run: `npm test && npx tsc --noEmit && npm run build`
Expected: all tests pass, no type errors, build succeeds. (The visual check happens in Task 7.)

- [ ] **Step 11: Commit**

```bash
git add src/viewer/locator.ts src/viewer/viewer.ts src/ui/study.ts src/styles.css
git commit -m "Spread slider: pull the whole-body view apart around the structure

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Tap to name

**Files:**
- Modify: `src/viewer/locator.ts`
- Modify: `src/ui/study.ts`
- Modify: `src/styles.css`

**Interfaces:**
- Consumes: `PieceDrag` (Task 3, used here for taps only; Task 6 enables dragging); `displayName`, `hiddenNodes`, `pieceKey`, `QUIZZED_LABEL`, `HIDDEN_LABEL`, `buildNameIndex` (Task 2); mesh `userData.locatorModel`, `userData.pieceKey`, `namedOwner` (Task 4); `Viewer.body` (Task 4).
- Produces on `Locator`:
  - `export interface BodySelection { label: string; movable: boolean; x: number; y: number }` (x, y in px relative to the container)
  - `onSelect: ((s: BodySelection | null) => void) | null`
  - `setNames(index: Map<string, string>): void`
  - `setRevealed(on: boolean): void`
  - private `selected: { key: string; meshes: THREE.Mesh[] } | null`, `pieceAt(x, y)`, `tap(x, y)`, `select(key, sample?)`, and `drag: PieceDrag | null`. Task 6 uses these.

- [ ] **Step 1: Imports and constants.** In `locator.ts` replace `import { pieceKey } from './labels.ts';` with:

```ts
import { displayName, HIDDEN_LABEL, hiddenNodes, pieceKey, QUIZZED_LABEL } from './labels.ts';
import { PieceDrag } from './pieceDrag.ts';
```

Add a constant below `HIGHLIGHT_COLOR`:

```ts
// Magenta: unlike any system color (a blue would read as a vein) and unlike the green quiz highlight.
const SELECT_COLOR = 0xd23cd2;
```

Export the selection type above the class:

```ts
/** What the name label shows after a tap. x/y are relative to the view's container. */
export interface BodySelection {
  label: string;
  movable: boolean;
  x: number;
  y: number;
}
```

- [ ] **Step 2: Fields.** Add to the class:

```ts
  private readonly selectMaterial = new THREE.MeshStandardMaterial({
    color: SELECT_COLOR, emissive: SELECT_COLOR, emissiveIntensity: 0.35, transparent: true, depthTest: false,
  });
  private readonly raycaster = new THREE.Raycaster();
  private names = new Map<string, string>();
  private quizModel = '';
  private quizNodes: string[] = [];
  private hidden = new Set<string>(); // node names of quizModel
  private revealed = false;
  private selected: { key: string; meshes: THREE.Mesh[] } | null = null;
  private drag: PieceDrag | null = null;
  onSelect: ((s: BodySelection | null) => void) | null = null;
```

- [ ] **Step 3: Gestures on mount and unmount.** In `mount`, after `container.append(this.renderer.domElement);` add:

```ts
    this.drag = new PieceDrag(container, this.renderer.domElement, {
      canDrag: () => false, // Task 6 turns on moving pieces
      tap: (x, y) => this.tap(x, y),
      slide: () => {},
      spin: () => {},
    });
```

In `unmount`, before `this.renderer.domElement.remove();` add:

```ts
    this.drag?.dispose();
    this.drag = null;
    this.select(null);
```

- [ ] **Step 4: Names and reveal.** Add public methods:

```ts
  /** Course names for pieces (see buildNameIndex). */
  setNames(index: Map<string, string>): void {
    this.names = index;
  }

  /** After the item is answered, the quizzed structure and its mirror can be named. */
  setRevealed(on: boolean): void {
    this.revealed = on;
  }
```

- [ ] **Step 5: Forget the selection on a new item.** At the very start of `show(model, nodes)` insert:

```ts
    this.select(null);
    this.quizModel = model;
    this.quizNodes = nodes;
    this.hidden = hiddenNodes(nodes);
    this.revealed = false;
```

- [ ] **Step 6: Picking.** Add:

```ts
  /** What's under a screen point: the quizzed structure (drawn on top, so any hit counts), another piece, or nothing. */
  private pieceAt(clientX: number, clientY: number): { kind: 'quizzed' } | { kind: 'piece'; model: string; node: string | null; key: string; mesh: THREE.Mesh } | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const visible: THREE.Mesh[] = [];
    for (const { meshes } of this.models.values()) for (const mesh of meshes) if (mesh.visible) visible.push(mesh);
    const hits = this.raycaster.intersectObjects(visible, false);
    if (hits.length === 0) return null;
    const lit = new Set<THREE.Object3D>(this.highlighted);
    if (hits.some((hit) => lit.has(hit.object))) return { kind: 'quizzed' };
    const mesh = hits[0].object as THREE.Mesh;
    const owner = namedOwner(mesh);
    return { kind: 'piece', model: mesh.userData.locatorModel as string, node: owner ? nodeName(owner)! : null, key: mesh.userData.pieceKey as string, mesh };
  }

  private tap(clientX: number, clientY: number): void {
    const hit = this.pieceAt(clientX, clientY);
    const rect = this.renderer.domElement.getBoundingClientRect();
    const at = { x: clientX - rect.left, y: clientY - rect.top };
    if (!hit) {
      this.select(null);
      this.onSelect?.(null);
      return;
    }
    if (hit.kind === 'quizzed') {
      this.select(null);
      const label = this.revealed && this.quizNodes[0] ? displayName(this.names, this.quizModel, this.quizNodes[0]) : QUIZZED_LABEL;
      this.onSelect?.({ label, movable: false, ...at });
      return;
    }
    this.select(hit.key, hit.mesh);
    const secret = !this.revealed && hit.model === this.quizModel && hit.node !== null && this.hidden.has(hit.node);
    const label = secret ? HIDDEN_LABEL : hit.node !== null ? displayName(this.names, hit.model, hit.node) : 'Unnamed piece';
    this.onSelect?.({ label, movable: true, ...at });
  }

  /** Lights up one piece (all its meshes) in the selection color; null clears. Auto-spin pauses while a piece is selected. */
  private select(key: string | null, sample?: THREE.Mesh): void {
    for (const mesh of this.selected?.meshes ?? []) {
      mesh.material = this.fadedFor(mesh);
      mesh.renderOrder = 0;
    }
    this.selected = null;
    if (key !== null && sample) {
      const model = this.models.get(sample.userData.locatorModel as string);
      const meshes = (model?.meshes ?? []).filter((m) => m.userData.pieceKey === key);
      for (const mesh of meshes) {
        mesh.material = this.selectMaterial;
        mesh.renderOrder = 1;
      }
      this.selected = { key, meshes };
    }
    this.controls.autoRotate = this.selected === null;
  }
```

- [ ] **Step 7: Label UI.** In `src/ui/study.ts`:

Add to the imports:

```ts
import { buildNameIndex } from '../viewer/labels.ts';
```

After `const locatorBox = …` add:

```ts
  const pieceName = h('span', { className: 'piece-name' });
  const pieceLabel = h('div', { className: 'piece-label', hidden: true }, pieceName);
  locatorBox.append(pieceLabel);
```

After `viewer.mount(viewerBox, locatorBox);` add:

```ts
  const body = viewer.body;
  if (body) {
    body.setNames(buildNameIndex(app.units));
    body.onSelect = (s) => {
      pieceLabel.hidden = s === null;
      if (!s) return;
      pieceName.textContent = s.label;
      // Centered above the tap, kept inside the view.
      const w = pieceLabel.offsetWidth;
      const left = Math.min(Math.max(s.x, w / 2 + 4), locatorBox.clientWidth - w / 2 - 4);
      const top = Math.max(s.y - 10, pieceLabel.offsetHeight + 4);
      pieceLabel.style.left = `${left}px`;
      pieceLabel.style.top = `${top}px`;
    };
  }
```

In `submit`, directly after the line `phase = verdict === 'wrong' ? 'retype' : 'feedback';` add:

```ts
      viewer.body?.setRevealed(true); // the answer is on screen now, so names can't give it away
```

In the returned cleanup function, before `viewer.unmount();` add:

```ts
    if (viewer.body) viewer.body.onSelect = null;
```

- [ ] **Step 8: Label styles.** In `src/styles.css`, after the `.spread-slider` rule add:

```css
/* Name of a tapped piece in the whole-body view. */
.piece-label {
  position: absolute; z-index: 1; transform: translate(-50%, -100%);
  display: inline-flex; align-items: center; gap: 6px; max-width: calc(100% - 8px);
  padding: 4px 10px; border-radius: 10px; font-size: 0.85rem; white-space: nowrap;
  background: rgba(20, 20, 24, 0.82); color: #fff; border: 1px solid #d23cd2; pointer-events: none;
}
.piece-label[hidden] { display: none; }
.piece-name { overflow: hidden; text-overflow: ellipsis; }
```

- [ ] **Step 9: Verify.**

Run: `npm test && npx tsc --noEmit && npm run build`
Expected: green. (The visual check happens in Task 7.)

- [ ] **Step 10: Commit**

```bash
git add src/viewer/locator.ts src/ui/study.ts src/styles.css
git commit -m "Tap a piece in the whole-body view to see its name (never the quizzed one)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Move and spin pieces

**Files:**
- Modify: `src/viewer/locator.ts`
- Modify: `src/ui/study.ts`
- Modify: `src/styles.css`

**Interfaces:**
- Consumes: `slideAmounts`, `spinAngles`, `DragMode` (Task 3); `selected`, `pieceAt`, `tap`, `drag`, `applySpread`, `placeMesh` (Tasks 4–5).
- Produces on `Locator`: `onMovedChange: ((moved: boolean) => void) | null`, `setDragMode(mode: DragMode): void`, `resetPieces(): void`.

- [ ] **Step 1: Imports and fields.** Change the pieceDrag import to:

```ts
import { PieceDrag, slideAmounts, spinAngles, type DragMode } from './pieceDrag.ts';
```

Add fields:

```ts
  /** Pieces the student has moved on this item: extra offset and rotation about the piece's resting center. */
  private readonly manual = new Map<string, { offset: THREE.Vector3; rotation: THREE.Quaternion; pivot: THREE.Vector3 }>();
  onMovedChange: ((moved: boolean) => void) | null = null;
```

- [ ] **Step 2: Turn moving on.** In `mount`, replace the `PieceDrag` construction with:

```ts
    this.drag = new PieceDrag(container, this.renderer.domElement, {
      canDrag: (x, y) => this.canDragAt(x, y),
      tap: (x, y) => this.tap(x, y),
      slide: (dx, dy) => this.slideSelected(dx, dy),
      spin: (dx, dy) => this.spinSelected(dx, dy),
    });
```

In `unmount`, after `this.select(null);` add `this.resetPieces();`.

- [ ] **Step 3: Rotation-aware placement.** Replace `placeMesh` with:

```ts
  /**
   * world = translate(offset) · [rotate `rotation` about `pivot`] · rest world.
   * Writes both the local and the world matrix (meshes are leaves).
   */
  private placeMesh(mesh: THREE.Mesh, offset: THREE.Vector3, rotation?: THREE.Quaternion, pivot?: THREE.Vector3): void {
    const world = new THREE.Matrix4().makeTranslation(offset.x, offset.y, offset.z);
    if (rotation && pivot) {
      world
        .multiply(new THREE.Matrix4().makeTranslation(pivot.x, pivot.y, pivot.z))
        .multiply(new THREE.Matrix4().makeRotationFromQuaternion(rotation))
        .multiply(new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z));
    }
    world.multiply(mesh.userData.restWorld as THREE.Matrix4);
    mesh.matrix.multiplyMatrices(mesh.userData.parentInverse as THREE.Matrix4, world);
    mesh.matrixWorld.copy(world);
    mesh.matrixWorldNeedsUpdate = false;
  }
```

In `applySpread`, replace

```ts
        this.placeMesh(mesh, offset);
```

with

```ts
        const moved = this.manual.get(mesh.userData.pieceKey as string);
        if (moved) this.placeMesh(mesh, offset.add(moved.offset), moved.rotation, moved.pivot);
        else this.placeMesh(mesh, offset);
```

- [ ] **Step 4: Moving methods.** Add:

```ts
  setDragMode(mode: DragMode): void {
    if (this.drag) this.drag.mode = mode;
  }

  /** Puts every moved piece back (it stays spread). */
  resetPieces(): void {
    if (this.manual.size === 0) return;
    this.manual.clear();
    this.applySpread();
    this.onMovedChange?.(false);
  }

  private canDragAt(x: number, y: number): boolean {
    if (this.spread <= 0 || !this.selected) return false;
    const hit = this.pieceAt(x, y);
    return hit?.kind === 'piece' && hit.key === this.selected.key;
  }

  private movedSelected(): { offset: THREE.Vector3; rotation: THREE.Quaternion; pivot: THREE.Vector3 } | null {
    const selected = this.selected;
    if (!selected || selected.meshes.length === 0) return null;
    let moved = this.manual.get(selected.key);
    if (!moved) {
      const pivot = (selected.meshes[0].userData.pieceCenter as THREE.Vector3).clone();
      moved = { offset: new THREE.Vector3(), rotation: new THREE.Quaternion(), pivot };
      this.manual.set(selected.key, moved);
      this.onMovedChange?.(true);
    }
    return moved;
  }

  private slideSelected(dx: number, dy: number): void {
    const moved = this.movedSelected();
    if (!moved || !this.container) return;
    const center = meshesBox(this.selected!.meshes).getCenter(new THREE.Vector3());
    const forward = this.camera.getWorldDirection(new THREE.Vector3());
    const depth = Math.max(this.camera.near, center.clone().sub(this.camera.position).dot(forward));
    const { right, up } = slideAmounts(dx, dy, this.container.clientHeight, this.camera.fov, depth);
    const rightAxis = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
    const upAxis = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
    moved.offset.addScaledVector(rightAxis, right).addScaledVector(upAxis, up);
    this.applySpread();
  }

  private spinSelected(dx: number, dy: number): void {
    const moved = this.movedSelected();
    if (!moved || !this.container) return;
    const { yaw, pitch } = spinAngles(dx, dy, this.container.clientWidth);
    const rightAxis = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0).normalize();
    const upAxis = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1).normalize();
    const turn = new THREE.Quaternion().setFromAxisAngle(upAxis, yaw).multiply(new THREE.Quaternion().setFromAxisAngle(rightAxis, pitch));
    moved.rotation.premultiply(turn);
    this.applySpread();
  }
```

- [ ] **Step 5: Reset on a new item.** In `show`, directly after the `this.select(null);` added in Task 5, add:

```ts
    this.manual.clear();
    this.onMovedChange?.(false);
```

- [ ] **Step 6: Toggle and Reset button UI.** In `src/ui/study.ts`, replace the Task 5 label creation (the three lines starting `const pieceName`) with:

```ts
  const pieceName = h('span', { className: 'piece-name' });
  const modeBtn = h('button', { className: 'piece-mode', type: 'button', textContent: 'Move', title: 'Drag the piece to move it, or switch to Spin to turn it (spread the body first)' });
  const pieceLabel = h('div', { className: 'piece-label', hidden: true }, pieceName, modeBtn);
  const resetPieces = h('button', { className: 'reset-pieces', type: 'button', textContent: 'Reset pieces', hidden: true });
  locatorBox.append(pieceLabel, resetPieces);
  let dragMode: 'move' | 'spin' = 'move';
```

Inside the `if (body) { … }` block from Task 5, replace the `body.onSelect = …` assignment with:

```ts
    const setMode = (mode: 'move' | 'spin') => {
      dragMode = mode;
      modeBtn.textContent = mode === 'move' ? 'Move' : 'Spin';
      body.setDragMode(mode);
    };
    modeBtn.onclick = () => setMode(dragMode === 'move' ? 'spin' : 'move');
    resetPieces.onclick = () => body.resetPieces();
    body.onMovedChange = (moved) => (resetPieces.hidden = !moved);
    body.onSelect = (s) => {
      pieceLabel.hidden = s === null;
      if (!s) return;
      pieceName.textContent = s.label;
      modeBtn.hidden = !s.movable;
      setMode('move'); // each new selection starts in Move
      // Centered above the tap, kept inside the view.
      const w = pieceLabel.offsetWidth;
      const left = Math.min(Math.max(s.x, w / 2 + 4), locatorBox.clientWidth - w / 2 - 4);
      const top = Math.max(s.y - 10, pieceLabel.offsetHeight + 4);
      pieceLabel.style.left = `${left}px`;
      pieceLabel.style.top = `${top}px`;
    };
```

In the cleanup function, replace the Task 5 line with:

```ts
    if (viewer.body) {
      viewer.body.onSelect = null;
      viewer.body.onMovedChange = null;
    }
```

- [ ] **Step 7: Styles.** In `src/styles.css`, add after the `.piece-name` rule:

```css
.piece-mode {
  pointer-events: auto; padding: 1px 8px; border-radius: 8px; font-size: 0.75rem;
  background: #d23cd2; color: #fff; border: none;
}
.piece-mode[hidden] { display: none; }
.reset-pieces {
  position: absolute; z-index: 1; right: 8px; bottom: 8px; padding: 4px 10px; border-radius: 999px;
  font-size: 0.8rem; background: var(--glass); border: 1px solid var(--glass-border); color: var(--text);
}
.reset-pieces[hidden] { display: none; }
```

- [ ] **Step 8: Verify.**

Run: `npm test && npx tsc --noEmit && npm run build`
Expected: green. (The visual check happens in Task 7.)

- [ ] **Step 9: Commit**

```bash
git add src/viewer/locator.ts src/ui/study.ts src/styles.css
git commit -m "Slide or spin a tapped piece when the whole-body view is spread

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Headless browser check, then PR

**Files:**
- Create (scratch only, not committed): `$SCRATCH/headless/check.mjs`, where `$SCRATCH` is this session's scratchpad directory.

- [ ] **Step 1: Install a throwaway Playwright.**

```bash
mkdir -p "$SCRATCH/headless" && cd "$SCRATCH/headless" && npm init -y >/dev/null && npm i playwright-core@latest >/dev/null
```

- [ ] **Step 2: Start the app.** In `~/anatomy-trainer`, run `npx vite --port 5199 --strictPort` in the background. Note the URL it prints (base path `/anatomy-trainer/` if configured).

- [ ] **Step 3: Write `check.mjs`:**

```js
import { chromium } from 'playwright-core';
const [url, out] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const [name, viewport] of [['desktop', { width: 1280, height: 800 }], ['phone', { width: 390, height: 844 }]]) {
  const page = await browser.newPage({ viewport });
  page.on('pageerror', (e) => console.log(name, 'PAGE ERROR', e.message));
  await page.goto(url);
  await page.click('.study-btn');
  await page.waitForSelector('.locator canvas');
  await page.waitForTimeout(12000); // models load
  const box = await page.locator('.locator').boundingBox();
  const slider = page.locator('.spread-slider');
  for (const v of [0, 0.5, 1]) {
    await slider.evaluate((el, value) => { el.value = String(value); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }, v);
    await page.waitForTimeout(800);
    await page.locator('.locator').screenshot({ path: `${out}/${name}-spread-${v}.png` });
  }
  // Tap a grid of points and record the names shown.
  const seen = new Set();
  for (let gx = 1; gx < 6; gx++) for (let gy = 1; gy < 8; gy++) {
    await page.mouse.click(box.x + (box.width * gx) / 6, box.y + (box.height * gy) / 8);
    await page.waitForTimeout(150);
    if (await page.locator('.piece-label').isVisible()) seen.add(await page.locator('.piece-name').textContent());
  }
  console.log(name, 'names seen:', [...seen].slice(0, 15));
  // Select one piece and drag it.
  for (let gy = 2; gy < 8; gy++) {
    const x = box.x + box.width / 2, y = box.y + (box.height * gy) / 8;
    await page.mouse.click(x, y);
    await page.waitForTimeout(150);
    if (!(await page.locator('.piece-mode').isVisible())) continue;
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 60, y + 30, { steps: 8 }); await page.mouse.up();
    await page.locator('.locator').screenshot({ path: `${out}/${name}-moved.png` });
    console.log(name, 'reset button visible after move:', await page.locator('.reset-pieces').isVisible());
    await page.click('.reset-pieces');
    console.log(name, 'reset button hidden after reset:', !(await page.locator('.reset-pieces').isVisible()));
    break;
  }
  await page.reload();
  await page.click('.study-btn');
  await page.waitForSelector('.spread-slider');
  console.log(name, 'slider after reload:', await page.locator('.spread-slider').inputValue());
  await page.close();
}
await browser.close();
```

- [ ] **Step 4: Run it and look at the screenshots.**

Run: `node "$SCRATCH/headless/check.mjs" http://localhost:5199/anatomy-trainer/ "$SCRATCH/headless"`

Expected: no `PAGE ERROR`. Names are listed, and one is `? — that's the one you're naming` if the grid hit the green structure. The reset button shows after the move and hides after reset. The slider reads `1` after the reload. Read each PNG: at 0 the body is intact, at 0.5 and 1 it opens around the green structure, which stays in place. The `moved` shot shows the magenta piece pulled aside. At phone width the slider and label fit.

- [ ] **Step 5: Clean up.** Stop the dev server, then `rm -rf "$SCRATCH/headless"`.

- [ ] **Step 6: Full checks.**

Run: `npm test && npm run check && npm run build`
Expected: all green.

- [ ] **Step 7: Push and open the PR.**

```bash
git push -u origin feature/spread-slider
gh pr create --title "Whole-body view: spread slider, tap to name, move pieces" --body "$(cat <<'EOF'
- **Spread slider** (Together ↔ Spread) pulls the whole-body view apart around the quizzed structure, which stays put. The setting is remembered.
- **Tap a piece** to see its name (course name when it's a quiz item). The quizzed structure and its other-side twin show "?" until you answer.
- **Move pieces:** while spread, drag a tapped piece to slide it, or switch the label to Spin (right-drag on a Mac) to turn it. "Reset pieces" puts everything back, and the next item resets on its own.

Spec: docs/superpowers/specs/2026-12-18-spread-slider-design.md

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```
