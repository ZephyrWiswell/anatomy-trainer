import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { targetNodes, type Target } from '../content/types.ts';
import { spreadOffset } from './explode.ts';
import { moveByKey } from './keys.ts';
import { pieceKey } from './labels.ts';
import { LAYERS } from './locator.ts';
import { createBoneMaterial, MIN_GLOW_FRACTION, setGlow } from './material.ts';
import { prefersLessMotion } from './motion.ts';
import { meshesBox, nodeName, VIEW_FRONT } from './nodes.ts';
import { PieceDrag } from './pieceDrag.ts';
import { addStudioLight } from './shading.ts';

/** Every body system that can be browsed, each one model file. */
export const SYSTEMS = [
  ...LAYERS,
  { id: 'ligaments', label: 'Ligaments', model: 'joints' },
  { id: 'lymph', label: 'Lymph', model: 'lymphatic' },
] as const;

/** What a model is called on screen, including cavities and planes, which aren't a layer. */
export const systemLabel = (model: string): string => SYSTEMS.find((s) => s.model === model)?.label ?? 'Body space or plane';

export type LayerState = 'off' | 'faint' | 'solid';
export type Mark = 'select' | 'good' | 'bad';
export type ViewSide = 'front' | 'back' | 'left' | 'right' | 'top';

export interface ExplorerPiece {
  key: string;
  model: string;
  /** Z-Anatomy's name, or null for a piece without one. */
  node: string | null;
}

export interface ExplorerHit extends ExplorerPiece {
  /** Where it was clicked, in the piece's own coordinates (as markings are stored). */
  point: [number, number, number];
}

interface Part {
  mesh: THREE.Mesh;
  rest: THREE.Matrix4;
  parentInverse: THREE.Matrix4;
  color: number;
}

interface Piece extends ExplorerPiece {
  owner: THREE.Object3D;
  parts: Part[];
  /** Bounds at rest. */
  box: THREE.Box3;
  center: THREE.Vector3;
}

const MARK_COLORS: Record<Mark, number> = { select: 0xd23cd2, good: 0x1fd65f, bad: 0xe5484d };
const FAINT_OPACITY = 0.14;
const MAX_PIXEL_RATIO = 2;
const NEAR_PX = 9; // how far off a drop or tap on a small bone may be
const SNAPSHOT_VIEW = new THREE.Vector3(0.35, 0.2, 1).normalize();
const FLY_MS = 600;
const PADDING = 1.12;
// The body faces +Z, so its left side is toward +X.
const VIEWS: Record<ViewSide, THREE.Vector3> = {
  front: VIEW_FRONT,
  back: new THREE.Vector3(0, 0.15, -1).normalize(),
  left: new THREE.Vector3(1, 0.15, 0).normalize(),
  right: new THREE.Vector3(-1, 0.15, 0).normalize(),
  top: new THREE.Vector3(0, 0.85, 0.5).normalize(), // from above and in front; the controls can't turn at the pole
};

/**
 * The body as solid pieces that can be tapped, hidden and shown alone. Used for browsing (Explore) and
 * for clicking a named structure (Find it). Only draws when something changed.
 */
export class Explorer {
  private readonly renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(30, 1, 0.01, 100);
  private readonly controls: OrbitControls;
  private readonly raycaster = new THREE.Raycaster();
  private readonly load: (model: string) => Promise<THREE.Object3D>;
  private readonly pieces = new Map<string, Piece>();
  private readonly pieceOf = new Map<THREE.Object3D, Piece>();
  private readonly loaded = new Map<string, Promise<void>>();
  private readonly solid = new Map<number, THREE.MeshStandardMaterial>();
  private readonly faint = new Map<number, THREE.MeshStandardMaterial>();
  private readonly marked: Record<Mark, THREE.MeshStandardMaterial>;
  private readonly glow = createBoneMaterial();
  private readonly layers = new Map<string, LayerState>();
  private readonly hidden = new Set<string>();
  private leftOut: ((piece: ExplorerPiece) => boolean) | null = null;
  private marks = new Map<string, Mark>();
  private marking: { key: string; target: Extract<Target, { kind: 'landmark' }> } | null = null;
  private only: Set<string> | null = null;
  private ghost = false;
  /** Draws faint pieces as a tinted outline that's easier to aim at (Build the skeleton). */
  private readonly outline = new THREE.MeshStandardMaterial({ color: 0x6f86b3, roughness: 0.9, transparent: true, opacity: 0.3, depthWrite: false });
  private outlined = false;
  private spread = 0;
  private flight: { fromPos: THREE.Vector3; toPos: THREE.Vector3; fromTarget: THREE.Vector3; toTarget: THREE.Vector3; start: number } | null = null;
  private container: HTMLElement | null = null;
  private observer: ResizeObserver | null = null;
  private drag: PieceDrag | null = null;
  private raf = 0;
  private dirty = true;
  /** Pixels at the top and bottom covered by controls; pieces are centered in what's left. */
  private inset = { top: 0, bottom: 0 };
  onTap: ((hit: ExplorerHit | null) => void) | null = null;
  /** Gets the place that was tapped instead of `onTap` (see `keysAt`). */
  onPoint: ((clientX: number, clientY: number) => void) | null = null;

