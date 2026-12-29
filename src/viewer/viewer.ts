import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { moveByKey } from './keys.ts';
import { prefersLessMotion } from './motion.ts';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { targetNodes, type Target } from '../content/types.ts';
import { Explorer } from './explorer.ts';
import { Locator, type LayerId } from './locator.ts';
import { colorFor } from './colors.ts';
import { createBoneMaterial, MIN_GLOW_FRACTION, setGlow, setLook, type BoneMesh } from './material.ts';
import { addStudioLight, DepthShading, highQualityShading } from './shading.ts';
import { bestViewDirection, flatAxis, indexNodes, meshesBox, nodeName, ownMeshes, splitNestedMeshes, surfaceDirection, VIEW_FRONT } from './nodes.ts';

// Cavities, regions and planes mean nothing on their own, so they're shown in a see-through skeleton.
const REGIONS = 'regions';
const REGION_VIEW = new THREE.Vector3(0.45, 0.15, 1).normalize();
const PLANE_VIEW = new THREE.Vector3(0.75, 0.4, 1).normalize(); // from a corner, so every plane shows its slant
const REGION_MIN_RADIUS = 0.28; // meters: enough of the body around it to see where it is

const FLY_MS = 800;
const FRONT = VIEW_FRONT;

type LandmarkTarget = Extract<Target, { kind: 'landmark' }>;

export interface Pick {
  node: string;
  point: [number, number, number];
}

interface Flight {
  fromPos: THREE.Vector3;
  toPos: THREE.Vector3;
  fromTarget: THREE.Vector3;
  toTarget: THREE.Vector3;
  start: number;
  distance: number;
  done: () => void;
}

/** Gives every piece its own material, colored by body system (artery red, vein blue, ...). */
function prepare(root: THREE.Object3D, model: string): THREE.Object3D {
  splitNestedMeshes(root);
  root.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    let named: THREE.Object3D | null = obj;
    while (named && nodeName(named) === undefined) named = named.parent;
    (obj as THREE.Mesh).material = createBoneMaterial(colorFor(model, named ? nodeName(named) : ''));
  });
  root.updateMatrixWorld(true);
  return root;
}

export class Viewer {
  private readonly renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
  private readonly controls: OrbitControls;
  private readonly raycaster = new THREE.Raycaster();
  private readonly loader: GLTFLoader;
  private readonly models = new Map<string, Promise<THREE.Object3D>>();
  private current: { name: string; root: THREE.Object3D } | null = null;
  private nodes = new Map<string, THREE.Object3D>();
  private meshes = new Map<string, BoneMesh[]>();
  private glowNode: string | null = null;
  private flight: Flight | null = null;
  private observer: ResizeObserver | null = null;
  private raf = 0;
  private depth: DepthShading | null = null;
  private useDepth = false;
  private skeleton: THREE.Object3D | null = null;
  private locator: Locator | null = null;
  private layers: LayerId[] | null = null;
  private spread = 0;
  private readonly jump = prefersLessMotion();
  private spin = true;

  constructor() {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    addStudioLight(this.renderer, this.scene, this.camera);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.enablePan = false;
    this.controls.autoRotateSpeed = 1.5;
    // BASE_URL keeps asset paths working when the site is served from a sub-path (GitHub Pages) or a file.
    this.loader = new GLTFLoader().setDRACOLoader(new DRACOLoader().setDecoderPath(`${import.meta.env.BASE_URL}draco/`));
  }

  get canvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  /** `locatorContainer`, when given, shows a small whole-body view with the isolated structure highlighted. */
  mount(container: HTMLElement, locatorContainer?: HTMLElement): void {
    if (locatorContainer) {
      this.locator ??= new Locator((name) => this.getModel(name));
      if (this.layers) this.locator.setLayers(this.layers);
      this.locator.setSpread(this.spread);
      this.locator.setSpin(this.spin);
      this.locator.mount(locatorContainer);
      this.locator.setVisible(false);
      if (this.current) this.locator.setModel(this.current.name, this.current.root);
    }
    container.append(this.renderer.domElement);
    // Kept once made; the setting is read on every mount so switching it off takes effect right away.
    this.useDepth = highQualityShading();
    if (this.useDepth) this.depth ??= new DepthShading(this.renderer, this.scene, this.camera);
    this.observer = new ResizeObserver(() => this.resize(container));
    this.observer.observe(container);
    this.resize(container);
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
    this.renderer.domElement.remove();
    this.locator?.unmount();
    this.finishFlight();
  }

