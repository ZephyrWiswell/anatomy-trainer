import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';

const QUALITY_KEY = 'anatomy-trainer.high-quality-shading';

/** Whether grooves and hollows get soft shadows. On unless the student turned it off on this device. */
export function highQualityShading(): boolean {
  try {
    return localStorage.getItem(QUALITY_KEY) !== '0';
  } catch {
    return true;
  }
}

export function setHighQualityShading(on: boolean): void {
  localStorage.setItem(QUALITY_KEY, on ? '1' : '0');
}

/**
 * Lights a scene like a photo studio: soft light from all around, plus a key light that rides with
 * the camera so the side facing the student is always lit. Neutral tone mapping keeps system colors true.
 */
export function addStudioLight(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void {
  renderer.toneMapping = THREE.NeutralToneMapping;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  scene.environment = pmrem.fromScene(room, 0.04).texture;
  scene.environmentIntensity = 0.4;
  room.dispose();
  pmrem.dispose();
  const key = new THREE.DirectionalLight(0xfff6ea, 1.7);
  key.position.set(-0.9, 1.5, 1.5);
  // A weaker light from the other side keeps shape visible in the parts the key light misses.
  const fill = new THREE.DirectionalLight(0xeaf1ff, 0.65);
  fill.position.set(2, -0.3, 0.8);
  camera.add(key, fill);
  scene.add(camera);
}

/**
 * The final tone-mapping step, corrected for our see-through background. Edge pixels arrive already
 * multiplied by their coverage; converting them as they are would leave a bright outline on every bone.
 */
function transparentOutput(): OutputPass {
  const pass = new OutputPass();
  const read = 'gl_FragColor = texture2D( tDiffuse, vUv );';
  const source = pass.material.fragmentShader;
  const end = source.lastIndexOf('}');
  if (!source.includes(read) || end < 0) return pass;
  pass.material.fragmentShader = `${source.slice(0, end)}\tgl_FragColor.rgb *= gl_FragColor.a;\n}`.replace(
    read,
    `${read}\ngl_FragColor.rgb /= max( gl_FragColor.a, 0.0001 );`,
  );
  return pass;
}

/** Draws a scene with ambient occlusion: soft shadow in grooves, holes and hollows. */
export class DepthShading {
  private readonly composer: EffectComposer;
  private readonly ao: GTAOPass;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, target);
    this.ao = new GTAOPass(scene, camera, 1, 1);
    this.ao.blendIntensity = 0.65;
    this.composer.addPass(new RenderPass(scene, camera));
    this.composer.addPass(this.ao);
    this.composer.addPass(transparentOutput());
  }

  /** Sizes the shadows to what's on screen, so a wrist bone and a femur get the same look. */
  setScale(radius: number): void {
    this.ao.updateGtaoMaterial({ radius: radius * 0.25, thickness: radius * 0.5, distanceExponent: 1, distanceFallOff: 1, scale: 1.5, samples: 16 });
  }

  setSize(width: number, height: number, pixelRatio: number): void {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);
  }

  render(): void {
    this.composer.render();
  }
}