  constructor(load: (model: string) => Promise<THREE.Object3D>) {
    this.load = load;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
    addStudioLight(this.renderer, this.scene, this.camera);
    const mark = (color: number) => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.25, roughness: 0.7 });
    this.marked = { select: mark(MARK_COLORS.select), good: mark(MARK_COLORS.good), bad: mark(MARK_COLORS.bad) };
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.zoomToCursor = true;
    this.controls.addEventListener('change', () => (this.dirty = true));
    this.controls.addEventListener('start', () => (this.flight = null));
  }

  get canvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  /** Starts from a clean slate: no layers, nothing hidden or marked. */
  mount(container: HTMLElement): void {
    this.container = container;
    this.layers.clear();
    this.hidden.clear();
    this.marks.clear();
    this.marking = null;
    this.only = null;
    this.leftOut = null;
    this.ghost = false;
    this.outlined = false;
    this.spread = 0;
    this.refresh();
    container.append(this.renderer.domElement);
    this.drag = new PieceDrag(container, this.renderer.domElement, {
      canDrag: () => false,
      tap: (x, y) => this.tapAt(x, y),
      slide: () => {},
      spin: () => {},
    });
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(container);
    this.resize();
    const tick = (now: number) => {
      this.raf = requestAnimationFrame(tick);
      this.step(now);
    };
    this.raf = requestAnimationFrame(tick);
  }

  unmount(): void {
    cancelAnimationFrame(this.raf);
    this.observer?.disconnect();
    this.observer = null;
    this.drag?.dispose();
    this.drag = null;
    this.onTap = null;
    this.onPoint = null;
    this.renderer.domElement.remove();
    this.container = null;
  }

  /** Loads a model's pieces without showing them. Rejects if the download fails; asking again retries. */
  ensure(model: string): Promise<void> {
    let pending = this.loaded.get(model);
    if (!pending) {
      pending = this.load(model).then((root) => this.add(model, root)).catch((err) => {
        this.loaded.delete(model);
        throw err;
      });
      this.loaded.set(model, pending);
    }
    return pending;
  }

  async setLayer(model: string, state: LayerState): Promise<void> {
    this.layers.set(model, state);
    if (state !== 'off') await this.ensure(model);
    this.refresh();
  }

  /** The pieces loaded so far. */
  list(): ExplorerPiece[] {
    return [...this.pieces.values()];
  }

  has(target: Target, model: string): boolean {
    return targetNodes(target).every((n) => this.pieces.has(pieceKey(model, n)));
  }

  /** Shows just these pieces (whatever their layer), or everything again with null. Faint layers stay as a backdrop. */
  showOnly(keys: Iterable<string> | null): void {
    this.only = keys ? new Set(keys) : null;
    this.place();
    this.refresh();
  }

  /** Leaves these pieces out of their layers; they still show when marked or shown on their own. */
  leaveOut(skip: ((piece: ExplorerPiece) => boolean) | null): void {
    this.leftOut = skip;
    this.refresh();
  }

  outlineFaint(on: boolean): void {
    this.outlined = on;
    this.refresh();
  }

  hide(key: string): void {
    this.hidden.add(key);
    this.marks.delete(key);
    this.refresh();
  }

  get hiddenCount(): number {
    return this.hidden.size;
  }

  showHidden(): void {
    this.hidden.clear();
    this.refresh();
  }

  /** Colors pieces. With `ghost`, everything else turns faint, so a buried piece can be seen. */
  mark(marks: Iterable<[string, Mark]>, ghost = false): void {
    this.marks = new Map(marks);
    this.marking = null;
    this.ghost = ghost && this.marks.size > 0;
    this.refresh();
  }

  /** Marks a whole structure, or lights up a marking's spot on its bone. */
  markTarget(model: string, target: Target, mark: Mark, ghost = false): void {
    if (target.kind === 'mesh') {
      this.mark(targetNodes(target).map((n): [string, Mark] => [pieceKey(model, n), mark]), ghost);
      return;
    }
    this.marks.clear();
    this.marking = { key: pieceKey(model, target.node), target };
    this.ghost = ghost;
    this.refresh();
  }

  /** How big a marking's glow is drawn, in its bone's own coordinates. */
  spotRadius(model: string, target: Target): number {
    const piece = this.pieces.get(pieceKey(model, target.node));
    if (target.kind !== 'landmark' || !piece) return 0;
    const bone = piece.box.getBoundingSphere(new THREE.Sphere()).radius / piece.owner.matrixWorld.getMaxScaleOnAxis();
    return Math.max(target.radius, bone * MIN_GLOW_FRACTION);
  }

  /** Pulls the shown pieces apart, 0 to 1. */
  setSpread(t: number): void {
    this.spread = THREE.MathUtils.clamp(t, 0, 1);
    this.place();
  }

  /** Moves the camera to fit these pieces (all shown ones by default), optionally from a given side. */
  frame(keys?: Iterable<string>, side?: ViewSide, now = false): void {
    const wanted = keys ? [...keys].map((k) => this.pieces.get(k)).filter((p) => p !== undefined) : this.shown();
    const meshes = wanted.flatMap((p) => p.parts.map((part) => part.mesh));
    if (meshes.length === 0) return;
    const box = meshesBox(meshes);
    const current = this.camera.position.clone().sub(this.controls.target);
    const direction = side ? VIEWS[side].clone() : current.lengthSq() > 0 ? current.normalize() : VIEW_FRONT.clone();
    this.flyTo(box, direction, now);
  }

  /**
   * Like `frame`, but looks at a marking from the side it faces. `context` keeps at least that share of
   * everything shown in view, so a small structure can be seen in its place.
   */
  frameTarget(model: string, target: Target, context = 0): void {
    const pieces = targetNodes(target).map((n) => this.pieces.get(pieceKey(model, n))).filter((p) => p !== undefined);
    const piece = pieces[0];
    if (!piece) return;
    const box = meshesBox(pieces.flatMap((p) => p.parts.map((part) => part.mesh)));
    if (context > 0) {
      const least = meshesBox(this.shown().flatMap((p) => p.parts.map((part) => part.mesh))).getSize(new THREE.Vector3()).multiplyScalar(context);
      box.setFromCenterAndSize(box.getCenter(new THREE.Vector3()), box.getSize(new THREE.Vector3()).max(least));
    }
    if (target.kind !== 'landmark') {
      const current = this.camera.position.clone().sub(this.controls.target).normalize();
      return this.flyTo(box, current);
    }
    const out = target.facing
      ? new THREE.Vector3(...target.facing).transformDirection(piece.owner.matrixWorld)
      : piece.owner.localToWorld(new THREE.Vector3(...target.point)).sub(piece.center).normalize();
    // Never too far above or below: it's hard to tell where you are, and the controls can't turn at the poles.
    out.y = THREE.MathUtils.clamp(out.y, -0.6, 0.6);
    if (Math.hypot(out.x, out.z) < 0.1) out.z = 0.3;
    this.flyTo(box, out.normalize());
  }

  setInset(top: number, bottom: number): void {
    this.inset = { top, bottom };
    this.resize();
  }

  /** Turns or zooms from the keyboard; Enter picks what's in the middle of the view. */
  key(key: string): boolean {
    if (key === 'Enter') {
      const rect = this.canvas.getBoundingClientRect();
      this.tapAt(rect.left + rect.width / 2, rect.top + rect.height / 2 + (this.inset.top - this.inset.bottom) / 2);
      return true;
    }
    this.flight = null;
    const used = moveByKey(key, this.camera, this.controls);
    if (used) this.dirty = true;
    return used;
  }

  private add(model: string, source: THREE.Object3D): void {
    const root = source.clone(true);
    root.updateMatrixWorld(true);
    const meshes: THREE.Mesh[] = [];
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) meshes.push(obj as THREE.Mesh);
    });
    for (const mesh of meshes) {
      let owner: THREE.Object3D | null = mesh;
      while (owner && nodeName(owner) === undefined) owner = owner.parent;
      const node = owner ? nodeName(owner)! : null;
      const key = node === null ? `${model}/#${mesh.uuid}` : pieceKey(model, node);
      let piece = this.pieces.get(key);
      if (!piece) {
        piece = { key, model, node, owner: owner ?? mesh, parts: [], box: new THREE.Box3(), center: new THREE.Vector3() };
        this.pieces.set(key, piece);
      }
      const color = (mesh.material as THREE.MeshStandardMaterial).color?.getHex() ?? 0xe9dfc9;
      piece.parts.push({ mesh, color, rest: mesh.matrixWorld.clone(), parentInverse: mesh.parent!.matrixWorld.clone().invert() });
      mesh.matrixAutoUpdate = false; // each mesh is placed by writing its matrix (see `place`)
      this.pieceOf.set(mesh, piece);
    }
    for (const piece of new Set(meshes.map((m) => this.pieceOf.get(m)!))) {
      piece.box = meshesBox(piece.parts.map((p) => p.mesh));
      piece.box.getCenter(piece.center);
    }
    this.scene.add(root);
    this.place();
    this.refresh();
  }

  /** How a piece shows right now, ignoring marks. */
  private stateOf(piece: Piece): LayerState {
    if (this.hidden.has(piece.key)) return 'off';
    const layer = this.layers.get(piece.model) ?? 'off';
    if (!this.only) return this.leftOut?.(piece) ? 'off' : layer;
    if (this.only.has(piece.key)) return 'solid';
    if (this.leftOut?.(piece)) return 'off';
    return layer === 'faint' ? 'faint' : 'off';
  }

  private shown(): Piece[] {
    const all = [...this.pieces.values()];
    const solid = all.filter((p) => this.stateOf(p) === 'solid');
    return solid.length > 0 ? solid : all.filter((p) => this.stateOf(p) !== 'off');
  }

  private material(pool: Map<number, THREE.MeshStandardMaterial>, color: number): THREE.MeshStandardMaterial {
    let material = pool.get(color);
    if (!material) {
      material = pool === this.solid
        ? new THREE.MeshStandardMaterial({ color, roughness: 0.75 })
        : new THREE.MeshStandardMaterial({ color, roughness: 0.8, transparent: true, opacity: FAINT_OPACITY, depthWrite: false });
      pool.set(color, material);
    }
    return material;
  }

  private refresh(): void {
    for (const piece of this.pieces.values()) {
      const mark = this.marks.get(piece.key);
      const glowing = this.marking?.key === piece.key;
      const state = this.stateOf(piece);
      for (const { mesh, color } of piece.parts) {
        mesh.visible = state !== 'off' || mark !== undefined || glowing;
        if (glowing) {
          this.glow.color.setHex(color);
          mesh.material = this.glow;
        } else if (mark) mesh.material = this.marked[mark];
        else if (this.outlined && state === 'faint') mesh.material = this.outline;
        else mesh.material = this.material(state === 'faint' || this.ghost ? this.faint : this.solid, color);
      }
    }
    this.placeGlow();
    this.dirty = true;
  }

  /** Puts every piece at rest, or moved away from the middle of what's shown. */
  private place(): void {
    const area = new THREE.Box3();
    for (const piece of this.shown()) area.union(piece.box);
    const focus = area.isEmpty() ? new THREE.Vector3() : area.getCenter(new THREE.Vector3());
    // Spread by the size of what's shown, so small regions (the brain, a hand) come apart too.
    const size = area.isEmpty() ? 0 : area.getSize(new THREE.Vector3()).length();
    for (const piece of this.pieces.values()) {
      const offset = this.spread > 0 ? spreadOffset(piece.center, focus, this.spread * 2, size) : new THREE.Vector3();
      const shift = new THREE.Matrix4().makeTranslation(offset);
      for (const { mesh, rest, parentInverse } of piece.parts) {
        mesh.matrixWorld.multiplyMatrices(shift, rest);
        mesh.matrix.multiplyMatrices(parentInverse, mesh.matrixWorld);
        mesh.matrixWorldNeedsUpdate = false;
      }
    }
    this.placeGlow();
    this.dirty = true;
  }

  private placeGlow(): void {
    const piece = this.marking && this.pieces.get(this.marking.key);
    if (!this.marking || !piece) return setGlow(this.glow, null, 0);
    const { target } = this.marking;
    const { mesh, rest } = piece.parts[0];
    const moved = new THREE.Matrix4().multiplyMatrices(mesh.matrixWorld, rest.clone().invert());
    const center = piece.owner.localToWorld(new THREE.Vector3(...target.point));
    if (piece.owner !== mesh) center.applyMatrix4(moved); // a mesh that is its own owner has already moved
    const radius = this.spotRadius(piece.model, target) * piece.owner.matrixWorld.getMaxScaleOnAxis();
    const facing = target.facing ? new THREE.Vector3(...target.facing).transformDirection(piece.owner.matrixWorld) : null;
    setGlow(this.glow, center, radius, facing);
  }

  /** Every piece on screen at or right beside a point, nearest first, including faint pieces and ones behind others. */
  keysAt(clientX: number, clientY: number): string[] {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return [];
    const meshes = [...this.pieces.values()].filter((p) => this.stateOf(p) !== 'off').flatMap((p) => p.parts.map((part) => part.mesh));
    const keys = new Set<string>();
    const offsets = [[0, 0], ...Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4) * NEAR_PX, Math.sin((i * Math.PI) / 4) * NEAR_PX])];
    for (const [dx, dy] of offsets) {
      const at = new THREE.Vector2(((clientX + dx - rect.left) / rect.width) * 2 - 1, -((clientY + dy - rect.top) / rect.height) * 2 + 1);
      this.raycaster.setFromCamera(at, this.camera);
      for (const hit of this.raycaster.intersectObjects(meshes, false)) keys.add(this.pieceOf.get(hit.object)!.key);
    }
    return [...keys];
  }

  /** A picture of just these pieces on a clear background, as an image address. */
  snapshot(keys: Iterable<string>, size: number): string {
    const parts = [...keys].flatMap((k) => this.pieces.get(k)?.parts ?? []);
    if (parts.length === 0) return '';
    for (const piece of this.pieces.values()) for (const { mesh } of piece.parts) mesh.visible = false;
    for (const { mesh, color } of parts) {
      mesh.visible = true;
      mesh.material = this.material(this.solid, color);
    }
    const box = meshesBox(parts.map((p) => p.mesh));
    const center = box.getCenter(new THREE.Vector3());
    const reach = box.getSize(new THREE.Vector3()).length();
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, reach * 0.1, reach * 4);
    camera.position.copy(center).addScaledVector(SNAPSHOT_VIEW, reach * 2);
    camera.lookAt(center);
    camera.updateMatrixWorld(true);
    // Fit what the camera sees of the box.
    let half = 0;
    for (let i = 0; i < 8; i++) {
      const corner = new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(camera.matrixWorldInverse);
      half = Math.max(half, Math.abs(corner.x), Math.abs(corner.y));
    }
    camera.left = camera.bottom = -half;
    camera.right = camera.top = half;
    camera.updateProjectionMatrix();
    this.renderer.setSize(size, size, false);
    this.renderer.render(this.scene, camera);
    const picture = this.canvas.toDataURL();
    // Put the main view back before the browser draws the page, so nothing flickers.
    this.refresh();
    this.resize();
    this.renderer.render(this.scene, this.camera);
    return picture;
  }

  private tapAt(clientX: number, clientY: number): void {
    if (this.onPoint) return this.onPoint(clientX, clientY);
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const at = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(at, this.camera);
    // Faint layers are a backdrop, so taps go through them.
    const meshes = [...this.pieces.values()]
      .filter((p) => this.stateOf(p) === 'solid' || this.marks.has(p.key) || this.marking?.key === p.key)
      .flatMap((p) => p.parts.map((part) => part.mesh));
    const hit = this.raycaster.intersectObjects(meshes, false)[0];
    if (!hit) return void this.onTap?.(null);
    const piece = this.pieceOf.get(hit.object)!;
    const { mesh, rest } = piece.parts.find((p) => p.mesh === hit.object)!;
    // From where the piece is drawn to the mesh's own coordinates, then to the named piece's.
    const local = mesh.worldToLocal(hit.point.clone());
    if (piece.owner !== mesh) piece.owner.worldToLocal(local.applyMatrix4(rest));
    this.onTap?.({ key: piece.key, model: piece.model, node: piece.node, point: [local.x, local.y, local.z] });
  }

  private flyTo(box: THREE.Box3, direction: THREE.Vector3, now = false): void {
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const vfov = THREE.MathUtils.degToRad(this.camera.fov);
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * this.camera.aspect);
    // Seen from the side, the body's depth is its width on screen.
    const width = Math.abs(direction.z) * size.x + Math.abs(direction.x) * size.z;
    const depth = Math.abs(direction.x) * size.x + Math.abs(direction.z) * size.z;
    // Seen from above, that depth (along the ground) is height on screen.
    const height = size.y + (Math.abs(direction.y) * depth) / (Math.hypot(direction.x, direction.z) || 1);
    const full = this.container?.clientHeight || 1;
    const clear = Math.max(0.3, 1 - (this.inset.top + this.inset.bottom) / full);
    const distance = Math.max(height / clear / 2 / Math.tan(vfov / 2), width / 2 / Math.tan(hfov / 2)) * PADDING + depth / 2;
    this.controls.minDistance = distance * 0.05;
    this.controls.maxDistance = Math.max(distance * 6, 8);
    const toPos = center.clone().addScaledVector(direction, distance);
    if (now || prefersLessMotion()) {
      this.flight = null;
      this.camera.position.copy(toPos);
      this.controls.target.copy(center);
      this.controls.update();
      this.dirty = true;
      return;
    }
    this.flight = { fromPos: this.camera.position.clone(), toPos, fromTarget: this.controls.target.clone(), toTarget: center, start: performance.now() };
  }

  private step(now: number): void {
    const f = this.flight;
    if (f) {
      const t = THREE.MathUtils.clamp((now - f.start) / FLY_MS, 0, 1);
      const eased = t * t * (3 - 2 * t);
      this.controls.target.lerpVectors(f.fromTarget, f.toTarget, eased);
      // Swing around the target instead of cutting through the body.
      const from = f.fromPos.clone().sub(f.fromTarget);
      const to = f.toPos.clone().sub(f.toTarget);
      const a = new THREE.Spherical().setFromVector3(from);
      const b = new THREE.Spherical().setFromVector3(to);
      const turn = THREE.MathUtils.euclideanModulo(b.theta - a.theta + Math.PI, 2 * Math.PI) - Math.PI;
      const at = new THREE.Spherical(THREE.MathUtils.lerp(a.radius, b.radius, eased), THREE.MathUtils.lerp(a.phi, b.phi, eased), a.theta + turn * eased);
      this.camera.position.copy(this.controls.target).add(new THREE.Vector3().setFromSpherical(at.makeSafe()));
      this.camera.lookAt(this.controls.target);
      this.dirty = true;
      if (t === 1) this.flight = null;
    } else {
      this.controls.update();
    }
    if (!this.dirty || !this.container) return;
    this.dirty = false;
    const distance = this.camera.position.distanceTo(this.controls.target);
    this.camera.near = Math.max(distance / 200, 0.0005);
    this.camera.far = distance * 20 + 20;
    this.camera.updateProjectionMatrix();
    this.renderer.render(this.scene, this.camera);
  }

  private resize(): void {
    if (!this.container) return;
    const { clientWidth: width, clientHeight: height } = this.container;
    if (!width || !height) return;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.setViewOffset(width, height, 0, (this.inset.bottom - this.inset.top) / 2, width, height); // also updates the projection
    this.dirty = true;
  }
}