  /** Turns the slow rotation of both views on or off. */
  setSpin(on: boolean): void {
    this.spin = on;
    this.controls.autoRotate = on;
    this.locator?.setSpin(on);
  }

  /** Turns or zooms the isolated view from the keyboard. */
  key(key: string): boolean {
    if (this.flight) return false;
    return moveByKey(key, this.camera, this.controls);
  }

  /** Which body systems the whole-body view shows. */
  setLayers(layers: Iterable<LayerId>): void {
    this.layers = [...layers];
    this.locator?.setLayers(this.layers);
  }

  /** How far the whole-body view is spread apart (0–1). */
  setSpread(t: number): void {
    this.spread = t;
    this.locator?.setSpread(t);
  }

  /** The whole-body view, once mounted with one. */
  get body(): Locator | null {
    return this.locator;
  }

  private explorerView: Explorer | null = null;

  /** The browsable body (Explore and Find it), made the first time it's needed. */
  get explorer(): Explorer {
    this.explorerView ??= new Explorer((name) => this.getModel(name));
    return this.explorerView;
  }

  /** Loads (once) and returns a prepared model; the whole-body view uses this for its layers too. */
  getModel(name: string): Promise<THREE.Object3D> {
    let pending = this.models.get(name);
    if (!pending) {
      pending = this.loader
        .loadAsync(`${import.meta.env.BASE_URL}models/${name}.glb`)
        .then((gltf) => prepare(gltf.scene, name))
        .catch((err) => {
          this.models.delete(name);
          throw err;
        });
      this.models.set(name, pending);
    }
    return pending;
  }

  async loadModel(name: string): Promise<void> {
    if (this.current?.name === name) return;
    const root = await this.getModel(name);
    if (name === REGIONS) await this.loadSkeleton();
    if (this.skeleton) this.skeleton.visible = name === REGIONS;
    this.applyGlow(null);
    if (this.current) this.scene.remove(this.current.root);
    this.scene.add(root);
    this.current = { name, root };
    this.nodes = indexNodes(root);
    this.meshes = new Map([...this.nodes].map(([n, obj]): [string, BoneMesh[]] => [n, ownMeshes<BoneMesh>(obj)]));
    this.glowNode = null;
    this.locator?.setModel(name, root);
  }

  /** The skeleton drawn faintly around cavities and planes. */
  private async loadSkeleton(): Promise<void> {
    if (this.skeleton) return;
    const root = (await this.getModel('skeletal')).clone(true);
    const faint = new THREE.MeshStandardMaterial({ color: colorFor('skeletal'), roughness: 0.8, transparent: true, opacity: 0.3, depthWrite: false });
    root.traverse((obj) => {
      obj.visible = true; // the source's bones are hidden and shown by whatever was studied last
      if (!(obj as THREE.Mesh).isMesh) return;
      (obj as THREE.Mesh).material = faint;
      obj.renderOrder = 1;
    });
    if (this.skeleton) return;
    this.skeleton = root;
    this.scene.add(root);
  }

  /** Shows a cavity, region or plane, with the rest of its grid (the other abdominal regions) barely visible around it. */
  private showRegion(parts: string[]): void {
    const groupOf = (name: string) => this.nodes.get(name)?.userData.group as string | undefined;
    const group = groupOf(parts[0]);
    const grid = group === 'line' ? 'region' : group === 'region' || group === 'quadrant' ? group : null;
    const sheet = / plane$/.test(parts[0]); // clear enough to show which parts of the body it divides
    for (const [name, meshes] of this.meshes) {
      const asked = parts.includes(name);
      for (const mesh of meshes) {
        mesh.visible = asked || (grid !== null && groupOf(name) === grid);
        mesh.renderOrder = asked ? 2 : 3;
        mesh.material.transparent = true;
        mesh.material.depthWrite = asked && !sheet;
        mesh.material.side = THREE.DoubleSide;
        mesh.material.opacity = asked ? (sheet ? 0.45 : 0.72) : 0.14;
      }
    }
  }

  hasNode(name: string): boolean {
    return (this.meshes.get(name)?.length ?? 0) > 0;
  }

