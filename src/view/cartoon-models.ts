import * as THREE from 'three';
import { TEAMS } from '../game/config';
import type { Unit } from '../game/types';
import { CartoonArt } from './cartoon-art';
import { cloneRuntimeModel, mergeSkinnedMeshes, type RuntimeAssets } from './asset-loader';
import { assetForKind, characterPropNodes, GATE_ASSETS } from './graphics';

export interface UnitRig {
  root: THREE.Group; body: THREE.Group; head: THREE.Group; leftArm: THREE.Group; rightArm: THREE.Group;
  legs: THREE.Group[]; horse?: THREE.Group; cloak?: THREE.Group; sword?: THREE.Group; bow?: THREE.Group;
  mixer?: THREE.AnimationMixer; actions?: Map<string, THREE.AnimationAction>; activeClip?: string;
}

export function createAssetTroop(assets: RuntimeAssets, u: Unit): UnitRig {
  const key = assetForKind(u.kind).asset;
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
  if (u.kind === 'musketeer') {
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
export function createCavalry(assets: RuntimeAssets, u: Unit): UnitRig { return createAssetTroop(assets, u); }

export function createAssetBuilding(assets: RuntimeAssets, asset: string, team: number, scale = 1, props: string[] = []) {
  const source = assets.buildings[asset];
  if (!source) throw new Error(`Missing building runtime asset "${asset}"`);
  const color = TEAMS[team]?.color ?? TEAMS[0].color;
  const root = cloneRuntimeModel(source, color, scale, assets.teamUvRegions[asset]);
  if (props.includes('tier_towers')) {
    const tower = assets.buildings.building_tower_A;
    if (tower) for (const x of [-0.72, 0.72]) { const model = cloneRuntimeModel(tower, color, 0.7, assets.teamUvRegions.building_tower_A); model.position.set(x * scale, 0, 0); root.add(model); }
  }
  if (props.includes('tier_flags')) {
    const material = new THREE.MeshStandardMaterial({ color });
    for (const x of [-0.62, 0.62]) { const flag = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.9, 0.08), material); flag.position.set(x * scale, 2.8 * scale, 0); flag.userData.ownedGeometry = true; root.add(flag); }
  }
  return root;
}

export function createAssetGate(assets: RuntimeAssets, open: boolean, team: number, tower = false) {
  const key = open ? GATE_ASSETS.gate : GATE_ASSETS.wall, source = assets.gates[key];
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

/** Temporary Phase 4A seam. Part B replaces this implementation with the Quaternius golem. */
export function createBoss(art: CartoonArt): UnitRig {
  const root = new THREE.Group(), body = art.group(root), torso = art.group(body);
  const head = art.group(body, 0, 4.45, 0.1), leftArm = art.group(body, -2.15, 3.65), rightArm = art.group(body, 2.15, 3.65);
  art.block(torso, '#7e90a3', [0, 2.85, 0], [3.5, 3.3, 2.2]);
  art.block(torso, '#acbec7', [0, 3.15, 1.12], [2.3, 1.5, 0.3]);
  art.shape(torso, art.rock, '#ffb85c', [0, 3.05, 1.42], [0.65, 0.78, 0.4]);
  art.block(torso, '#4f657e', [0, 1.65, 1.06], [3.2, 0.55, 0.38]);
  for (const x of [-1.3, 1.3]) art.block(torso, '#60758d', [x, 3.05, 0.7], [0.65, 1.48, 1.02]);
  art.block(head, '#9faeb9', [0, 0, 0], [1.92, 1.35, 1.48]);
  art.block(head, '#344660', [0, 0.05, 0.78], [1.65, 0.3, 0.17]);
  for (const x of [-0.46, 0.46]) art.block(head, '#ffd37c', [x, 0.05, 0.9], [0.36, 0.2, 0.16]);
  art.block(head, '#42526b', [0, -0.4, 0.77], [0.7, 0.17, 0.2]);
  for (const x of [-0.82, 0.82]) art.shape(head, art.cone, '#dae4dd', [x, 0.93, 0], [0.29, 1.2, 0.27], [0, 0, x * -0.45]);
  for (const arm of [leftArm, rightArm]) {
    art.shape(arm, art.rock, '#b1c2cc', [0, 0, 0], [1.15, 1.1, 1.15]);
    art.block(arm, '#788ba4', [0, -0.9, 0], [1.07, 1.88, 1.15]);
    art.block(arm, '#aebfca', [0, -2.05, 0.16], [1.58, 1.08, 1.46]);
    art.block(arm, '#edb159', [0, -1.02, 0.61], [0.3, 1.06, 0.12]); art.bake(arm);
  }
  const legs: THREE.Group[] = [];
  for (const x of [-0.91, 0.91]) {
    const leg = art.group(root, x, 1.5, 0);
    art.block(leg, '#61768f', [0, -0.39, 0], [1.16, 1.16, 1.28]);
    art.block(leg, '#a4b8c2', [0, -1.12, 0.26], [1.38, 0.72, 1.89]); art.bake(leg); legs.push(leg);
  }
  art.bake(torso); art.bake(head);
  return { root, body, head, leftArm, rightArm, legs };
}
