import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { moveByKey } from './keys.ts';
import { addStudioLight } from './shading.ts';
import { SPREAD_GAP, SPREAD_SCALE, spreadOffset } from './explode.ts';
import { displayName, HIDDEN_LABEL, hiddenNodes, pieceKey, QUIZZED_LABEL } from './labels.ts';
import { PieceDrag, slideAmounts, spinAngles, type DragMode } from './pieceDrag.ts';
import { indexNodes, meshesBox, nodeName, ownMeshes, VIEW_FRONT } from './nodes.ts';

/** The body systems the whole-body view can show, each one model file. */
export const LAYERS = [
  { id: 'bones', label: 'Bones', model: 'skeletal' },
  { id: 'muscles', label: 'Muscles', model: 'muscular' },
  { id: 'vessels', label: 'Vessels', model: 'cardiovascular' },
  { id: 'nerves', label: 'Nerves', model: 'nervous' },
  { id: 'organs', label: 'Organs', model: 'visceral' },
] as const;
export type LayerId = (typeof LAYERS)[number]['id'];

// Bright green stands out against every system color (ivory, red, blue, yellow, pink).
const HIGHLIGHT_COLOR = 0x1fd65f;
// Magenta: unlike any system color (a blue would read as a vein) and unlike the green quiz highlight.
const SELECT_COLOR = 0xd23cd2;
const FADED_OPACITY = 0.35;
const FRAME_PADDING = 1.08;
// Structures smaller than this fraction of the body's height (the ossicles) would be a pixel or
// less at whole-body scale, so the view starts zoomed in on a region this big around them instead.
const SMALL_FRACTION = 0.02;
const REGION_FRACTION = 0.15; // about head-sized
const AUTO_ROTATE_SPEED = 2; // per drawn frame (every other frame), i.e. slower than the main view
// With every system on this view draws ~6 million triangles, so it draws every other frame
// at a capped resolution to stay smooth on phones.
const DRAW_EVERY = 2;
const MAX_PIXEL_RATIO = 1.5;

/** The nearest object at or above `obj` that carries a Z-Anatomy name: the piece a mesh belongs to. */
function namedOwner(obj: THREE.Object3D): THREE.Object3D | null {
  let o: THREE.Object3D | null = obj;
  while (o && nodeName(o) === undefined) o = o.parent;
  return o;
}

/** What the name label shows after a tap. x/y are relative to the view's container. */
export interface BodySelection {
  label: string;
  /** The selected piece, or null for the quizzed structure (which can't be selected). */
  key: string | null;
  movable: boolean;
  x: number;
  y: number;
}

interface LocatorModel {
  root: THREE.Object3D;
  nodes: Map<string, THREE.Object3D>;
  meshes: THREE.Mesh[];
}

/**
 * The whole body with one structure highlighted, so the student can see where the isolated piece
 * sits. Each body system is a layer that can be switched on or off; the highlighted structure stays
 * visible even when its layer is off. It slowly turns, and can be rotated and zoomed.
 */
export class Locator {
  private readonly renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(30, 1, 0.01, 100);
  // Drawn last and over everything, so a structure buried under the other layers (the ossicles inside
  // the skull) still shows. `transparent` puts it in the pass after the faded layers; renderOrder sorts it last there.
  private readonly highlight = new THREE.MeshStandardMaterial({
    color: HIGHLIGHT_COLOR, emissive: HIGHLIGHT_COLOR, emissiveIntensity: 0.45,
    transparent: true, depthTest: false,
  });
  private readonly selectMaterial = new THREE.MeshStandardMaterial({
    color: SELECT_COLOR, emissive: SELECT_COLOR, emissiveIntensity: 0.35, transparent: true, depthTest: false,
  });
  private readonly raycaster = new THREE.Raycaster();
  private names = new Map<string, string>();
  private quizModel = '';
  private quizNodes: string[] = [];
  private hidden = new Set<string>(); // node names of quizModel
  private revealedAs: string | null = null; // the item's answer once it's been answered
  private focus = new THREE.Vector3(); // what applySpread last spread around
  private height = 1; // and the body height it scaled by
  private selected: { key: string; meshes: THREE.Mesh[] } | null = null;
  private drag: PieceDrag | null = null;
  /** Pieces the student has moved on this item: extra offset and rotation about the piece's resting center. */
  private readonly manual = new Map<string, { offset: THREE.Vector3; rotation: THREE.Quaternion; pivot: THREE.Vector3 }>();
  onMovedChange: ((moved: boolean) => void) | null = null;
  onSelect: ((s: BodySelection | null) => void) | null = null;
  private readonly fadedByColor = new Map<number, THREE.MeshStandardMaterial>();
  private readonly models = new Map<string, LocatorModel>();
  private readonly loading = new Map<string, Promise<void>>();
  private enabled = new Set<string>(LAYERS.map((l) => l.model));
  private highlighted: THREE.Mesh[] = [];
  private spread = 0;
  private spin = true;
  private framedBox: THREE.Box3 | null = null; // the whole body
  private smallTarget: THREE.Box3 | null = null; // the highlighted structure; framed up close if it's tiny
  private container: HTMLElement | null = null;
  private observer: ResizeObserver | null = null;
  private readonly controls: OrbitControls;
  private raf = 0;
  private userMoved = false; // once the student has rotated or zoomed, resizing keeps their view

