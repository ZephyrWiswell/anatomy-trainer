import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { indexNodes, meshesBox, ownMeshes, VIEW_FRONT } from './nodes.ts';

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
const FADED_OPACITY = 0.35;
const FRAME_PADDING = 1.08;
const AUTO_ROTATE_SPEED = 2; // per drawn frame (every other frame), i.e. slower than the main view
// With every system on this view draws ~6 million triangles, so it draws every other frame
// at a capped resolution to stay smooth on phones.
const DRAW_EVERY = 2;
const MAX_PIXEL_RATIO = 1.5;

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
  private readonly highlight = new THREE.MeshStandardMaterial({
    color: HIGHLIGHT_COLOR, emissive: HIGHLIGHT_COLOR, emissiveIntensity: 0.45,
  });
  private readonly fadedByColor = new Map<number, THREE.MeshStandardMaterial>();
  private readonly models = new Map<string, LocatorModel>();
  private readonly loading = new Map<string, Promise<void>>();
  private enabled = new Set<string>(LAYERS.map((l) => l.model));
  private highlighted: THREE.Mesh[] = [];
  private framedBox: THREE.Box3 | null = null;
  private container: HTMLElement | null = null;
  private observer: ResizeObserver | null = null;
  private readonly controls: OrbitControls;
  private raf = 0;
  private userMoved = false; // once the student has rotated or zoomed, resizing keeps their view

  private readonly load: (model: string) => Promise<THREE.Object3D>;

  constructor(load: (model: string) => Promise<THREE.Object3D>) {
    this.load = load;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7f72, 1.8));
    // The key light rides with the camera so the side facing the student is always lit.
    const key = new THREE.DirectionalLight(0xffffff, 1.2);
    key.position.set(1, 1.5, 2);
    this.camera.add(key);
    this.scene.add(this.camera);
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
    this.renderer.domElement.remove();
    this.container = null;
  }

  /** Blanks the picture but keeps its pane, so the split layout doesn't jump between questions. */
  setVisible(visible: boolean): void {
    this.renderer.domElement.style.visibility = visible ? '' : 'hidden';
  }

  /** Which layers to show; layers not loaded yet are loaded in the background. */
  setLayers(layers: Iterable<LayerId>): void {
    const ids = new Set(layers);
    this.enabled = new Set(LAYERS.filter((l) => ids.has(l.id)).map((l) => l.model));
    for (const model of this.enabled) void this.ensure(model);
    this.applyVisibility();
  }

  /** Adds the model the main view is showing (even if its layer is off, its highlight must show). */
  setModel(name: string, source: THREE.Object3D): void {
    if (!this.models.has(name)) this.add(name, source);
  }

  /** Highlights the pieces that make up one structure of `model` (none to clear). */
  show(model: string, nodes: string[]): void {
    // A new structure starts from the whole body again, seen from the angle the student left it at.
    if (this.userMoved) {
      this.frame(this.camera.position.clone().sub(this.controls.target).normalize());
      this.userMoved = false;
    }
    for (const mesh of this.highlighted) mesh.material = this.fadedFor(mesh);
    const source = this.models.get(model);
    const targets = nodes.map((n) => source?.nodes.get(n)).filter((t) => t !== undefined);
    this.highlighted = targets.flatMap((t) => ownMeshes(t));
    for (const mesh of this.highlighted) mesh.material = this.highlight;
    this.applyVisibility();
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
    const meshes: THREE.Mesh[] = [];
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      // The viewer's prepared material carries the system color; keep the color, use a faded material.
      const color = (mesh.material as THREE.MeshStandardMaterial).color?.getHex() ?? 0xe9dfc9;
      mesh.userData.locatorColor = color;
      mesh.material = this.fadedFor(mesh);
      meshes.push(mesh);
    });
    root.updateMatrixWorld(true);
    this.scene.add(root);
    this.models.set(model, { root, nodes: indexNodes(root), meshes });
    // Frame on the skeleton (or the first model to arrive); every system shares the same body.
    if (!this.framedBox || model === 'skeletal') {
      this.framedBox = meshesBox(meshes);
      if (!this.userMoved) this.frame();
    }
    this.applyVisibility();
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

  private frame(direction: THREE.Vector3 = VIEW_FRONT): void {
    if (!this.framedBox) return;
    // Fit the body's height and width separately; a bounding sphere wastes most of a tall, narrow frame.
    const center = this.framedBox.getCenter(new THREE.Vector3());
    const size = this.framedBox.getSize(new THREE.Vector3());
    const vfov = THREE.MathUtils.degToRad(this.camera.fov);
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * this.camera.aspect);
    const fitHeight = (size.y / 2) * FRAME_PADDING / Math.tan(vfov / 2);
    const fitWidth = (size.x / 2) * FRAME_PADDING / Math.tan(hfov / 2);
    const distance = Math.max(fitHeight, fitWidth) + size.z / 2;
    this.camera.position.copy(center).addScaledVector(direction, distance);
    this.camera.near = distance / 100;
    this.camera.far = distance * 100;
    this.camera.lookAt(center);
    this.camera.updateProjectionMatrix();
    this.controls.target.copy(center);
    this.controls.minDistance = distance * 0.15; // close enough to see a small bone
    this.controls.maxDistance = distance * 2;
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
