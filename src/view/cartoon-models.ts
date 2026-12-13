import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { type Unit } from '../game/core';
import { cloneRuntimeModel, mergeSkinnedMeshes, type PipelineAsset, type RuntimeAssets } from './asset-loader';
import { assetForKeep, assetForKind, assetForStructure, characterPropNodes, GATE_ASSETS, HORSE_MODEL_SCALE, HORSE_YAW_CORRECTION, meleeAnimationTiming } from './graphics';
import { STRUCTURES, type StructureId } from '../game/structures';
import { unitDefinition, unitDefinitionWithFlag } from '../game/units';
import { addKeepHeraldicBanner, addShieldEmblem, createHeraldicBanner } from './heraldic-textures';
import type { StructureDamageStage } from './structure-damage';
import { teamClothColor, teamHex } from './team-palette';
import { WORLD_PALETTE as W } from './terrain-palette';
import {
  PIPELINE_GATE_OPEN_ASSET,
  PIPELINE_GATE_STAGES,
  PIPELINE_KEEP_STAGES,
  pipelineAssetForKind,
  pipelineAssetForStructure,
  pipelineAttachmentTransform,
  pipelineClipAliases,
  pipelineKeepFitWidth,
  PIPELINE_LOD_DISTANCES,
  pipelineStaticFitTransform,
  pipelineStructureFitWidth,
  pipelineTeamMaskShaderSnippet,
  resolvePipelineAttachments,
  retimePipelineClip,
  type PipelineStaticFit,
  type PipelineStaticFitTransform,
} from './pipeline-assets';

export interface UnitRig {
  root: THREE.Group; body: THREE.Group; head: THREE.Group; leftArm: THREE.Group; rightArm: THREE.Group;
  legs: THREE.Group[]; cloak?: THREE.Group; sword?: THREE.Group; bow?: THREE.Group;
  mixer?: THREE.AnimationMixer; actions?: Map<string, THREE.AnimationAction>; activeClip?: string;
  horse?: THREE.Group; horseMixer?: THREE.AnimationMixer; horseActions?: Map<string, THREE.AnimationAction>; horseActiveClip?: string;
  horseBack?: THREE.Object3D; riderMount?: THREE.Group; rider?: THREE.Group;
}

function fallbackMesh(parent: THREE.Object3D, geometry: THREE.BufferGeometry, color: string, position: [number, number, number], scale: [number, number, number]) {
  const material = new THREE.MeshStandardMaterial({ color, roughness: 0.78 });
  material.userData.ownedRuntimeMaterial = true;
  geometry.userData.ownedRuntimeGeometry = true;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(...position); mesh.scale.set(...scale); mesh.userData.ownedGeometry = true; parent.add(mesh);
  return mesh;
}

/** Readable low-poly troop art used when the runtime model pack cannot load. */
export function createFallbackTroop(u: Unit): UnitRig {
  const definition = unitDefinition(u.kind), root = new THREE.Group();
  const team = teamHex(u.team);
  const scale = definition.flags.boss ? 2.5 : (definition.model.scale ?? 1);
  const body = new THREE.Group(), head = new THREE.Group(), leftArm = new THREE.Group(), rightArm = new THREE.Group();
  const legs = [new THREE.Group(), new THREE.Group()];
  root.add(body, head, leftArm, rightArm, ...legs);
  fallbackMesh(body, new THREE.BoxGeometry(0.72, 0.88, 0.42), team, [0, 1.22, 0], [1, 1, 1]);
  fallbackMesh(head, new THREE.SphereGeometry(0.27, 10, 7), '#d5a174', [0, 1.92, 0], [1, 1.05, 0.9]);
  fallbackMesh(head, new THREE.BoxGeometry(0.62, 0.14, 0.54), '#5a4333', [0, 2.1, 0], [1, 1, 1]);
  leftArm.position.set(-0.46, 1.65, 0); rightArm.position.set(0.46, 1.65, 0);
  fallbackMesh(leftArm, new THREE.BoxGeometry(0.22, 0.76, 0.24), team, [0, -0.36, 0], [1, 1, 1]);
  fallbackMesh(rightArm, new THREE.BoxGeometry(0.22, 0.76, 0.24), team, [0, -0.36, 0], [1, 1, 1]);
  for (let index = 0; index < legs.length; index++) {
    legs[index].position.set(index ? 0.2 : -0.2, 0.74, 0);
    fallbackMesh(legs[index], new THREE.BoxGeometry(0.23, 0.76, 0.28), '#4b5360', [0, -0.35, 0], [1, 1, 1]);
    fallbackMesh(legs[index], new THREE.BoxGeometry(0.38, 0.16, 0.48), '#4b3b2d', [0, -0.72, 0.07], [1, 1, 1]);
  }
  root.scale.setScalar(scale);
  return { root, body, head, leftArm, rightArm, legs };
}

