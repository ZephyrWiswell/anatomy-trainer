import * as THREE from 'three';
import { indexNodes, meshesBox, ownMeshes, VIEW_FRONT } from './nodes.ts';

const BONE_COLOR = 0xe9dfc9;
const HIGHLIGHT_COLOR = 0xff8a3d;
const MARKER_FRACTION = 0.03; // marker radius as a fraction of the whole model's height
const FRAME_PADDING = 1.08;

interface LocatorModel {
  name: string;
  root: THREE.Object3D;
  nodes: Map<string, THREE.Object3D>;
  box: THREE.Box3;
}

/**
 * A fixed front view of the whole model with one structure highlighted,
 * so the student can see where the isolated piece sits in the body.
 * It renders only when something changes, not every frame.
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
    new THREE.MeshBasicMaterial({ color: HIGHLIGHT_COLOR, transparent: true, opacity: 0.75, depthTest: false }),
  );
  private model: LocatorModel | null = null;
  private highlighted: THREE.Mesh[] = [];
  private container: HTMLElement | null = null;
  private observer: ResizeObserver | null = null;

  constructor() {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7f72, 1.8));
    const key = new THREE.DirectionalLight(0xffffff, 1.2);
    key.position.set(1, 1.5, 2);
    this.scene.add(key);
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
  }

  unmount(): void {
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
    this.frame();
    this.render();
  }

  /** Highlights the pieces that make up one structure (none to clear). */
  show(nodes: string[]): void {
    for (const mesh of this.highlighted) mesh.material = this.faded;
    this.highlighted = [];
    this.marker.visible = false;
    const targets = nodes.map((n) => this.model?.nodes.get(n)).filter((t) => t !== undefined);
    if (targets.length > 0) {
      this.highlighted = targets.flatMap((t) => ownMeshes(t));
      for (const mesh of this.highlighted) mesh.material = this.highlight;
      meshesBox(this.highlighted).getCenter(this.marker.position);
      this.marker.visible = true;
    }
    this.render();
  }

  private frame(): void {
    if (!this.model) return;
    // Fit the model's height and width separately; a bounding sphere wastes most of a tall, narrow frame.
    const center = this.model.box.getCenter(new THREE.Vector3());
    const size = this.model.box.getSize(new THREE.Vector3());
    const vfov = THREE.MathUtils.degToRad(this.camera.fov);
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * this.camera.aspect);
    const fitHeight = (size.y / 2) * FRAME_PADDING / Math.tan(vfov / 2);
    const fitWidth = (size.x / 2) * FRAME_PADDING / Math.tan(hfov / 2);
    const distance = Math.max(fitHeight, fitWidth) + size.z / 2;
    this.camera.position.copy(center).addScaledVector(VIEW_FRONT, distance);
    this.camera.near = distance / 100;
    this.camera.far = distance * 100;
    this.camera.lookAt(center);
    this.camera.updateProjectionMatrix();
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
    this.frame();
    this.render();
  }
}
