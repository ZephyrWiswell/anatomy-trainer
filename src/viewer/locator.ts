import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { indexNodes, meshesBox, ownMeshes, VIEW_FRONT } from './nodes.ts';

const BONE_COLOR = 0xe9dfc9;
const HIGHLIGHT_COLOR = 0xff8a3d;
const MARKER_FRACTION = 0.03; // marker radius as a fraction of the whole model's height
const FRAME_PADDING = 1.08;
const MARKER_MAX_SPAN = 4; // show the dot only for structures smaller than this many marker radii

interface LocatorModel {
  name: string;
  root: THREE.Object3D;
  nodes: Map<string, THREE.Object3D>;
  box: THREE.Box3;
}

const AUTO_ROTATE_SPEED = 1; // slower than the main view, so the highlight stays easy to follow

/**
 * The whole model with one structure highlighted, so the student can see where the
 * isolated piece sits in the body. It slowly turns, and can be rotated and zoomed like the main view.
 */
export class Locator {
  private readonly renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(30, 1, 0.01, 100);
  private readonly faded = new THREE.MeshStandardMaterial({
    color: BONE_COLOR, roughness: 0.8, transparent: true, opacity: 0.45, depthWrite: false,
  });
  private readonly highlight = new THREE.MeshStandardMaterial({
    color: HIGHLIGHT_COLOR, emissive: HIGHLIGHT_COLOR, emissiveIntensity: 0.5,
  });
  // Keeps tiny structures (like the ossicles) visible at whole-body scale.
  private readonly marker = new THREE.Mesh(
    new THREE.SphereGeometry(1, 16, 12),
    new THREE.MeshBasicMaterial({ color: HIGHLIGHT_COLOR, transparent: true, opacity: 0.45, depthTest: false }),
  );
  private model: LocatorModel | null = null;
  private highlighted: THREE.Mesh[] = [];
  private container: HTMLElement | null = null;
  private observer: ResizeObserver | null = null;
  private readonly controls: OrbitControls;
  private raf = 0;
  private userMoved = false; // once the student has rotated or zoomed, resizing keeps their view

  constructor() {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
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
    this.marker.renderOrder = 10;
    this.marker.visible = false;
    this.scene.add(this.marker);
  }

  mount(container: HTMLElement): void {
    this.container = container;
    container.append(this.renderer.domElement);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(container);
    this.resize();
    const tick = () => {
      this.raf = requestAnimationFrame(tick);
      this.controls.update();
      this.render();
    };
    this.raf = requestAnimationFrame(tick);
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

  /** Uses a clone of the viewer's model so this view's materials never affect the main view. */
  setModel(name: string, source: THREE.Object3D): void {
    if (this.model?.name === name) return;
    if (this.model) this.scene.remove(this.model.root);
    const root = source.clone(true);
    const meshes: THREE.Mesh[] = [];
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.material = this.faded;
        mesh.visible = true;
        meshes.push(mesh);
      }
    });
    root.updateMatrixWorld(true);
    this.scene.add(root);
    const box = meshesBox(meshes);
    this.model = { name, root, nodes: indexNodes(root), box };
    this.highlighted = [];
    this.marker.scale.setScalar(box.getSize(new THREE.Vector3()).y * MARKER_FRACTION);
    this.userMoved = false;
    this.frame();
    this.render();
  }

  /** Highlights the pieces that make up one structure (none to clear). */
  show(nodes: string[]): void {
    // A new structure starts from the whole body again, seen from the angle the student left it at.
    if (this.userMoved) {
      this.frame(this.camera.position.clone().sub(this.controls.target).normalize());
      this.userMoved = false;
    }
    for (const mesh of this.highlighted) mesh.material = this.faded;
    this.highlighted = [];
    this.marker.visible = false;
    const targets = nodes.map((n) => this.model?.nodes.get(n)).filter((t) => t !== undefined);
    if (targets.length > 0) {
      this.highlighted = targets.flatMap((t) => ownMeshes(t));
      for (const mesh of this.highlighted) mesh.material = this.highlight;
      const box = meshesBox(this.highlighted);
      box.getCenter(this.marker.position);
      // Only small structures need the dot to be found; on big ones it would hide the highlight.
      const size = box.getSize(new THREE.Vector3());
      this.marker.visible = Math.max(size.x, size.y, size.z) < this.marker.scale.x * MARKER_MAX_SPAN;
    }
    this.render();
  }

  private frame(direction: THREE.Vector3 = VIEW_FRONT): void {
    if (!this.model) return;
    // Fit the model's height and width separately; a bounding sphere wastes most of a tall, narrow frame.
    const center = this.model.box.getCenter(new THREE.Vector3());
    const size = this.model.box.getSize(new THREE.Vector3());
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
