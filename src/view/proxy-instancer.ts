import * as THREE from 'three';
import { CORPSE_FRAGMENT, type CorpseAppearance } from './corpse-materials';

export const PROXY_LAYER = 31;

const INITIAL_BATCH_CAPACITY = 64;
const WHITE = new THREE.Color('#ffffff');
const NOOP_RAYCAST: THREE.Object3D['raycast'] = () => {};

interface RigidBatch {
  kind: 'rigid';
  model: boolean;
  key: string;
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  capacity: number;
  count: number;
  mesh: THREE.InstancedMesh;
}

export interface SkinnedBatchTarget {
  mesh: THREE.InstancedMesh;
  boneCount: number;
  boneData: Float32Array;
  teamClothAttr: THREE.InstancedBufferAttribute;
  emissiveAttr: THREE.InstancedBufferAttribute;
}

interface SkinnedBatch extends SkinnedBatchTarget {
  kind: 'skinned';
  key: string;
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
  depthMaterial: THREE.MeshDepthMaterial;
  capacity: number;
  count: number;
  boneTexture: THREE.DataTexture;
  boneTextureUniform: { value: THREE.DataTexture };
  bindMatrixUniform: { value: THREE.Matrix4 };
}

type ProxyBatch = RigidBatch | SkinnedBatch;

export interface ProxyInstancerOptions {
  onBatchCreated?: (mesh: THREE.InstancedMesh) => void;
}

export interface ProxyInstancerStats {
  batches: number;
  instances: number;
  adopted: number;
}

function hasMorphTargets(mesh: THREE.Mesh): boolean {
  if (Array.isArray(mesh.morphTargetInfluences) && mesh.morphTargetInfluences.length > 0) return true;
  const morphAttributes = mesh.geometry?.morphAttributes;
  if (!morphAttributes) return false;
  for (const attrs of Object.values(morphAttributes)) {
    if (Array.isArray(attrs) && attrs.length > 0) return true;
  }
  return false;
}

function createBoneTexture(data: Float32Array, boneCount: number, capacity: number): THREE.DataTexture {
  const texture = new THREE.DataTexture(data, boneCount * 4, capacity, THREE.RGBAFormat, THREE.FloatType);
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.flipY = false;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

function instanceAttribute(capacity: number, size: number) {
  return new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size).setUsage(THREE.DynamicDrawUsage);
}

function createModelGeometryView(source: THREE.BufferGeometry, capacity: number): THREE.BufferGeometry {
  const view = new THREE.BufferGeometry();
  view.setIndex(source.getIndex());
  for (const [name, attribute] of Object.entries(source.attributes)) {
    view.setAttribute(name, attribute);
  }
  for (const group of source.groups) {
    view.addGroup(group.start, group.count, group.materialIndex);
  }
  view.setDrawRange(source.drawRange.start, source.drawRange.count);
  if (source.boundingSphere) {
    view.boundingSphere = source.boundingSphere.clone();
  }
  view.setAttribute('proxyCorpse', instanceAttribute(capacity, 2));
  view.setAttribute('proxyTeamCloth', instanceAttribute(capacity, 3));
  return view;
}

/** The same post-mask diffuse transform as the unbatched B2 material. */
function patchModelShader(shader: THREE.WebGLProgramParametersWithUniforms) {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>
attribute vec2 proxyCorpse;
attribute vec3 proxyTeamCloth;
varying vec2 vProxyCorpse;
varying vec3 vProxyTeamCloth;`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>
vProxyCorpse = proxyCorpse;
vProxyTeamCloth = proxyTeamCloth;`);
  shader.fragmentShader = shader.fragmentShader
    .replace('uniform vec3 uTeamCloth;', `varying vec3 vProxyTeamCloth;
#define uTeamCloth vProxyTeamCloth`)
    .replace('#include <common>', '#include <common>\nvarying vec2 vProxyCorpse;')
    .replace('#include <color_fragment>', `#include <color_fragment>
float corpseAmount = vProxyCorpse.x;
if (corpseAmount > 0.0) ${CORPSE_FRAGMENT}
diffuseColor.a *= vProxyCorpse.y;`);
}

