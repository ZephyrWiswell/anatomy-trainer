import * as THREE from 'three';

const BONE_COLOR = 0xe9dfc9;
const HIGHLIGHT_COLOR = 0xff8a3d;
const GLOW_COLOR = 0xff5a36;
const FADED_OPACITY = 0.12;
// Smallest glow, as a share of the bone's bounding radius: big bones framed whole otherwise make small markings a few pixels.
export const MIN_GLOW_FRACTION = 0.07;

export type Look = 'normal' | 'faded' | 'highlight';

interface GlowUniforms {
  uGlowCenter: { value: THREE.Vector3 };
  uGlowRadius: { value: number };
  uGlowColor: { value: THREE.Color };
  /** World-space direction the glowing surface must face; zero vector = glow on every side. */
  uGlowFacing: { value: THREE.Vector3 };
}

export type BoneMaterial = THREE.MeshStandardMaterial & { userData: { glow: GlowUniforms } };
export type BoneMesh = THREE.Mesh<THREE.BufferGeometry, BoneMaterial>;

/** Standard bone material with an optional spherical "landmark glow" in world space. */
export function createBoneMaterial(color: number = BONE_COLOR): BoneMaterial {
  const material = new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0 }) as BoneMaterial;
  const glow: GlowUniforms = {
    uGlowCenter: { value: new THREE.Vector3() },
    uGlowRadius: { value: 0 },
    uGlowColor: { value: new THREE.Color(GLOW_COLOR) },
    uGlowFacing: { value: new THREE.Vector3() },
  };
  material.userData.glow = glow;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, glow);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGlowWorld;\nvarying vec3 vGlowNormal;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvGlowWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvGlowNormal = mat3(modelMatrix) * objectNormal;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vGlowWorld;\nvarying vec3 vGlowNormal;\nuniform vec3 uGlowCenter;\nuniform float uGlowRadius;\nuniform vec3 uGlowColor;\nuniform vec3 uGlowFacing;',
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if (uGlowRadius > 0.0) {
          float glowAmount = 1.0 - smoothstep(uGlowRadius * 0.8, uGlowRadius, distance(vGlowWorld, uGlowCenter));
          if (dot(uGlowFacing, uGlowFacing) > 0.0) glowAmount *= smoothstep(-0.2, 0.2, dot(normalize(vGlowNormal), uGlowFacing));
          diffuseColor.rgb = mix(diffuseColor.rgb, uGlowColor, glowAmount * 0.85);
          totalEmissiveRadiance += uGlowColor * glowAmount * 0.35;
        }`,
      );
  };
  return material;
}

export function setLook(material: BoneMaterial, look: Look): void {
  const faded = look === 'faded';
  if (material.transparent !== faded) {
    material.transparent = faded;
    material.needsUpdate = true;
  }
  material.opacity = faded ? FADED_OPACITY : 1;
  material.depthWrite = !faded;
  material.emissive.set(look === 'highlight' ? HIGHLIGHT_COLOR : 0x000000);
  material.emissiveIntensity = look === 'highlight' ? 0.6 : 0;
}

export function setGlow(
  material: BoneMaterial,
  center: THREE.Vector3 | null,
  radius: number,
  facing: THREE.Vector3 | null = null,
): void {
  material.userData.glow.uGlowRadius.value = center ? radius : 0;
  if (center) material.userData.glow.uGlowCenter.value.copy(center);
  material.userData.glow.uGlowFacing.value.set(0, 0, 0);
  if (center && facing) material.userData.glow.uGlowFacing.value.copy(facing).normalize();
}
