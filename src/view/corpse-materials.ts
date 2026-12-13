import * as THREE from 'three';
import { OLD_BLOOD } from './remains';

interface CorpseUniforms { amount: { value: number } }

/** Shared by all the LODs, attachments and mount of one fallen unit. */
export interface CorpseAppearance { darkening: number; opacity: number }

const oldBloodLinear = new THREE.Color(OLD_BLOOD);
const LUMA = new THREE.Vector3(0.2126, 0.7152, 0.0722);
const oldBloodLuma = Math.max(1e-4, LUMA.x * oldBloodLinear.r + LUMA.y * oldBloodLinear.g + LUMA.z * oldBloodLinear.b);

/**
 * GLSL that darkens a dead body: every colour keeps 15% of its saturation, drops to
 * Old Blood's luminance and takes Old Blood's hue, so team cloth ends at 15% saturation
 * and everything else reads as Old Blood.
 */
export const CORPSE_FRAGMENT = `
{
  vec3 corpseSource = diffuseColor.rgb;
  float corpseLuma = max(dot(corpseSource, vec3(${LUMA.x}, ${LUMA.y}, ${LUMA.z})), 1e-4);
  vec3 corpseFaded = mix(vec3(corpseLuma), corpseSource, 0.15) / corpseLuma;
  vec3 corpseTarget = corpseFaded * vec3(${oldBloodLinear.r.toFixed(5)}, ${oldBloodLinear.g.toFixed(5)}, ${oldBloodLinear.b.toFixed(5)});
  diffuseColor.rgb = mix(corpseSource, corpseTarget, corpseAmount);
}`;

/** Same transform as the shader, for tests: input and output are linear RGB. */
export function corpseColor(linear: THREE.Color, amount: number, target = new THREE.Color()): THREE.Color {
  const luma = Math.max(1e-4, LUMA.x * linear.r + LUMA.y * linear.g + LUMA.z * linear.b);
  const faded = (c: number) => (luma + (c - luma) * 0.15) / luma;
  const t = Math.max(0, Math.min(1, amount));
  return target.setRGB(
    linear.r + (faded(linear.r) * oldBloodLinear.r - linear.r) * t,
    linear.g + (faded(linear.g) * oldBloodLinear.g - linear.g) * t,
    linear.b + (faded(linear.b) * oldBloodLinear.b - linear.b) * t,
    THREE.LinearSRGBColorSpace,
  );
}
export { oldBloodLuma };

function patch(material: THREE.Material) {
  if (material.userData.corpseUniforms) return material.userData.corpseUniforms as CorpseUniforms;
  const uniforms: CorpseUniforms = { amount: { value: 0 } };
  const previous = material.onBeforeCompile, previousKey = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    shader.uniforms.corpseAmount = uniforms.amount;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float corpseAmount;')
      .replace('#include <color_fragment>', `#include <color_fragment>\n${CORPSE_FRAGMENT}`);
  };
  material.customProgramCacheKey = () => `${previousKey()}|corpse-v3`;
  material.userData.corpseUniforms = uniforms;
  material.needsUpdate = true;
  return uniforms;
}

/**
 * Give a dying unit's unbatched meshes corpse-only materials. Per-unit materials are patched in
 * place; materials shared with living units (team props) are cloned first so the
 * living stay untouched. Returns the materials the corpse now owns.
 */
export function prepareCorpseMaterials(root: THREE.Object3D, batched?: (mesh: THREE.Mesh) => boolean): THREE.Material[] {
  const owned: THREE.Material[] = [], clones = new Map<THREE.Material, THREE.Material>();
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh) || batched?.(object)) return;
    const isArray = Array.isArray(object.material);
    const materials = (isArray ? object.material : [object.material]) as THREE.Material[];
    const next = materials.map(material => {
      if (!(material instanceof THREE.MeshStandardMaterial)) return material;
      let corpse = material;
      if (material.userData.sharedRuntimeMaterial || !material.userData.ownedRuntimeMaterial) {
        corpse = clones.get(material) as THREE.MeshStandardMaterial | undefined ?? material.clone();
        if (!clones.has(material)) {
          corpse.onBeforeCompile = material.onBeforeCompile;
          corpse.customProgramCacheKey = material.customProgramCacheKey;
          corpse.userData = { ...material.userData, sharedRuntimeMaterial: false, ownedRuntimeMaterial: true, corpseUniforms: undefined };
          clones.set(material, corpse);
        }
      }
      if (!owned.includes(corpse)) { patch(corpse); owned.push(corpse); }
      return corpse;
    });
    object.material = isArray ? next : next[0];
  });
  return owned;
}

export function setCorpseDarkening(materials: readonly THREE.Material[], amount: number) {
  const value = Number.isFinite(amount) ? Math.max(0, Math.min(1, amount)) : 0;
  for (const material of materials) {
    const uniforms = material.userData.corpseUniforms as CorpseUniforms | undefined;
    if (uniforms) uniforms.amount.value = value;
  }
}

/** Opacity for the last half second of the sink; switches to blending only when needed. */
export function setCorpseOpacity(materials: readonly THREE.Material[], opacity: number) {
  for (const material of materials) {
    if (opacity < 1 && !material.transparent) { material.transparent = true; material.depthWrite = false; material.needsUpdate = true; }
    material.opacity = opacity;
  }
}