/** Low-poly structure art keeps the match readable when the runtime pack is unavailable. */
export function createFallbackBuilding(team: number, scale = 1) {
  const root = new THREE.Group(), color = teamHex(team);
  fallbackMesh(root, new THREE.BoxGeometry(1.35, 0.72, 1.2), W.ashStone, [0, 0.42, 0], [1, 1, 1]);
  fallbackMesh(root, new THREE.BoxGeometry(1.08, 0.68, 0.94), W.timber, [0, 1.08, 0], [1, 1, 1]);
  fallbackMesh(root, new THREE.ConeGeometry(0.9, 0.64, 4), color, [0, 1.74, 0], [1, 1, 1]).rotation.y = Math.PI / 4;
  fallbackMesh(root, new THREE.BoxGeometry(0.2, 0.42, 0.08), W.darkTimber, [0, 0.67, 0.49], [1, 1, 1]);
  fallbackMesh(root, new THREE.BoxGeometry(0.09, 0.72, 0.09), color, [-0.45, 2.03, 0], [1, 1, 1]);
  fallbackMesh(root, new THREE.BoxGeometry(0.52, 0.27, 0.05), color, [-0.19, 2.22, 0], [1, 1, 1]);
  root.scale.setScalar(scale);
  return root;
}

function gateModelSpec() { return unitDefinitionWithFlag('gate').model; }

export function createFallbackGate(open: boolean, team: number, tower = false) {
  const root = new THREE.Group(), teamColor = teamHex(team);
  const addWall = (x: number, width: number) => {
    const span = fallbackMesh(root, new THREE.BoxGeometry(width, 3.4, 1.2), W.ashStone, [x, 1.7, 0], [1, 1, 1]);
    span.userData.structureSpan = true;
  };
  const half = gateModelSpec().shadowRadius!;
  if (open) {
    const width = half - 5, offset = half - width / 2;
    addWall(-offset, width); addWall(offset, width);
  } else addWall(0, half * 2);
  if (tower) for (const x of [2 - half, half - 2]) {
    fallbackMesh(root, new THREE.BoxGeometry(3.8, 7.5, 3.4), W.ashStone, [x, 3.75, 0], [1, 1, 1]);
    fallbackMesh(root, new THREE.ConeGeometry(2.6, 2, 4), teamColor, [x, 8.5, 0], [1, 1, 1]);
  }
  root.userData.open = open; root.userData.tower = tower;
  return root;
}

export function createAssetTroop(assets: RuntimeAssets | undefined, u: Unit): UnitRig {
  const definition = unitDefinition(u.kind);
  if (definition.model.type !== 'character') throw new Error(`Unit kind "${u.kind}" does not use a character model`);
  const pipelineAsset = assets && pipelineAssetForKind(u.kind, assets);
  if (pipelineAsset) {
    const pipelineRig = createPipelineTroop(pipelineAsset, u, definition.model.scale ?? 1, assets);
    if (pipelineRig) return pipelineRig;
  }
  const key = definition.model.asset;
  const source = assets?.characters[key];
  if (!source || !assets) return createFallbackTroop(u);
  const choice = assetForKind(u.kind);
  const root = cloneRuntimeModel(source, teamHex(u.team), choice.scale ?? 1, undefined, assets.characterTeamMeshes[key]);
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const name = object.name.toLowerCase();
    if (!/(sword|shield|crossbow|axe|cape)/.test(name)) return;
    const visible = characterPropNodes(u.kind).includes(object.name);
    object.visible = visible;
  });
  addShieldEmblem(root, u.team);
  if (definition.model.weapon === 'musket') {
    const hand = root.getObjectByName('handslotr') ?? root.getObjectByName('handr');
    if (!hand) return createFallbackTroop(u);
    const musket = new THREE.Group(); musket.name = 'procedural_musket'; musket.position.set(0.15, -0.15, 0.28); musket.rotation.set(0, 0, -0.18);
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 1.25), new THREE.MeshStandardMaterial({ color: '#70472f' })); stock.position.z = 0.52;
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.3, 8), new THREE.MeshStandardMaterial({ color: '#b7c1c7', metalness: 0.55, roughness: 0.35 })); barrel.rotation.x = Math.PI / 2; barrel.position.z = -0.1;
    for (const prop of [stock, barrel]) { prop.userData.ownedGeometry = true; prop.material.userData.ownedRuntimeMaterial = true; }
    musket.add(stock, barrel); hand.add(musket);
  }
  root.updateMatrixWorld(true);
  const bodyBounds = new THREE.Box3();
  root.traverse(object => { if (object instanceof THREE.SkinnedMesh) bodyBounds.union(new THREE.Box3().setFromObject(object)); });
  if (Number.isFinite(bodyBounds.min.y)) root.position.y -= bodyBounds.min.y;
  mergeSkinnedMeshes(root);
  const body = new THREE.Group(); root.add(body);
  const mixer = new THREE.AnimationMixer(root);
  const actions = new Map(assets.animations.map(clip => [clip.name, mixer.clipAction(clip)]));
  return { root, body, head: new THREE.Group(), leftArm: new THREE.Group(), rightArm: new THREE.Group(), legs: [], mixer, actions };
}

