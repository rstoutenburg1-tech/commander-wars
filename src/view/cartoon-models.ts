import * as THREE from 'three';
import { TEAMS } from '../game/config';
import type { Unit } from '../game/types';
import { cloneRuntimeModel, mergeSkinnedMeshes, type RuntimeAssets } from './asset-loader';
import { assetForKind, characterPropNodes, GATE_ASSETS, HORSE_MODEL_SCALE, HORSE_YAW_CORRECTION } from './graphics';
import { unitDefinition } from '../game/unit-registry';

export interface UnitRig {
  root: THREE.Group; body: THREE.Group; head: THREE.Group; leftArm: THREE.Group; rightArm: THREE.Group;
  legs: THREE.Group[]; cloak?: THREE.Group; sword?: THREE.Group; bow?: THREE.Group;
  mixer?: THREE.AnimationMixer; actions?: Map<string, THREE.AnimationAction>; activeClip?: string;
  horse?: THREE.Group; horseMixer?: THREE.AnimationMixer; horseActions?: Map<string, THREE.AnimationAction>; horseActiveClip?: string;
  horseBack?: THREE.Object3D; riderMount?: THREE.Group; rider?: THREE.Group;
}

export function createAssetTroop(assets: RuntimeAssets, u: Unit): UnitRig {
  const definition = unitDefinition(u.kind);
  if (definition.model.type !== 'character') throw new Error(`Unit kind "${u.kind}" does not use a character model`);
  const key = definition.model.asset;
  const source = assets.characters[key];
  if (!source) throw new Error(`Missing character runtime asset "${key}" for unit kind "${u.kind}"`);
  const choice = assetForKind(u.kind);
  const root = cloneRuntimeModel(source, TEAMS[u.team]?.color ?? TEAMS[0].color, choice.scale ?? 1, undefined, assets.characterTeamMeshes[key]);
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const name = object.name.toLowerCase();
    if (!/(sword|shield|crossbow|axe|cape)/.test(name)) return;
    const visible = characterPropNodes(u.kind).includes(object.name);
    object.visible = visible;
  });
  if (definition.model.weapon === 'musket') {
    const hand = root.getObjectByName('handslotr') ?? root.getObjectByName('handr');
    if (!hand) throw new Error('Missing sanitized musket hand bone (expected handslotr or handr)');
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

/** Cavalry seam: Phase 4B seats this rig on the Quaternius horse. */
export function createCavalry(assets: RuntimeAssets, u: Unit): UnitRig {
  const rider = createAssetTroop(assets, u);
  const horse = cloneRuntimeModel(assets.horse, '#ffffff', HORSE_MODEL_SCALE);
  const horseBody = new THREE.Box3();
  horse.traverse(object => { if (object instanceof THREE.SkinnedMesh) horseBody.union(new THREE.Box3().setFromObject(object)); });
  if (Number.isFinite(horseBody.min.y)) horse.position.y -= horseBody.min.y;
  const back = horse.getObjectByName('Torso3') ?? horse.getObjectByName('Torso2') ?? horse.getObjectByName('Back');
  if (!back) throw new Error('Missing horse rider bone (expected Torso3, Torso2, or Back)');
  const mount = new THREE.Group(); mount.name = 'rider_mount'; mount.add(rider.root);
  rider.root.visible = true; rider.root.matrixAutoUpdate = true; rider.root.matrixWorldAutoUpdate = true;
  rider.root.position.set(0, -0.1, 0.05); mount.rotation.set(0, 0, 0);
  const blanket = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.08, 1.1), new THREE.MeshStandardMaterial({ color: TEAMS[u.team]?.color ?? TEAMS[0].color }));
  blanket.name = 'team_saddle_blanket'; blanket.position.set(0, 0.2, 0); blanket.userData.ownedGeometry = true; (blanket.material as THREE.Material).userData.ownedRuntimeMaterial = true; mount.add(blanket);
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

export function createAssetBuilding(assets: RuntimeAssets, asset: string, team: number, scale = 1, props: string[] = []) {
  const source = assets.buildings[asset];
  if (!source) throw new Error(`Missing building runtime asset "${asset}"`);
  const color = TEAMS[team]?.color ?? TEAMS[0].color;
  const root = cloneRuntimeModel(source, color, scale, assets.teamUvRegions[asset]);
  const buildingRoof = localMeshBounds(root).max.y;
  const towerSupports: { x: number; top: number }[] = [];
  if (props.includes('tier_towers')) {
    const tower = assets.buildings.building_tower_A;
    if (tower) for (const x of [-0.72, 0.72]) {
      const model = cloneRuntimeModel(tower, color, 0.7, assets.teamUvRegions.building_tower_A);
      model.position.set(x, 0, 0); model.userData.tierTower = true;
      const towerBounds = localMeshBounds(model);
      towerSupports.push({ x, top: model.position.y + towerBounds.max.y * model.scale.y });
      root.add(model);
    }
  }
  if (props.includes('tier_flags')) {
    const height = 0.9, material = new THREE.MeshStandardMaterial({ color });
    const supports = towerSupports.length ? towerSupports : [-0.62, 0.62].map(x => ({ x, top: buildingRoof }));
    for (const support of supports) {
      const flag = new THREE.Mesh(new THREE.BoxGeometry(0.08, height, 0.08), material);
      flag.name = 'tier_flag'; flag.position.set(support.x, support.top + height / 2, 0); flag.userData.ownedGeometry = true; root.add(flag);
    }
  }
  return root;
}

export function createAssetGate(assets: RuntimeAssets, open: boolean, team: number, tower = false) {
  const gateModel = unitDefinition('gate').model;
  const key = gateModel.variantAssets?.[open ? 'open' : 'closed'] ?? (open ? GATE_ASSETS.gate : GATE_ASSETS.wall), source = assets.gates[key];
  if (!source) throw new Error(`Missing gate runtime asset "${key}"`);
  const color = TEAMS[team]?.color ?? TEAMS[0].color;
  const wall = cloneRuntimeModel(source, color, 1);
  // KayKit's wall segment is two world units wide and 1.1 high; the
  // gameplay gate footprint is 26 units wide. Stretch only the wall axis and
  // height so the approach remains narrow and passable.
  wall.scale.set(13, 4, 1);
  const root = new THREE.Group(); root.add(wall);
  if (tower) {
    const towerSource = assets.buildings.building_tower_A;
    if (towerSource) for (const x of [-8, 8]) { const model = cloneRuntimeModel(towerSource, color, 1.15, assets.teamUvRegions.building_tower_A); model.position.x = x; root.add(model); }
  }
  root.userData.open = open;
  root.userData.tower = tower;
  return root;
}

/** The boss uses the oversized Knight presentation until a dedicated golem pack is added. */
export function createBoss(assets: RuntimeAssets, u: Unit): UnitRig {
  const definition = unitDefinition(u.kind);
  if (!definition.flags.boss) throw new Error(`Unit kind "${u.kind}" is not configured as a boss`);
  const choice = assetForKind(u.kind);
  const source = assets.characters[choice.asset];
  if (!source) throw new Error(`Missing character runtime asset "${choice.asset}" for boss`);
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
  if (!headBone) throw new Error('Missing boss head bone (expected head)');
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