function modelVariant(source: THREE.MeshStandardMaterial) {
  const variant = source.clone();
  variant.onBeforeCompile = source.onBeforeCompile;
  variant.customProgramCacheKey = source.customProgramCacheKey;
  variant.userData = { ...source.userData, sharedRuntimeMaterial: true };
  delete variant.userData.ownedRuntimeMaterial;
  return variant;
}

const SKINNED_HEADER_GLSL = `#ifndef USE_SKINNING
attribute vec4 skinIndex;
attribute vec4 skinWeight;
#endif
uniform highp sampler2D proxyBoneTexture;
uniform mat4 proxyBindMatrix;
mat4 proxyBone(float i) {
  int x = int(i) * 4;
  int y = gl_InstanceID;
  return mat4(
    texelFetch(proxyBoneTexture, ivec2(x, y), 0),
    texelFetch(proxyBoneTexture, ivec2(x + 1, y), 0),
    texelFetch(proxyBoneTexture, ivec2(x + 2, y), 0),
    texelFetch(proxyBoneTexture, ivec2(x + 3, y), 0)
  );
}`;

const SKINNED_COMPUTE_PROXY_SKIN_GLSL = `mat4 bX = proxyBone(skinIndex.x);
mat4 bY = proxyBone(skinIndex.y);
mat4 bZ = proxyBone(skinIndex.z);
mat4 bW = proxyBone(skinIndex.w);
mat4 proxySkin = (skinWeight.x * bX + skinWeight.y * bY + skinWeight.z * bZ + skinWeight.w * bW) * proxyBindMatrix;`;

const SKINNED_TRANSFORM_VERTEX_GLSL = `transformed = (proxySkin * vec4(transformed, 1.0)).xyz;`;

function patchSkinnedBatchShader(
  shader: THREE.WebGLProgramParametersWithUniforms,
  mode: 'color' | 'depth' = 'color',
) {
  if (mode === 'depth') {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
${SKINNED_HEADER_GLSL}`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
${SKINNED_COMPUTE_PROXY_SKIN_GLSL}
${SKINNED_TRANSFORM_VERTEX_GLSL}`,
      );
    return;
  }

  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      `#include <common>
${SKINNED_HEADER_GLSL}
attribute vec3 proxyEmissive;
varying vec3 vProxyEmissive;`,
    )
    .replace(
      '#include <beginnormal_vertex>',
      `#include <beginnormal_vertex>
${SKINNED_COMPUTE_PROXY_SKIN_GLSL}
objectNormal = (proxySkin * vec4(objectNormal, 0.0)).xyz;
#ifdef USE_TANGENT
objectTangent = (proxySkin * vec4(objectTangent, 0.0)).xyz;
#endif
vProxyEmissive = proxyEmissive;`,
    )
    .replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
${SKINNED_TRANSFORM_VERTEX_GLSL}`,
    );

  patchModelShader(shader);
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>
varying vec3 vProxyEmissive;`,
    )
    .replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