export class PipelineBodyLod extends THREE.LOD {
  private readonly proxies: THREE.Object3D[];
  private readonly meshes: THREE.SkinnedMesh[];

  constructor(meshes: readonly THREE.SkinnedMesh[]) {
    super();
    this.autoUpdate = true;
    this.meshes = [...meshes];
    this.proxies = meshes.map((mesh, index) => {
      const proxy = new THREE.Object3D();
      proxy.visible = index === 0;
      mesh.visible = index === 0;
      this.addLevel(proxy, PIPELINE_LOD_DISTANCES[index] ?? 0);
      return proxy;
    });
  }

  override update(camera: THREE.Camera): void {
    super.update(camera);
    for (let index = 0; index < this.meshes.length; index++) {
      this.meshes[index].visible = this.proxies[index].visible;
    }
  }
}

function createPipelineTroop(
  asset: NonNullable<ReturnType<typeof pipelineAssetForKind>>,
  u: Unit,
  scale: number,
  assets?: Pick<RuntimeAssets, 'pipeline' | 'pipelineAttachments' | 'pipelineClipTimings'>,
): UnitRig | undefined {
  const lodRoots = asset.lods.map(source => cloneSkinned(source) as THREE.Group) as [THREE.Group, THREE.Group, THREE.Group];
  const meshes = lodRoots.map(root => {
    let found: THREE.SkinnedMesh | undefined;
    root.traverse(object => { if (!found && object instanceof THREE.SkinnedMesh) found = object; });
    return found;
  }) as [THREE.SkinnedMesh | undefined, THREE.SkinnedMesh | undefined, THREE.SkinnedMesh | undefined];
  if (meshes.some(mesh => !mesh)) return undefined;
  const bodyMeshes = meshes as [THREE.SkinnedMesh, THREE.SkinnedMesh, THREE.SkinnedMesh];
  const bonesByName = new Map<string, THREE.Bone>();
  lodRoots[0].traverse(object => { if ((object as THREE.Bone).isBone) bonesByName.set(object.name, object as THREE.Bone); });

  for (let index = 0; index < bodyMeshes.length; index++) {
    const mesh = bodyMeshes[index];
    if (index > 0) {
      const sharedBones = mesh.skeleton.bones.map(bone => bonesByName.get(bone.name));
      if (sharedBones.some(bone => !bone)) return undefined;
      const inverses = mesh.skeleton.boneInverses.map(matrix => matrix.clone());
      mesh.bind(new THREE.Skeleton(sharedBones as THREE.Bone[], inverses), mesh.bindMatrix.clone());
    }
    const original = mesh.material as THREE.Material | THREE.Material[];
    const isMaterialArray = Array.isArray(original);
    const materials = (isMaterialArray ? original : [original]).map(material => {
      const owned = material.clone();
      owned.userData.ownedRuntimeMaterial = true;
      const mask = asset.masks?.[index];
      if (owned instanceof THREE.MeshStandardMaterial && mask) addPipelineTeamMask(owned, mask, teamClothColor(u.team));
      return owned;
    });
    mesh.material = (isMaterialArray ? materials : materials[0]) as THREE.Material | THREE.Material[];
  }

  const bodyLod = new PipelineBodyLod(bodyMeshes);
  for (let index = 0; index < bodyMeshes.length; index++) {
    const mesh = bodyMeshes[index];
    mesh.userData.instanceProxy = true;
    mesh.userData.proxyBatchKey = `${asset.entity}|lod${index}`;
    mesh.userData.proxyTeamCloth = new THREE.Color(teamClothColor(u.team));
    mesh.userData.proxyLod = bodyLod;
  }
  const root = new THREE.Group();
  root.add(bodyLod, ...lodRoots);
  root.scale.setScalar(scale);
  root.updateMatrixWorld(true);
  const bodyBounds = new THREE.Box3();
  for (const mesh of bodyMeshes) bodyBounds.union(new THREE.Box3().setFromObject(mesh));
  if (Number.isFinite(bodyBounds.min.y)) root.position.y -= bodyBounds.min.y;
  root.updateMatrixWorld(true);

  if (assets) {
    const boneScale = new THREE.Vector3();
    const rawSize = new THREE.Vector3();
    const teamColor = teamClothColor(u.team);
    for (const { attachment, prop } of resolvePipelineAttachments(asset.entity, assets)) {
      const hasSkinnedProp = prop.lods.some(lodRoot => {
        let found = false;
        lodRoot.traverse(object => { if (object instanceof THREE.SkinnedMesh) found = true; });
        return found;
      });
      if (hasSkinnedProp) continue;
      const bone = bonesByName.get(THREE.PropertyBinding.sanitizeNodeName(attachment.bone)) ?? bonesByName.get(attachment.bone);
      if (!bone) continue;
      new THREE.Box3().setFromObject(prop.lods[0]).getSize(rawSize);
      bone.getWorldScale(boneScale);
      const boneWorldScale = (Math.abs(boneScale.x) + Math.abs(boneScale.y) + Math.abs(boneScale.z)) / 3;
      const transform = pipelineAttachmentTransform(attachment, [rawSize.x, rawSize.y, rawSize.z], boneWorldScale);
      if (!transform) continue;
      const propLod = new THREE.LOD();
      propLod.autoUpdate = true;
      prop.lods.forEach((source, index) => {
        const clone = source.clone(true);
        clone.traverse(object => {
          if (!(object instanceof THREE.Mesh)) return;
          object.userData.instanceProxy = true;
          const original = object.material as THREE.Material | THREE.Material[];
          const isMaterialArray = Array.isArray(original);
          const materials = (isMaterialArray ? original : [original]).map((material, materialIndex) =>
            getSharedPipelinePropMaterial(material, prop.entity, index, materialIndex, prop.masks?.[index], teamColor),
          );
          object.material = (isMaterialArray ? materials : materials[0]) as THREE.Material | THREE.Material[];
        });
        propLod.addLevel(clone, PIPELINE_LOD_DISTANCES[index]);
      });
      propLod.position.set(...transform.position);
      propLod.rotation.set(...transform.rotationRad);
      propLod.scale.setScalar(transform.scale);
      bone.add(propLod);
    }
  }

  const definition = unitDefinition(u.kind);
  const canMelee = definition.attack.style === 'melee' || definition.attack.style === 'variable';
  const meleeTiming = canMelee ? meleeAnimationTiming(u.kind) : undefined;
  const entityTimings = assets?.pipelineClipTimings?.[asset.entity];
  const mixer = new THREE.AnimationMixer(root);
  const clips = asset.animations.map(clip => {
    const timing = entityTimings?.[clip.name];
    const isMeleeClip = canMelee && (clip.name === '1H_Melee_Attack_Chop' || clip.name === '2H_Melee_Attack_Slice' || clip.name === asset.attackClip);
    const target = isMeleeClip && meleeTiming
      ? { contactTime: meleeTiming.clipContactTime, duration: meleeTiming.clipDuration }
      : undefined;
    return retimePipelineClip(asset.entity, clip, timing, target);
  });
  const actions = new Map(clips.map(clip => [clip.name, mixer.clipAction(clip)]));
  for (const [alias, target] of Object.entries(pipelineClipAliases(clips.map(clip => clip.name), asset.attackClip))) {
    const action = target ? actions.get(target) : undefined;
    if (action) actions.set(alias, action);
  }
  return { root, body: new THREE.Group(), head: new THREE.Group(), leftArm: new THREE.Group(), rightArm: new THREE.Group(), legs: [], mixer, actions };
}