  private readonly load: (model: string) => Promise<THREE.Object3D>;

  constructor(load: (model: string) => Promise<THREE.Object3D>) {
    this.load = load;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
    addStudioLight(this.renderer, this.scene, this.camera);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.enablePan = false;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = AUTO_ROTATE_SPEED;
    this.controls.zoomToCursor = true; // zoom toward the highlight the student is pointing at
    this.controls.addEventListener('start', () => (this.userMoved = true));
  }

  mount(container: HTMLElement): void {
    this.container = container;
    container.append(this.renderer.domElement);
    this.drag = new PieceDrag(container, this.renderer.domElement, {
      canDrag: (x, y) => this.canDragAt(x, y),
      tap: (x, y) => this.tap(x, y),
      slide: (dx, dy) => this.slideSelected(dx, dy),
      spin: (dx, dy) => this.spinSelected(dx, dy),
    });
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(container);
    this.resize();
    let frame = 0;
    const tick = () => {
      this.raf = requestAnimationFrame(tick);
      if (frame++ % DRAW_EVERY !== 0) return;
      this.controls.update();
      this.render();
    };
    this.raf = requestAnimationFrame(tick);
    for (const model of this.enabled) void this.ensure(model);
  }

  unmount(): void {
    cancelAnimationFrame(this.raf);
    this.observer?.disconnect();
    this.observer = null;
    this.drag?.dispose();
    this.drag = null;
    this.select(null);
    this.resetPieces();
    this.renderer.domElement.remove();
    this.container = null;
  }

  /** Course names for pieces (see buildNameIndex). */
  setNames(index: Map<string, string>): void {
    this.names = index;
  }

  /** After the item is answered, the quizzed structure and its mirror can be named; `answer` names the quizzed one (null while hidden). */
  setRevealed(answer: string | null): void {
    this.revealedAs = answer;
  }

  /** Blanks the picture but keeps its pane, so the split layout doesn't jump between questions. */
  setVisible(visible: boolean): void {
    this.renderer.domElement.style.visibility = visible ? '' : 'hidden';
  }

  /** Whether the body turns slowly on its own (it still pauses while a piece is selected). */
  setSpin(on: boolean): void {
    this.spin = on;
    this.controls.autoRotate = on && this.selected === null;
  }

  /** Turns or zooms the view from the keyboard. */
  key(key: string): boolean {
    const used = moveByKey(key, this.camera, this.controls);
    if (used) this.userMoved = true;
    return used;
  }

  /** Which layers to show; layers not loaded yet are loaded in the background. */
  setLayers(layers: Iterable<LayerId>): void {
    const ids = new Set(layers);
    this.enabled = new Set(LAYERS.filter((l) => ids.has(l.id)).map((l) => l.model));
    for (const model of this.enabled) void this.ensure(model);
    this.applyVisibility();
    if (this.selected && !this.enabled.has(this.selected.meshes[0]?.userData.locatorModel as string)) {
      this.select(null);
      this.onSelect?.(null);
    }
  }