totalEmissiveRadiance += vProxyEmissive;`,
    );
}

/** Writes one visible skinned unit's transform, skeleton bone row, team cloth, and emissive into a batch target. */
export function writeSkinnedInstance(
  target: SkinnedBatchTarget,
  slot: number,
  skinnedMesh: THREE.SkinnedMesh,
  scratchMatrix = new THREE.Matrix4(),
): void {
  scratchMatrix.multiplyMatrices(skinnedMesh.matrixWorld, skinnedMesh.bindMatrixInverse);
  target.mesh.setMatrixAt(slot, scratchMatrix);

  const rowStride = target.boneCount * 16;
  if (!skinnedMesh.skeleton.boneMatrices || skinnedMesh.skeleton.boneMatrices.length < rowStride) {
    skinnedMesh.skeleton.update();
  }
  const boneMatrices = skinnedMesh.skeleton.boneMatrices;
  if (boneMatrices.length === rowStride) {
    target.boneData.set(boneMatrices, slot * rowStride);
  } else {
    const offset = slot * rowStride;
    const limit = Math.min(rowStride, boneMatrices.length);
    for (let i = 0; i < limit; i++) {
      target.boneData[offset + i] = boneMatrices[i];
    }
  }

  const cloth = skinnedMesh.userData.proxyTeamCloth;
  const clothColor = cloth instanceof THREE.Color ? cloth : WHITE;
  target.teamClothAttr.setXYZ(slot, clothColor.r, clothColor.g, clothColor.b);

  const material = skinnedMesh.material;
  if (material instanceof THREE.MeshStandardMaterial) {
    const intensity = material.emissiveIntensity;
    target.emissiveAttr.setXYZ(
      slot,
      material.emissive.r * intensity,
      material.emissive.g * intensity,
      material.emissive.b * intensity,
    );
  } else {
    target.emissiveAttr.setXYZ(slot, 0, 0, 0);
  }
}

/**
 * Renders adopted per-unit meshes (rigid parts and opted-in skinned bodies/mounts)
 * through shared THREE.InstancedMesh batches.
 * Sync runs on scene.onBeforeRender after scene.updateMatrixWorld() so bone-parented
 * attachments and skeletons stay current with this frame's animation poses.
 */
export class ProxyInstancer {
  private readonly scene: THREE.Scene;
  private readonly group = new THREE.Group();
  private readonly onBatchCreated?: (mesh: THREE.InstancedMesh) => void;
  private readonly previousOnBeforeRender: THREE.Object3D['onBeforeRender'];
  private readonly installedOnBeforeRender: THREE.Object3D['onBeforeRender'];
  private readonly batches = new Map<string, ProxyBatch>();
  private readonly adopted = new Map<THREE.Mesh, ProxyBatch>();
  private readonly corpses = new WeakMap<THREE.Mesh, CorpseAppearance>();
  private readonly updatedLods = new Set<THREE.LOD>();
  private readonly staleMeshes: THREE.Mesh[] = [];
  private readonly scratchMatrix = new THREE.Matrix4();
  private skinnedEnabled = true;
  private skinnedShadows = false;
  private totalInstances = 0;

  constructor(scene: THREE.Scene, options?: ProxyInstancerOptions) {
    this.scene = scene;
    this.onBatchCreated = options?.onBatchCreated;
    this.group.name = 'instanced_unit_proxies';
    this.group.userData.proxyInstancerGroup = true;
    this.group.matrixAutoUpdate = false;
    this.scene.add(this.group);

    this.previousOnBeforeRender = scene.onBeforeRender;
    this.installedOnBeforeRender = (renderer, renderedScene, camera, geometry, material, group) => {
      this.previousOnBeforeRender.call(scene, renderer, renderedScene, camera, geometry, material, group);
      if (camera) this.sync(camera);
    };
    scene.onBeforeRender = this.installedOnBeforeRender;
  }

  setSkinnedShadows(cast: boolean) {
    this.skinnedShadows = cast;
    for (const batch of this.batches.values()) {
      if (batch.kind === 'skinned') {
        batch.mesh.castShadow = cast;
        batch.mesh.receiveShadow = cast;
      }
    }
  }

  setSkinnedEnabled(enabled: boolean) {
    if (this.skinnedEnabled === enabled) return;
    this.skinnedEnabled = enabled;
    for (const [mesh, batch] of this.adopted) {
      if (batch.kind === 'skinned') {
        mesh.layers.set(enabled ? PROXY_LAYER : 0);
      }
    }
    if (!enabled) {
      for (const batch of this.batches.values()) {
        if (batch.kind === 'skinned') {
          batch.count = 0;
          batch.mesh.count = 0;
          batch.mesh.visible = false;
        }
      }
    }
  }

  adopt(mesh: THREE.Mesh): boolean {
    if (!(mesh instanceof THREE.Mesh)) return false;
    if (!mesh.material || Array.isArray(mesh.material)) return false;
    if (hasMorphTargets(mesh)) return false;

    const isSkinned = mesh instanceof THREE.SkinnedMesh || (mesh as { isSkinnedMesh?: boolean }).isSkinnedMesh === true;
    if (isSkinned) {
      return this.adoptSkinned(mesh as THREE.SkinnedMesh);
    }

    // Pipeline props share one geometry per type/LOD. Their material clones
    // differ by team uniform only. Keep unrelated materials keyed by identity.
    const prop = mesh.userData.proxyTeamCloth instanceof THREE.Color;
    const key = prop
      ? `prop|${mesh.geometry.uuid}|${mesh.material.customProgramCacheKey()}`
      : `${mesh.geometry.uuid}|${mesh.material.uuid}`;
    const existingBatch = this.adopted.get(mesh);
    if (existingBatch && existingBatch.key === key) {
      mesh.layers.set(PROXY_LAYER);
      return true;
    }

    let batch = this.batches.get(key);
    if (!batch) {
      batch = this.createRigidBatch(key, mesh);
      this.batches.set(key, batch);
    }

    mesh.layers.set(PROXY_LAYER);
    this.adopted.set(mesh, batch);
    return true;
  }

  private createRigidBatch(key: string, first: THREE.Mesh): RigidBatch {
    const capacity = INITIAL_BATCH_CAPACITY;
    let geometry = first.geometry;
    let material = first.material as THREE.Material;
    const model = first.userData.instanceProxy === true && material instanceof THREE.MeshStandardMaterial;
    if (model) {
      geometry = createModelGeometryView(geometry, capacity);
      const source = material as THREE.MeshStandardMaterial;
      const variant = modelVariant(source);
      variant.onBeforeCompile = (shader, renderer) => {
        source.onBeforeCompile.call(variant, shader, renderer);
        patchModelShader(shader);
      };
      variant.customProgramCacheKey = () => `${source.customProgramCacheKey()}|proxy-rigid-v1`;
      material = variant;
    }
    return {
      kind: 'rigid', model, key, geometry, material, capacity, count: 0,
      mesh: this.createBatchMesh(geometry, material, capacity, true),
    };
  }

  private adoptSkinned(mesh: THREE.SkinnedMesh): boolean {
    const batchKey = mesh.userData.proxyBatchKey;
    if (typeof batchKey !== 'string' || batchKey.trim().length === 0) return false;
    if (!(mesh.material instanceof THREE.MeshStandardMaterial)) return false;
    if (!mesh.skeleton || !Array.isArray(mesh.skeleton.bones) || mesh.skeleton.bones.length === 0) return false;
    if (!mesh.geometry?.getAttribute('skinIndex') || !mesh.geometry?.getAttribute('skinWeight')) return false;
    if (mesh.boundingSphere === null) mesh.computeBoundingSphere();

    const boneCount = mesh.skeleton.bones.length;
    const key = `skinned|${batchKey}|${mesh.geometry.uuid}|${boneCount}`;
    const existingBatch = this.adopted.get(mesh);
    if (existingBatch && existingBatch.key === key) {
      mesh.layers.set(this.skinnedEnabled ? PROXY_LAYER : 0);
      return true;
    }

    let batch = this.batches.get(key) as SkinnedBatch | undefined;
    if (!batch) {
      batch = this.createSkinnedBatch(key, mesh, boneCount);
      this.batches.set(key, batch);
    }

    mesh.layers.set(this.skinnedEnabled ? PROXY_LAYER : 0);
    this.adopted.set(mesh, batch);
    return true;
  }

  private createSkinnedDepthMaterial(
    boneTextureUniform: { value: THREE.DataTexture },
    bindMatrixUniform: { value: THREE.Matrix4 },
  ): THREE.MeshDepthMaterial {
    const depthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    depthMaterial.userData.sharedRuntimeMaterial = true;
    const previousCacheKey = depthMaterial.customProgramCacheKey.bind(depthMaterial);
    depthMaterial.onBeforeCompile = shader => {
      shader.uniforms.proxyBoneTexture = boneTextureUniform;
      shader.uniforms.proxyBindMatrix = bindMatrixUniform;
      patchSkinnedBatchShader(shader, 'depth');
    };
    depthMaterial.customProgramCacheKey = () => `${previousCacheKey()}|proxy-skinned-depth-v1`;
    depthMaterial.needsUpdate = true;
    return depthMaterial;
  }

  private createSkinnedBatch(key: string, first: THREE.SkinnedMesh, boneCount: number): SkinnedBatch {
    const capacity = INITIAL_BATCH_CAPACITY;
    const geometry = createModelGeometryView(first.geometry, capacity);
    const boneData = new Float32Array(boneCount * 16 * capacity);
    const boneTexture = createBoneTexture(boneData, boneCount, capacity);
    const boneTextureUniform = { value: boneTexture };
    const bindMatrixUniform = { value: first.bindMatrix.clone() };

    const teamClothAttr = geometry.getAttribute('proxyTeamCloth') as THREE.InstancedBufferAttribute;
    const emissiveAttr = instanceAttribute(capacity, 3);
    geometry.setAttribute('proxyEmissive', emissiveAttr);

    const source = first.material as THREE.MeshStandardMaterial;
    const variant = modelVariant(source);
    variant.emissive.setHex(0x000000);
    variant.emissiveIntensity = 1;

    const previousCompile = variant.onBeforeCompile;
    const previousCacheKey = variant.customProgramCacheKey.bind(variant);
    variant.onBeforeCompile = (shader, renderer) => {
      previousCompile.call(variant, shader, renderer);
      shader.uniforms.proxyBoneTexture = boneTextureUniform;
      shader.uniforms.proxyBindMatrix = bindMatrixUniform;
      patchSkinnedBatchShader(shader, 'color');
    };
    variant.customProgramCacheKey = () => `${previousCacheKey()}|proxy-skinned-v1`;
    variant.needsUpdate = true;

    const depthMaterial = this.createSkinnedDepthMaterial(boneTextureUniform, bindMatrixUniform);
    const mesh = this.createBatchMesh(geometry, variant, capacity, false);
    mesh.customDepthMaterial = depthMaterial;
    mesh.castShadow = this.skinnedShadows;
    mesh.receiveShadow = this.skinnedShadows;
    return {
      kind: 'skinned',
      key,
      geometry,
      material: variant,
      depthMaterial,
      capacity,
      count: 0,
      mesh,
      boneCount,
      boneData,
      boneTexture,
      boneTextureUniform,
      bindMatrixUniform,
      teamClothAttr,
      emissiveAttr,
    };
  }

  markCorpse(mesh: THREE.Mesh, appearance: CorpseAppearance): boolean {
    const batch = this.adopted.get(mesh);
    if (!batch || (batch.kind === 'rigid' && !batch.model)) return false;
    this.corpses.set(mesh, appearance);
    return true;
  }

  /** A cap overflow can fade dozens of bodies together. Only split off the
   * transparent instances, preserving depth writes on the opaque batch. */
  private fadeBatch(batch: ProxyBatch, mesh: THREE.Mesh): ProxyBatch {
    const key = `fade|${batch.key}`;
    let fade = this.batches.get(key);
    if (!fade) {
      fade = batch.kind === 'skinned'
        ? this.createSkinnedBatch(key, mesh as THREE.SkinnedMesh, batch.boneCount)
        : this.createRigidBatch(key, mesh);
      fade.material.transparent = true;
      fade.material.depthWrite = false;
      this.batches.set(key, fade);
    }
    return fade;
  }

  release(mesh: THREE.Mesh) {
    const batch = this.adopted.get(mesh);
    if (!batch) return;
    this.adopted.delete(mesh);
    this.corpses.delete(mesh);
    mesh.layers.set(0);
    if (batch.kind === 'skinned') return;

    const proxyColor = mesh.userData.proxyColor;
    if (proxyColor instanceof THREE.Color && !Array.isArray(mesh.material) && mesh.material) {
      const shared = mesh.material;
      const cloned = shared.clone();
      cloned.onBeforeCompile = shared.onBeforeCompile;
      cloned.customProgramCacheKey = shared.customProgramCacheKey;
      if ('color' in cloned && cloned.color instanceof THREE.Color) {
        cloned.color.multiply(proxyColor);
      }
      cloned.userData = {
        ...shared.userData,
        ownedRuntimeMaterial: true,
        sharedRuntimeMaterial: false,
      };
      mesh.material = cloned;
    }
  }

  releaseAll(root: THREE.Object3D) {
    root.traverse(object => {
      if (object instanceof THREE.Mesh && this.adopted.has(object)) {
        this.release(object);
      }
    });
  }

  sync(camera: THREE.Camera) {
    if (camera.parent === null && camera.matrixWorldAutoUpdate) {
      camera.updateMatrixWorld();
    }

    for (const batch of this.batches.values()) {
      batch.count = 0;
    }
    this.updatedLods.clear();
    this.staleMeshes.length = 0;

    for (const [mesh, original] of this.adopted) {
      let batch = original;
      let reachesScene = false;
      for (let node: THREE.Object3D | null = mesh; node; node = node.parent) {
        if (node === this.scene) {
          reachesScene = true;
          break;
        }
        const lod = node as THREE.LOD;
        if (lod.isLOD && lod.autoUpdate && !this.updatedLods.has(lod)) {
          this.updatedLods.add(lod);
          lod.update(camera);
        }
      }
      if (!reachesScene) {
        this.staleMeshes.push(mesh);
        continue;
      }

      if (batch.kind === 'skinned' && !this.skinnedEnabled) {
        continue;
      }

      if (batch.kind === 'skinned') {
        const proxyLod = mesh.userData.proxyLod as THREE.LOD | undefined;
        if (proxyLod && proxyLod.isLOD && proxyLod.autoUpdate !== false && !this.updatedLods.has(proxyLod)) {
          this.updatedLods.add(proxyLod);
          proxyLod.update(camera);
        }
      }

      let visible = true;
      for (let node: THREE.Object3D | null = mesh; node; node = node.parent) {
        if (!node.visible) {
          visible = false;
          break;
        }
        if (node === this.scene) break;
      }
      if (!visible) continue;

      const corpse = this.corpses.get(mesh);
      if (corpse && corpse.opacity < 1) batch = this.fadeBatch(batch, mesh);
      const slot = batch.count;
      if (slot >= batch.capacity) {
        this.growBatch(batch);
      }

      if (batch.kind === 'skinned' || batch.model) {
        batch.geometry.getAttribute('proxyCorpse').setXY(slot, corpse?.darkening ?? 0, corpse?.opacity ?? 1);
      }
      if (batch.kind === 'rigid') {
        batch.mesh.setMatrixAt(slot, mesh.matrixWorld);
        const proxyColor = mesh.userData.proxyColor;
        batch.mesh.setColorAt(slot, proxyColor instanceof THREE.Color ? proxyColor : WHITE);
        if (batch.model) {
          const cloth = mesh.userData.proxyTeamCloth ?? WHITE;
          batch.geometry.getAttribute('proxyTeamCloth').setXYZ(slot, cloth.r, cloth.g, cloth.b);
        }
      } else {
        const skinned = mesh as THREE.SkinnedMesh;
        skinned.skeleton.update();
        writeSkinnedInstance(batch, slot, skinned, this.scratchMatrix);
      }
      batch.count = slot + 1;
    }

    for (let i = 0; i < this.staleMeshes.length; i++) {
      this.adopted.delete(this.staleMeshes[i]);
    }
    this.staleMeshes.length = 0;
    this.updatedLods.clear();

    let instances = 0;
    for (const batch of this.batches.values()) {
      const count = batch.count;
      batch.mesh.count = count;
      batch.mesh.visible = count > 0;
      if (count > 0) {
        batch.mesh.instanceMatrix.needsUpdate = true;
        if (batch.kind === 'skinned' || batch.model) {
          batch.geometry.getAttribute('proxyCorpse').needsUpdate = true;
          batch.geometry.getAttribute('proxyTeamCloth').needsUpdate = true;
        }
        if (batch.kind === 'rigid') {
          if (batch.mesh.instanceColor) batch.mesh.instanceColor.needsUpdate = true;
        } else {
          batch.emissiveAttr.needsUpdate = true;
          batch.boneTexture.needsUpdate = true;
        }
      }
      instances += count;
    }
    this.totalInstances = instances;
  }

  stats(): ProxyInstancerStats {
    return {
      batches: this.batches.size,
      instances: this.totalInstances,
      adopted: this.adopted.size,
    };
  }

  dispose() {
    if (this.scene.onBeforeRender === this.installedOnBeforeRender) {
      this.scene.onBeforeRender = this.previousOnBeforeRender;
    }
    for (const batch of this.batches.values()) {
      this.group.remove(batch.mesh);
      batch.mesh.dispose();
      if (batch.kind === 'skinned' || batch.model) batch.material.dispose();
      if (batch.kind === 'skinned') {
        batch.boneTexture.dispose();
        batch.depthMaterial.dispose();
      }
    }
    this.batches.clear();
    this.adopted.clear();
    this.updatedLods.clear();
    this.staleMeshes.length = 0;
    this.totalInstances = 0;
    this.group.removeFromParent();
  }

  private createBatchMesh(
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    capacity: number,
    withInstanceColor: boolean,
  ): THREE.InstancedMesh {
    const instanced = new THREE.InstancedMesh(geometry, material, capacity);
    instanced.count = 0;
    instanced.visible = false;
    instanced.frustumCulled = false;
    instanced.castShadow = false;
    instanced.receiveShadow = false;
    instanced.userData.pickable = false;
    instanced.raycast = NOOP_RAYCAST;
    instanced.matrixAutoUpdate = false;
    instanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (withInstanceColor) {
      const colors = new Float32Array(capacity * 3);
      colors.fill(1);
      instanced.instanceColor = new THREE.InstancedBufferAttribute(colors, 3);
      instanced.instanceColor.setUsage(THREE.DynamicDrawUsage);
    }
    this.group.add(instanced);
    this.onBatchCreated?.(instanced);
    return instanced;
  }

  private growBatch(batch: ProxyBatch) {
    const newCapacity = batch.capacity * 2;
    const oldMesh = batch.mesh;
    const newMesh = this.createBatchMesh(batch.geometry, batch.material, newCapacity, batch.kind === 'rigid');
    (newMesh.instanceMatrix.array as Float32Array).set(
      (oldMesh.instanceMatrix.array as Float32Array).subarray(0, batch.count * 16),
    );
    if (batch.kind === 'skinned' || batch.model) {
      for (const name of ['proxyCorpse', 'proxyTeamCloth']) {
        const old = batch.geometry.getAttribute(name);
        const grown = instanceAttribute(newCapacity, old.itemSize);
        grown.array.set(old.array);
        batch.geometry.setAttribute(name, grown);
      }
    }
    if (batch.kind === 'rigid') {
      if (oldMesh.instanceColor && newMesh.instanceColor) {
        (newMesh.instanceColor.array as Float32Array).set(
          (oldMesh.instanceColor.array as Float32Array).subarray(0, batch.count * 3),
        );
      }
    } else {
      const rowStride = batch.boneCount * 16;
      const newBoneData = new Float32Array(newCapacity * rowStride);
      newBoneData.set(batch.boneData.subarray(0, batch.count * rowStride));
      const newBoneTexture = createBoneTexture(newBoneData, batch.boneCount, newCapacity);
      batch.boneTexture.dispose();
      batch.boneData = newBoneData;
      batch.boneTexture = newBoneTexture;
      batch.boneTextureUniform.value = newBoneTexture;

      const newEmissiveAttr = instanceAttribute(newCapacity, 3);
      newEmissiveAttr.array.set(batch.emissiveAttr.array);
      batch.geometry.setAttribute('proxyEmissive', newEmissiveAttr);
      batch.teamClothAttr = batch.geometry.getAttribute('proxyTeamCloth') as THREE.InstancedBufferAttribute;
      batch.emissiveAttr = newEmissiveAttr;

      const newDepthMaterial = this.createSkinnedDepthMaterial(batch.boneTextureUniform, batch.bindMatrixUniform);
      newMesh.customDepthMaterial = newDepthMaterial;
      newMesh.castShadow = this.skinnedShadows;
      newMesh.receiveShadow = this.skinnedShadows;
      batch.depthMaterial.dispose();
      batch.depthMaterial = newDepthMaterial;
    }

    this.group.remove(oldMesh);
    oldMesh.dispose();
    batch.mesh = newMesh;
    batch.capacity = newCapacity;
  }
}