const pipelinePropMaterialCache = new WeakMap<THREE.Material, Map<string, THREE.Material>>();

function getSharedPipelinePropMaterial(
  source: THREE.Material,
  propEntity: string,
  lodIndex: number,
  materialIndex: number,
  mask: THREE.Texture | undefined,
  teamColor: string,
): THREE.Material {
  let byKey = pipelinePropMaterialCache.get(source);
  if (!byKey) {
    byKey = new Map();
    pipelinePropMaterialCache.set(source, byKey);
  }
  const key = `${propEntity}|${lodIndex}|${materialIndex}|${mask?.uuid ?? 'no-mask'}|${teamColor}`;
  let cached = byKey.get(key);
  if (!cached) {
    cached = source.clone();
    cached.userData = { ...source.userData, sharedRuntimeMaterial: true };
    delete cached.userData.ownedRuntimeMaterial;
    if (cached instanceof THREE.MeshStandardMaterial && mask) addPipelineTeamMask(cached, mask, teamColor);
    byKey.set(key, cached);
  }
  return cached;
}

const SADDLE_BLANKET_GEOMETRY = new THREE.BoxGeometry(0.75, 0.08, 1.1);
const SADDLE_BLANKET_MATERIAL = new THREE.MeshStandardMaterial({ color: '#ffffff' });
SADDLE_BLANKET_MATERIAL.userData.sharedRuntimeMaterial = true;

function addPipelineTeamMask(material: THREE.MeshStandardMaterial, mask: THREE.Texture, teamColor: string) {
  const previousCompile = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    previousCompile.call(material, shader, renderer);
    shader.uniforms.uTeamMask = { value: mask };
    shader.uniforms.uTeamCloth = { value: new THREE.Color(teamColor) };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uTeamMask;\nuniform vec3 uTeamCloth;')
      .replace('#include <map_fragment>', pipelineTeamMaskShaderSnippet());
  };
  const previousCacheKey = material.customProgramCacheKey.bind(material);
  material.customProgramCacheKey = () => `${previousCacheKey()}|pipeline-team-mask-v1`;
  material.needsUpdate = true;
}