  isolate(target: Target): Promise<void> {
    const parts = targetNodes(target);
    for (const [name, meshes] of this.meshes) {
      for (const mesh of meshes) {
        mesh.visible = parts.includes(name);
        setLook(mesh.material, 'normal');
      }
    }
    const region = this.current?.name === REGIONS;
    if (region) this.showRegion(parts);
    this.applyGlow(target.kind === 'landmark' ? target : null);
    this.locator?.setVisible(true);
    this.locator?.show(this.current?.name ?? '', parts);
    this.controls.autoRotate = this.spin;
    const sphere = this.sphereOf(parts);
    if (region) {
      const group = this.nodes.get(parts[0])?.userData.group as string | undefined;
      // A line lies in front of the body, so from any other side it would seem to cross somewhere else.
      const upright = /^Midclavicular/.test(parts[0]);
      const level = group === 'plane' && !/(Median|Parasagittal)/.test(parts[0]);
      return this.flyTo(sphere.center, Math.max(sphere.radius, REGION_MIN_RADIUS), (upright ? new THREE.Vector3(0, 0, 1) : level ? PLANE_VIEW : REGION_VIEW).clone());
    }
    return this.flyTo(sphere.center, sphere.radius, this.viewDirection(target, parts));
  }

  previewLandmark(node: string, point: [number, number, number] | null, radius: number): void {
    this.applyGlow(point ? { kind: 'landmark', node, point, radius } : null);
  }

  stopRotation(): void {
    this.controls.autoRotate = false;
  }

  nodeLocalRadius(name: string): number {
    const node = this.nodes.get(name);
    if (!node) return 0;
    return this.sphereOf([name]).radius / node.matrixWorld.getMaxScaleOnAxis();
  }