  /** Adds the model the main view is showing (even if its layer is off, its highlight must show). */
  setModel(name: string, source: THREE.Object3D): void {
    if (!this.models.has(name)) this.add(name, source);
  }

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
    this.focus = this.highlighted.length > 0 ? meshesBox(this.highlighted).getCenter(new THREE.Vector3()) : this.framedBox.getCenter(new THREE.Vector3());
    this.height = this.framedBox.getSize(new THREE.Vector3()).y;
    for (const { meshes } of this.models.values()) {
      for (const mesh of meshes) {
        if (!lit.has(mesh)) this.placePiece(mesh, this.focus, this.height);
      }
    }
  }

  /** Places one (non-highlighted) mesh: spread away from `focus`, plus whatever the student moved it by. */
  private placePiece(mesh: THREE.Mesh, focus: THREE.Vector3, height: number): void {
    const offset = this.spread > 0 ? spreadOffset(mesh.userData.pieceCenter as THREE.Vector3, focus, this.spread, height) : new THREE.Vector3();
    const moved = this.manual.get(mesh.userData.pieceKey as string);
    if (moved) this.placeMesh(mesh, offset.add(moved.offset), moved.rotation, moved.pivot);
    else this.placeMesh(mesh, offset);
  }

  /** Re-places just the selected piece (a slide or spin changes nothing else). */
  private replaceSelected(): void {
    if (!this.selected || !this.framedBox) return;
    const lit = new Set<THREE.Object3D>(this.highlighted);
    for (const mesh of this.selected.meshes) if (!lit.has(mesh)) this.placePiece(mesh, this.focus, this.height);
  }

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
    // The selected piece is drawn on top of everything, so grab it wherever it shows, even behind other pieces.
    if (!this.aimRaycaster(x, y)) return false;
    return this.raycaster.intersectObjects(this.selected.meshes.filter((m) => m.visible), false).length > 0;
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
    if (dx === 0 && dy === 0) return;
    const moved = this.movedSelected();
    if (!moved || !this.container) return;
    const center = meshesBox(this.selected!.meshes).getCenter(new THREE.Vector3());
    const forward = this.camera.getWorldDirection(new THREE.Vector3());
    const depth = Math.max(this.camera.near, center.clone().sub(this.camera.position).dot(forward));
    const { right, up } = slideAmounts(dx, dy, this.container.clientHeight, this.camera.fov, depth);
    const rightAxis = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
    const upAxis = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
    moved.offset.addScaledVector(rightAxis, right).addScaledVector(upAxis, up);
    this.replaceSelected();
  }

  private spinSelected(dx: number, dy: number): void {
    if (dx === 0 && dy === 0) return;
    const moved = this.movedSelected();
    if (!moved || !this.container) return;
    const { yaw, pitch } = spinAngles(dx, dy, this.container.clientWidth);
    const rightAxis = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0).normalize();
    const upAxis = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1).normalize();
    const turn = new THREE.Quaternion().setFromAxisAngle(upAxis, yaw).multiply(new THREE.Quaternion().setFromAxisAngle(rightAxis, pitch));
    moved.rotation.premultiply(turn);
    this.replaceSelected();
  }

  /** Highlights the pieces that make up one structure of `model` (none to clear). */
  show(model: string, nodes: string[]): void {
    this.select(null);
    this.onSelect?.(null); // the next item hides the old piece's name too
    this.manual.clear();
    this.onMovedChange?.(false);
    this.quizModel = model;
    this.quizNodes = nodes;
    this.highlight.opacity = model === 'regions' ? 0.55 : 1; // a whole cavity would otherwise blot out the body
    this.hidden = hiddenNodes(nodes);
    this.revealedAs = null;
    for (const mesh of this.highlighted) {
      mesh.material = this.fadedFor(mesh);
      mesh.renderOrder = 0;
    }
    const source = this.models.get(model);
    const targets = nodes.map((n) => source?.nodes.get(n)).filter((t) => t !== undefined);
    this.highlighted = targets.flatMap((t) => ownMeshes(t));
    for (const mesh of this.highlighted) {
      mesh.material = this.highlight;
      mesh.renderOrder = 1;
    }
    this.applySpread(); // the new structure sits at rest; the box below is measured there
    this.applyVisibility();
    // A new structure starts from the whole body again (or the region around a tiny structure),
    // seen from the angle the student left it at.
    const before = this.viewBox();
    this.smallTarget = this.highlighted.length > 0 ? meshesBox(this.highlighted) : null;
    const after = this.viewBox();
    if (this.userMoved || (before && after && !before.equals(after))) {
      this.frame(this.camera.position.clone().sub(this.controls.target).normalize());
      this.userMoved = false;
    }
  }

  private ensure(model: string): Promise<void> {
    if (this.models.has(model)) return Promise.resolve();
    const existing = this.loading.get(model);
    if (existing) return existing;
    const pending = this.load(model)
      .then((root) => {
        if (!this.models.has(model)) this.add(model, root);
      })
      .catch(() => {
        this.loading.delete(model); // a missing layer just stays empty
      });
    this.loading.set(model, pending);
    return pending;
  }

  /** Uses a clone of the viewer's model so this view's materials never affect the main view. */
  private add(model: string, source: THREE.Object3D): void {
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
    this.scene.add(root);
    this.models.set(model, { root, nodes: indexNodes(root), meshes });
    // Frame on the skeleton (or the first model to arrive); every system shares the same body.
    if (!this.framedBox || model === 'skeletal') {
      this.framedBox = meshesBox(meshes);
      if (!this.userMoved) this.frame();
    }
    this.applyVisibility();
    this.applySpread();
  }

  /** Points the raycaster through a screen point; false when the view has no size. */
  private aimRaycaster(clientX: number, clientY: number): boolean {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    return true;
  }

  /** What's under a screen point: the quizzed structure (drawn on top, so any hit counts), another piece, or nothing. */
  private pieceAt(clientX: number, clientY: number): { kind: 'quizzed' } | { kind: 'piece'; model: string; node: string | null; key: string; mesh: THREE.Mesh } | null {
    if (!this.aimRaycaster(clientX, clientY)) return null;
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
      const label = this.revealedAs ?? QUIZZED_LABEL;
      this.onSelect?.({ label, key: null, movable: false, ...at });
      return;
    }
    this.select(hit.key, hit.mesh);
    const secret = this.revealedAs === null && hit.model === this.quizModel && hit.node !== null && this.hidden.has(hit.node);
    const label = secret ? HIDDEN_LABEL : hit.node !== null ? displayName(this.names, hit.model, hit.node) : 'Unnamed piece';
    this.onSelect?.({ label, key: hit.key, movable: true, ...at });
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
    this.controls.autoRotate = this.spin && this.selected === null;
  }

  private fadedFor(mesh: THREE.Mesh): THREE.MeshStandardMaterial {
    const color = mesh.userData.locatorColor as number;
    let material = this.fadedByColor.get(color);
    if (!material) {
      material = new THREE.MeshStandardMaterial({ color, roughness: 0.8, transparent: true, opacity: FADED_OPACITY, depthWrite: false });
      this.fadedByColor.set(color, material);
    }
    return material;
  }

  private applyVisibility(): void {
    const lit = new Set(this.highlighted);
    for (const [model, { meshes }] of this.models) {
      const on = this.enabled.has(model);
      for (const mesh of meshes) mesh.visible = on || lit.has(mesh);
    }
  }

  /** The region to frame: the whole body, or a head-sized region around a structure too small to see in it. */
  private viewBox(): THREE.Box3 | null {
    const body = this.framedBox;
    const target = this.smallTarget;
    if (!body || !target || target.isEmpty()) return body;
    const height = body.getSize(new THREE.Vector3()).y;
    const size = target.getSize(new THREE.Vector3());
    // The middle dimension: a structure that's tiny from the front but long front-to-back still counts as tiny.
    const typical = [size.x, size.y, size.z].sort((x, y) => x - y)[1];
    if (typical >= height * SMALL_FRACTION) return body;
    const center = target.getCenter(new THREE.Vector3());
    return new THREE.Box3().setFromCenterAndSize(center, new THREE.Vector3().setScalar(height * REGION_FRACTION));
  }

  /** How far back the camera must be to fit `box`, fitting height and width separately (a bounding sphere wastes most of a tall, narrow frame). */
  private fitDistance(box: THREE.Box3): number {
    const size = box.getSize(new THREE.Vector3());
    const vfov = THREE.MathUtils.degToRad(this.camera.fov);
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * this.camera.aspect);
    const fitHeight = (size.y / 2) * FRAME_PADDING / Math.tan(vfov / 2);
    const fitWidth = (size.x / 2) * FRAME_PADDING / Math.tan(hfov / 2);
    return Math.max(fitHeight, fitWidth) + size.z / 2;
  }

  private frame(direction: THREE.Vector3 = VIEW_FRONT): void {
    const box = this.viewBox();
    if (!box || !this.framedBox) return;
    const center = box.getCenter(new THREE.Vector3());
    const distance = this.fitDistance(box);
    const bodyDistance = this.fitDistance(this.framedBox);
    this.camera.position.copy(center).addScaledVector(direction, distance);
    this.camera.near = distance / 100;
    this.camera.far = bodyDistance * 100;
    this.camera.lookAt(center);
    this.camera.updateProjectionMatrix();
    this.controls.target.copy(center);
    this.controls.minDistance = distance * 0.15; // close enough to see a small bone
    // A zoomed-in start can still zoom out to the whole body, fully spread.
    this.controls.maxDistance = bodyDistance * 2 * (1 + SPREAD_SCALE + SPREAD_GAP);
    this.controls.update();
  }

  private render(): void {
    if (this.container) this.renderer.render(this.scene, this.camera);
  }

  private resize(): void {
    if (!this.container) return;
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    if (!width || !height) return;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    if (this.userMoved) this.camera.updateProjectionMatrix();
    else this.frame();
    this.render();
  }
}