export const PIPELINE_RIDER_POSE: {
  upperLeg: readonly [number, number, number];
  lowerLeg: readonly [number, number, number];
} = {
  upperLeg: [-1.4, 0, 0],
  lowerLeg: [1.6, 0, 0],
};

export const PIPELINE_RIDER_OFFSET: readonly [number, number, number] = [0, -0.1, 0.05];
const KAYKIT_RIDER_OFFSET: readonly [number, number, number] = [0, -0.1, 0.05];

/** Cavalry seam: Phase 4B seats this rig on the Quaternius horse. */
export function createCavalry(assets: RuntimeAssets | undefined, u: Unit): UnitRig {
  if (!assets?.horse) return createFallbackTroop(u);
  const rider = createAssetTroop(assets, u);
  const horse = cloneRuntimeModel(assets.horse, '#ffffff', HORSE_MODEL_SCALE);
  const horseBody = new THREE.Box3();
  horse.traverse(object => {
    if (!(object instanceof THREE.SkinnedMesh)) return;
    horseBody.union(new THREE.Box3().setFromObject(object));
    if (!Array.isArray(object.material) && object.material instanceof THREE.MeshStandardMaterial) {
      object.userData.instanceProxy = true;
      object.userData.proxyBatchKey = `horse|${object.name}`;
    }
  });
  if (Number.isFinite(horseBody.min.y)) horse.position.y -= horseBody.min.y;
  const back = horse.getObjectByName('Torso3') ?? horse.getObjectByName('Torso2') ?? horse.getObjectByName('Back');
  if (!back) return createFallbackTroop(u);
  const mount = new THREE.Group(); mount.name = 'rider_mount'; mount.add(rider.root);
  rider.root.visible = true; rider.root.matrixAutoUpdate = true; rider.root.matrixWorldAutoUpdate = true;
  const isPipelineRider = rider.root.children.some(child => child instanceof PipelineBodyLod);
  rider.root.position.set(...(isPipelineRider ? PIPELINE_RIDER_OFFSET : KAYKIT_RIDER_OFFSET));
  mount.rotation.set(0, 0, 0);
  const blanket = new THREE.Mesh(SADDLE_BLANKET_GEOMETRY, SADDLE_BLANKET_MATERIAL);
  blanket.name = 'team_saddle_blanket'; blanket.position.set(0, 0.2, 0);
  blanket.userData.proxyColor = new THREE.Color(teamHex(u.team)); blanket.userData.instanceProxy = true;
  mount.add(blanket);
  const carrier = new THREE.Group(); carrier.name = 'cavalry_rig'; carrier.add(horse, mount); horse.rotation.y = HORSE_YAW_CORRECTION;
  carrier.updateMatrixWorld(true); syncCavalryMount({ root: carrier, horseBack: back, riderMount: mount }); poseCavalryRider(rider.root); rider.root.updateMatrixWorld(true);
  const mixer = new THREE.AnimationMixer(horse);
  const actions = new Map(assets.horseAnimations.map(clip => [clip.name, mixer.clipAction(clip)]));
  return { ...rider, root: carrier, horse, horseMixer: mixer, horseActions: actions, horseBack: back, riderMount: mount, rider: rider.root };
}

export function poseCavalryRider(root: THREE.Group) {
  // GLTFLoader sanitizes upperleg.l/lowerleg.l to upperlegl/lowerlegl.
  // Apply after every mixer update because the locomotion clips key these bones.
  for (const name of ['upperlegl', 'upperlegr']) root.getObjectByName(name)?.rotation.set(-1.15, 0, 0);
  for (const name of ['lowerlegl', 'lowerlegr']) root.getObjectByName(name)?.rotation.set(1.55, 0, 0);
  for (const name of ['mixamorigLeftUpLeg', 'mixamorigRightUpLeg']) root.getObjectByName(name)?.rotation.set(...PIPELINE_RIDER_POSE.upperLeg);
  for (const name of ['mixamorigLeftLeg', 'mixamorigRightLeg']) root.getObjectByName(name)?.rotation.set(...PIPELINE_RIDER_POSE.lowerLeg);
}

const cavalryPoint = new THREE.Vector3();
export function syncCavalryMount(rig: Pick<UnitRig, 'root' | 'horseBack' | 'riderMount'>) {
  if (!rig.horseBack || !rig.riderMount) return;
  rig.root.updateMatrixWorld(true);
  rig.horseBack.getWorldPosition(cavalryPoint);
  rig.riderMount.position.copy(rig.root.worldToLocal(cavalryPoint));
  rig.riderMount.rotation.set(0, 0, 0);
  rig.riderMount.updateMatrix();
}