  pick(clientX: number, clientY: number): Pick | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const visible = [...this.meshes.values()].flat().filter((m) => m.visible);
    const hit = this.raycaster.intersectObjects(visible, false)[0];
    if (!hit) return null;
    const name = this.ownerOf(hit.object);
    if (!name) return null;
    const local = this.nodes.get(name)!.worldToLocal(hit.point.clone());
    return { node: name, point: [local.x, local.y, local.z] };
  }

  private ownerOf(obj: THREE.Object3D | null): string | null {
    for (let o = obj; o; o = o.parent) {
      const name = nodeName(o);
      if (name !== undefined && this.nodes.get(name) === o) return name;
    }
    return null;
  }

  /** A marking's glow radius in world units, at least a small share of its bone so it never shows as a dot. */
  private glowRadius(target: LandmarkTarget): number {
    const node = this.nodes.get(target.node);
    if (!node) return 0;
    const own = target.radius * node.matrixWorld.getMaxScaleOnAxis();
    return Math.max(own, this.sphereOf([target.node]).radius * MIN_GLOW_FRACTION);
  }

  private applyGlow(target: LandmarkTarget | null): void {
    if (this.glowNode) for (const m of this.meshes.get(this.glowNode) ?? []) setGlow(m.material, null, 0);
    this.glowNode = null;
    if (!target) return;
    const node = this.nodes.get(target.node);
    if (!node) return;
    const center = node.localToWorld(new THREE.Vector3(...target.point));
    const radius = this.glowRadius(target);
    const facing = target.facing ? new THREE.Vector3(...target.facing).transformDirection(node.matrixWorld) : null;
    for (const m of this.meshes.get(target.node) ?? []) setGlow(m.material, center, radius, facing);
    this.glowNode = target.node;
  }

  private sphereOf(names: string[]): THREE.Sphere {
    const meshes = names.flatMap((name) => this.meshes.get(name) ?? []);
    return meshesBox(meshes).getBoundingSphere(new THREE.Sphere());
  }

  private distanceFor(radius: number): number {
    const vfov = THREE.MathUtils.degToRad(this.camera.fov);
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * this.camera.aspect);
    return (radius * 1.1) / Math.sin(Math.min(vfov, hfov) / 2);
  }

  private setClipping(distance: number): void {
    this.camera.near = distance / 100;
    this.camera.far = distance * 100;
    this.camera.updateProjectionMatrix();
  }

  private setZoomLimits(distance: number): void {
    this.depth?.setScale(distance * Math.sin(THREE.MathUtils.degToRad(this.camera.fov / 2)));
    this.controls.minDistance = distance * 0.25;
    this.controls.maxDistance = distance * 4;
  }

  private jumpTo(center: THREE.Vector3, radius: number): void {
    this.finishFlight();
    const distance = this.distanceFor(radius);
    this.controls.target.copy(center);
    this.camera.position.copy(center).addScaledVector(FRONT, distance);
    this.setClipping(distance);
    this.setZoomLimits(distance);
    this.controls.update();
  }

  /**
   * Where to look from so the structure can be seen: the angle that shows most of a bone marking's spot
   * (see `bestViewDirection`), or face-on for a flat sheet. Null keeps the current angle, so most questions
   * follow on from the last view.
   */
  private viewDirection(target: Target, parts: string[]): THREE.Vector3 | null {
    const current = this.camera.position.clone().sub(this.controls.target).normalize();
    let dir: THREE.Vector3 | null = null;
    if (target.kind === 'landmark') {
      const node = this.nodes.get(target.node);
      if (!node) return null;
      const facing = target.facing ? new THREE.Vector3(...target.facing).transformDirection(node.matrixWorld) : null;
      const center = node.localToWorld(new THREE.Vector3(...target.point));
      const radius = this.glowRadius(target);
      dir = bestViewDirection(this.meshes.get(target.node) ?? [], center, radius, current, facing) ?? facing;
    } else {
      const meshes = parts.flatMap((name) => this.meshes.get(name) ?? []);
      const box = meshesBox(meshes);
      const axis = flatAxis(box);
      if (axis) {
        // Sheets are often drawn on one side only, so look at the side their surface faces
        // (or, if both sides are drawn, the side nearer the current view).
        const facing = surfaceDirection(meshes, box.getCenter(new THREE.Vector3()), box.getSize(new THREE.Vector3()).length());
        const toward = facing && Math.abs(facing.dot(axis)) > 0.2 ? facing : current;
        dir = axis.dot(toward) < 0 ? axis.negate() : axis;
      }
    }
    if (!dir) return null;
    // Keep a little off straight up or down: the orbit controls can't turn around a camera on the vertical axis.
    const flat = Math.hypot(dir.x, dir.z);
    if (flat < 0.3) {
      const around = flat > 1e-6 ? new THREE.Vector3(dir.x, 0, dir.z).normalize() : new THREE.Vector3(0, 0, 1);
      dir = around.multiplyScalar(0.3).add(new THREE.Vector3(0, Math.sign(dir.y) * Math.sqrt(1 - 0.09), 0));
    }
    return dir.normalize();
  }

  private flyTo(center: THREE.Vector3, radius: number, toward: THREE.Vector3 | null = null): Promise<void> {
    this.finishFlight();
    const direction = toward ?? this.camera.position.clone().sub(this.controls.target).normalize();
    if (direction.lengthSq() === 0) direction.copy(FRONT);
    const distance = this.distanceFor(radius);
    this.setClipping(Math.max(distance, this.camera.position.distanceTo(this.controls.target)));
    return new Promise((resolve) => {
      this.flight = {
        fromPos: this.camera.position.clone(),
        toPos: center.clone().addScaledVector(direction, distance),
        fromTarget: this.controls.target.clone(),
        toTarget: center.clone(),
        start: performance.now(),
        distance,
        done: resolve,
      };
    });
  }

  private finishFlight(): void {
    const flight = this.flight;
    this.flight = null;
    flight?.done();
  }

  private step(now: number): void {
    const f = this.flight;
    if (f) {
      const t = Math.min(1, Math.max(0, (now - f.start) / (this.jump ? 1 : FLY_MS)));
      const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      this.camera.position.lerpVectors(f.fromPos, f.toPos, eased);
      this.controls.target.lerpVectors(f.fromTarget, f.toTarget, eased);
      this.camera.lookAt(this.controls.target);
      if (t === 1) {
        this.setClipping(f.distance);
        this.setZoomLimits(f.distance);
        this.finishFlight();
      }
    } else {
      this.controls.update();
    }
    // The added shading treats see-through shapes as solid, so it's left off for cavities and planes.
    if (this.useDepth && this.depth && this.current?.name !== REGIONS) this.depth.render();
    else this.renderer.render(this.scene, this.camera);
  }

  private resize(container: HTMLElement): void {
    const width = container.clientWidth;
    const height = container.clientHeight;
    if (!width || !height) return;
    this.renderer.setSize(width, height, false);
    this.depth?.setSize(width, height, this.renderer.getPixelRatio());
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }
}