/** Mesh bounds in this root's local space, without changing shared geometries or assets. */
function localMeshBounds(root: THREE.Object3D) {
  root.updateMatrixWorld(true);
  const inverseRoot = root.matrixWorld.clone().invert(), bounds = new THREE.Box3();
  const include = (object: THREE.Object3D) => {
    if (!object.visible) return;
    if (object instanceof THREE.Mesh) {
      const positions = object.geometry.getAttribute('position');
      if (positions) {
        const meshToRoot = inverseRoot.clone().multiply(object.matrixWorld);
        bounds.union(new THREE.Box3().setFromBufferAttribute(positions as THREE.BufferAttribute).applyMatrix4(meshToRoot));
      }
    }
    for (const child of object.children) include(child);
  };
  include(root);
  return bounds;
}

export function createAssetBuilding(assets: RuntimeAssets | undefined, asset: string, team: number, scale = 1, props: string[] = []) {
  const source = assets?.buildings[asset];
  if (!source || !assets) {
    const fallback = createFallbackBuilding(team, scale);
    if (props.includes('heraldic_banner')) addKeepHeraldicBanner(fallback, team);
    return fallback;
  }
  const color = teamHex(team);
  const root = cloneRuntimeModel(source, color, scale, assets.teamUvRegions[asset]);
  muteStructureSurfaces(root);
  const buildingRoof = localMeshBounds(root).max.y;
  if (props.includes('heraldic_banner')) addKeepHeraldicBanner(root, team);
  const towerSupports: { x: number; top: number }[] = [];
  if (props.includes('tier_towers')) {
    const tower = assets.buildings.building_tower_A;
    if (tower) for (const x of [-0.72, 0.72]) {
      const model = cloneRuntimeModel(tower, color, 0.7, assets.teamUvRegions.building_tower_A);
      muteStructureSurfaces(model);
      model.position.set(x, 0, 0); model.userData.tierTower = true;
      const towerBounds = localMeshBounds(model);
      towerSupports.push({ x, top: model.position.y + towerBounds.max.y * model.scale.y });
      root.add(model);
    }
  }
  if (props.includes('tier_flags')) {
    const height = 0.9;
    const supports = towerSupports.length ? towerSupports : [-0.62, 0.62].map(x => ({ x, top: buildingRoof }));
    for (const support of supports) {
      const flag = createHeraldicBanner(team, height);
      flag.userData.tierFlag = true; flag.position.set(support.x, support.top, 0); root.add(flag);
    }
  }
  return root;
}

export function createAssetGate(assets: RuntimeAssets | undefined, open: boolean, team: number, tower = false) {
  const gateModel = gateModelSpec();
  const key = gateModel.variantAssets?.[open ? 'open' : 'closed'] ?? (open ? GATE_ASSETS.gate : GATE_ASSETS.wall), source = assets?.gates[key];
  if (!source || !assets) return createFallbackGate(open, team, tower);
  const color = teamHex(team);
  const wall = cloneRuntimeModel(source, color, 1);
  wall.userData.structureSpan = true;
  muteStructureSurfaces(wall);
  // Fit the two-unit wall to the model's authored shadow before fitting the whole gate to its lane.
  wall.scale.set(gateModel.shadowRadius!, 4, 1);
  const root = new THREE.Group(); root.add(wall);
  if (tower) {
    const towerSource = assets.buildings.building_tower_A;
    if (towerSource) for (const x of [-8, 8]) { const model = cloneRuntimeModel(towerSource, color, 1.15, assets.teamUvRegions.building_tower_A); muteStructureSurfaces(model); model.position.x = x; root.add(model); }
  }
  root.userData.open = open;
  root.userData.tower = tower;
  return root;
}

function muteStructureSurfaces(root: THREE.Object3D) {
  const ash = new THREE.Color(W.ashStone);
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      if (material.userData.sharedRuntimeMaterial || !('color' in material)) continue;
      (material as THREE.MeshStandardMaterial).color.lerp(ash, 0.62);
      if ('roughness' in material) (material as THREE.MeshStandardMaterial).roughness = Math.max((material as THREE.MeshStandardMaterial).roughness, 0.78);
      if ('metalness' in material) (material as THREE.MeshStandardMaterial).metalness = Math.min((material as THREE.MeshStandardMaterial).metalness, 0.2);
    }
  });
}

/** The boss uses the oversized Knight presentation until a dedicated golem pack is added. */
export function createBoss(assets: RuntimeAssets | undefined, u: Unit): UnitRig {
  const definition = unitDefinition(u.kind);
  if (!definition.flags.boss) throw new Error(`Unit kind "${u.kind}" is not configured as a boss`);
  if (!assets) return createFallbackTroop(u);
  const choice = assetForKind(u.kind);
  const source = assets.characters[choice.asset];
  if (!source) return createFallbackTroop(u);
  const root = cloneRuntimeModel(source, '#7f8990', choice.scale ?? 3, undefined, assets.characterTeamMeshes[choice.asset]);
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const name = object.name.toLowerCase();
    if (/(sword|shield|cape|axe|crossbow)/.test(name)) object.visible = /2h_sword/.test(name);
    const material = Array.isArray(object.material) ? object.material[0] : object.material;
    if (material instanceof THREE.MeshStandardMaterial) {
      material.map = null; material.color.set('#8d979e'); material.metalness = 0.18; material.roughness = 0.6; material.needsUpdate = true;
      material.emissive.set('#000000'); material.emissiveIntensity = 0;
    }
  });
  const headBone = root.getObjectByName('head');
  if (!headBone) return createFallbackTroop(u);
  const visorMaterial = new THREE.MeshBasicMaterial({ color: '#ff8a24', toneMapped: false });
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.16, 0.06), visorMaterial);
  visor.name = 'boss_orange_visor'; visor.position.set(0, 0.02, 0.38); visor.frustumCulled = true; visor.userData.ownedGeometry = true; visorMaterial.userData.ownedRuntimeMaterial = true; headBone.add(visor);
  root.updateMatrixWorld(true);
  const bounds = new THREE.Box3(); root.traverse(object => { if (object instanceof THREE.SkinnedMesh) bounds.union(new THREE.Box3().setFromObject(object)); });
  if (Number.isFinite(bounds.min.y)) root.position.y -= bounds.min.y;
  mergeSkinnedMeshes(root);
  const body = new THREE.Group(); root.add(body);
  const mixer = new THREE.AnimationMixer(root), actions = new Map(assets.animations.map(clip => [clip.name, mixer.clipAction(clip)]));
  return { root, body, head: new THREE.Group(), leftArm: new THREE.Group(), rightArm: new THREE.Group(), legs: [], mixer, actions };
}

interface StagedStructureModels {
  intact: THREE.Object3D;
  damaged: THREE.Object3D;
  critical: THREE.Object3D;
}

export function createPipelineStatic(
  asset: PipelineAsset,
  team: number | null,
  fit: PipelineStaticFit,
  sharedTransform?: PipelineStaticFitTransform,
): THREE.Group {
  const lodRoots = asset.lods.map(source => source.clone(true) as THREE.Group);
  const clothColor = teamClothColor(team !== null && team < 0 ? null : team);
  for (let index = 0; index < lodRoots.length; index++) {
    const lodRoot = lodRoots[index];
    lodRoot.visible = index === 0;
    const mask = asset.masks?.[index];
    lodRoot.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      const original = object.material as THREE.Material | THREE.Material[];
      const isMaterialArray = Array.isArray(original);
      const materials = (isMaterialArray ? original : [original]).filter(Boolean).map(material => {
        const owned = material.clone();
        owned.userData.ownedRuntimeMaterial = true;
        if (owned instanceof THREE.MeshStandardMaterial && mask) {
          addPipelineTeamMask(owned, mask, clothColor);
        }
        return owned;
      });
      object.material = (isMaterialArray ? materials : materials[0]) as THREE.Material | THREE.Material[];
    });
  }

  let transform = sharedTransform;
  if (!transform) {
    const rawBounds = localMeshBounds(lodRoots[0]);
    const rawSize = rawBounds.isEmpty() ? new THREE.Vector3(1, 1, 1) : rawBounds.getSize(new THREE.Vector3());
    transform = pipelineStaticFitTransform({ x: rawSize.x, z: rawSize.z }, fit);
  }

  const lod = new THREE.LOD();
  lod.autoUpdate = true;
  for (let index = 0; index < lodRoots.length; index++) {
    lod.addLevel(lodRoots[index], PIPELINE_LOD_DISTANCES[index] ?? 0);
  }
  lod.scale.setScalar(transform.scale);
  lod.rotation.y = transform.rotationY;

  const root = new THREE.Group();
  root.add(lod);
  root.updateMatrixWorld(true);
  const fittedBounds = localMeshBounds(root);
  if (!fittedBounds.isEmpty() && Number.isFinite(fittedBounds.min.y)) {
    lod.position.y -= fittedBounds.min.y;
  }
  root.updateMatrixWorld(true);
  return root;
}

export function setPipelineStructureStage(model: THREE.Object3D, stage: StructureDamageStage): void {
  const stages = model.userData.pipelineStages as StagedStructureModels | undefined;
  if (!stages) return;
  const target = stage === 'intact' ? stages.intact
    : stage === 'damaged' ? stages.damaged
    : stages.critical;
  for (const child of model.children) {
    if (child === stages.intact || child === stages.damaged || child === stages.critical) {
      child.visible = child === target;
    }
  }
}

function createPipelineStagedStatic(
  assets: RuntimeAssets,
  stageEntities: { intact: string; damaged: string; critical: string },
  team: number,
  fit: PipelineStaticFit,
): THREE.Group | undefined {
  const intactAsset = assets.pipeline?.[stageEntities.intact];
  if (!intactAsset) return undefined;
  const intactModel = createPipelineStatic(intactAsset, team, fit);
  const intactLod = intactModel.children.find((child): child is THREE.LOD => child instanceof THREE.LOD);
  const sharedTransform: PipelineStaticFitTransform | undefined = intactLod
    ? { scale: intactLod.scale.x, rotationY: intactLod.rotation.y }
    : undefined;

  const damagedAsset = assets.pipeline?.[stageEntities.damaged];
  const criticalAsset = assets.pipeline?.[stageEntities.critical];
  const damagedModel = damagedAsset ? createPipelineStatic(damagedAsset, team, fit, sharedTransform) : undefined;
  const criticalModel = criticalAsset ? createPipelineStatic(criticalAsset, team, fit, sharedTransform) : undefined;
  if (damagedModel) addKeepHeraldicBanner(damagedModel, team);
  if (criticalModel) addKeepHeraldicBanner(criticalModel, team);

  const root = new THREE.Group();
  root.add(intactModel);
  if (damagedModel) root.add(damagedModel);
  if (criticalModel) root.add(criticalModel);
  const stages: StagedStructureModels = {
    intact: intactModel,
    damaged: damagedModel ?? intactModel,
    critical: criticalModel ?? damagedModel ?? intactModel,
  };
  root.userData.pipelineStages = stages;
  setPipelineStructureStage(root, 'intact');
  return root;
}

export function createPipelineKeep(assets: RuntimeAssets | undefined, team: number, tier: number): THREE.Group {
  const choice = assetForKeep(tier);
  if (assets) {
    const kaykitSource = assets.buildings[choice.asset];
    const kaykitSize = kaykitSource ? localMeshBounds(kaykitSource).getSize(new THREE.Vector3()) : undefined;
    const width = pipelineKeepFitWidth(kaykitSize);
    const staged = createPipelineStagedStatic(assets, PIPELINE_KEEP_STAGES, team, { width });
    if (staged) return staged;
  }
  return createAssetBuilding(assets, choice.asset, team, 4.5, choice.props);
}

export function createPipelineStructure(
  assets: RuntimeAssets | undefined,
  structure: StructureId,
  level: number,
  team: number,
): THREE.Group {
  const choice = assetForStructure(structure, level);
  const pipelineAsset = assets ? pipelineAssetForStructure(structure, level, assets) : undefined;
  if (pipelineAsset) {
    const width = pipelineStructureFitWidth(structure);
    const model = createPipelineStatic(pipelineAsset, team, { width });
    if (choice.props?.includes('tier_flags')) {
      const roofBounds = localMeshBounds(model);
      const buildingRoof = Number.isFinite(roofBounds.max.y) ? roofBounds.max.y : STRUCTURES[structure].labelHeight;
      const offsetX = Math.min(0.62 * 4.4, width * 0.3);
      for (const x of [-offsetX, offsetX]) {
        const flag = createHeraldicBanner(team, 0.9 * 4.4);
        flag.userData.tierFlag = true;
        flag.position.set(x, buildingRoof, 0);
        model.add(flag);
      }
    }
    return model;
  }
  return createAssetBuilding(assets, choice.asset, team, 4.4, choice.props);
}

export function createPipelineGate(
  assets: RuntimeAssets | undefined,
  open: boolean,
  team: number,
  tower = false,
): THREE.Group {
  const fit: PipelineStaticFit = { width: gateModelSpec().shadowRadius! * 2, alignLongAxisToX: true };
  const finish = (root: THREE.Group) => {
    root.userData.open = open;
    root.userData.tower = tower;
    if (tower) {
      const towerSource = assets?.buildings.building_tower_A;
      if (towerSource) for (const x of [-8, 8]) {
        const model = cloneRuntimeModel(towerSource, teamHex(team), 1.15, assets.teamUvRegions.building_tower_A);
        muteStructureSurfaces(model);
        model.position.x = x;
        root.add(model);
      }
    }
    return root;
  };
  if (open) {
    const openAsset = assets?.pipeline?.[PIPELINE_GATE_OPEN_ASSET];
    if (openAsset) {
      const model = createPipelineStatic(openAsset, team, fit);
      for (const child of model.children) child.userData.structureSpan = true;
      return finish(model);
    }
  } else if (assets) {
    const staged = createPipelineStagedStatic(assets, PIPELINE_GATE_STAGES, team, fit);
    if (staged) {
      for (const child of staged.children) child.userData.structureSpan = true;
      return finish(staged);
    }
  }
  return createAssetGate(assets, open, team, tower);
}
