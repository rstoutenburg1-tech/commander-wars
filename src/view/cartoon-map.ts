import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { projectSegment, walkableOnMap, distance, type Point, type Territory } from '../game/core';
import { terrainKindAt, type MapDefinition } from '../game/maps';
import { terrainRelief, type TerrainRelief } from './terrain-relief';
import { addTerrainFeatures, drapeBaked, reliefGeometry, riverGeometry } from './terrain-mesh';
import { CartoonArt, PALETTE as C } from './cartoon-art';
import type { RuntimeAssets } from './asset-loader';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { createPipelineStatic } from './cartoon-models';
import { createHeraldicBanner, setHeraldicBannerOwner } from './heraldic-textures';
import { createDetailTexture, createGroundMaterial, createWaterMaterial, planGroundSplat } from './terrain-ground';
import { PIPELINE_RUIN_TOWER_ASSET, PIPELINE_RUIN_WALL_ASSET } from './pipeline-assets';
import { WORLD_PALETTE as W } from './terrain-palette';

const noise = (i: number) => { const a = Math.sin(i * 127.1 + 311.7) * 43758.5453; return a - Math.floor(a); };

function polygonGeometry(polygon: Point[]) {
  const shape = new THREE.Shape();
  polygon.forEach((point, index) => index ? shape.lineTo(point.x, -point.z) : shape.moveTo(point.x, -point.z));
  shape.closePath();
  return new THREE.ShapeGeometry(shape);
}

interface GroundTopPlane { x: number; z: number; width: number; depth: number; y: number; rotation: number }

function groundTopGeometry(planes: readonly GroundTopPlane[]) {
  const parts = planes.map(({ x, z, width, depth, y, rotation }) => {
    const geometry = new THREE.PlaneGeometry(width, depth, Math.max(1, Math.ceil(width / 8)), Math.max(1, Math.ceil(depth / 8)));
    geometry.rotateX(-Math.PI / 2);
    geometry.rotateY(rotation);
    geometry.translate(x, y, z);
    return geometry;
  });
  const merged = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  if (!merged) throw new Error('Could not merge the Map ground tops');
  merged.computeBoundingSphere();
  return merged;
}

function waterSurfaceGeometry(extent: number, ravines: readonly Point[][], relief?: TerrainRelief) {
  const parts: THREE.BufferGeometry[] = [new THREE.PlaneGeometry(extent * 2, extent * 2, 1, 1)];
  parts[0].rotateX(-Math.PI / 2);
  parts[0].translate(0, (relief?.minHeight ?? 0) - 2.235, 0);
  for (const polygon of ravines) {
    const geometry = polygonGeometry(polygon);
    geometry.rotateX(-Math.PI / 2);
    geometry.translate(0, 0.131, 0);
    if (relief) {
      const p = geometry.getAttribute('position');
      for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + relief.height(p.getX(i), p.getZ(i)));
    }
    parts.push(geometry);
  }
  if (relief) {
    for (const part of parts) part.getAttribute('uv').array.fill(0);
    const river = riverGeometry(relief);
    if (river) parts.push(river);
  }
  const merged = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  if (!merged) throw new Error('Could not merge the Map water surface');
  merged.computeBoundingSphere();
  return merged;
}

export interface CartoonMapScene extends THREE.Group {
  setLowDetail(low: boolean): void;
  syncTerritoryBanners(territories: readonly Territory[]): void;
}

export function createCartoonMap(art: CartoonArt, mapDefinition: MapDefinition, assets?: RuntimeAssets) {
  const root = new THREE.Group() as CartoonMapScene, floor = art.group(root), decor = art.group(root), gltfDecor = new THREE.Group();
  floor.userData.shadowGroup = 'ground';
  decor.userData.shadowGroup = 'environment';
  floor.userData.drawCallCategory = 'terrain';
  decor.userData.drawCallCategory = 'decor';
  decor.userData.decor = true;
  gltfDecor.userData.decor = true; gltfDecor.userData.shadowGroup = 'environment'; gltfDecor.userData.drawCallCategory = 'decor'; root.userData.gltfDecor = gltfDecor; root.add(gltfDecor);
  const { size, arena, lanes, merchant, boss } = mapDefinition;
  const relief = terrainRelief(mapDefinition);
  const open = (x: number, z: number) => terrainKindAt(mapDefinition, x, z) === 'open';
  // Extend both water layers beyond the edge for the widest camera view.
  const waterExtent = size.half * 3.08;
  if (!relief) {
    art.shape(floor, art.box, W.water, [0, -2.75, 0], [waterExtent * 2, 1, waterExtent * 2]);
    // A low silt shelf marks the square map edge against the darker water.
    const edge = size.half + 1;
    art.shape(floor, art.box, W.siltBank, [0, -2.1, -edge], [size.half * 2 + 4, 0.18, 1.8]);
    art.shape(floor, art.box, W.siltBank, [0, -2.1, edge], [size.half * 2 + 4, 0.18, 1.8]);
    art.shape(floor, art.box, W.siltBank, [-edge, -2.1, 0], [1.8, 0.18, size.half * 2 + 4]);
    art.shape(floor, art.box, W.siltBank, [edge, -2.1, 0], [1.8, 0.18, size.half * 2 + 4]);
  }
  const groundTops: GroundTopPlane[] = [];
  const island = (x: number, z: number, sx: number, sz: number, rotation = 0) => {
    art.shape(floor, art.box, W.siltBank, [x, -2.1, z], [sx + 1.6, 0.18, sz + 1.6], [0, rotation, 0]);
    art.shape(floor, art.box, W.darkOlive, [x, -1.3, z], [sx, 2.5, sz], [0, rotation, 0]);
    art.shape(floor, art.box, W.mossOlive, [x, -0.17, z], [sx - 0.12, 0.45, sz - 0.12], [0, rotation, 0]);
  };
  if (!relief) {
    for (const lane of lanes) {
      const x = (lane.from.x + lane.to.x) / 2, z = (lane.from.z + lane.to.z) / 2;
      const length = Math.hypot(lane.from.x - lane.to.x, lane.from.z - lane.to.z), angle = Math.atan2(lane.to.x - lane.from.x, lane.to.z - lane.from.z);
      island(x, z, lane.width, length + 3, angle);
      // Stop the four raised lane tops before their shared arena junction; the lower arena top fills it.
      const trim = Math.min(lane.width * 0.8, length * 0.2), topLength = length + 2.6 - trim;
      const centerOffset = (trim + 1.3) / 2;
      const directionX = (lane.to.x - lane.from.x) / length, directionZ = (lane.to.z - lane.from.z) / length;
      groundTops.push({
        x: x - directionX * centerOffset, z: z - directionZ * centerOffset,
        width: lane.width - 0.4, depth: topLength, y: 0.101, rotation: angle,
      });
    }
    island(arena.x, arena.z, arena.half * 2, arena.half * 2);
    groundTops.push({ x: arena.x, z: arena.z, width: arena.half * 2 - 0.4, depth: arena.half * 2 - 0.4, y: 0.121, rotation: 0 });
  }
  const territoryBanners: { site: number; banner: THREE.Group }[] = [];
  mapDefinition.territories.forEach(({ base: b, site, wallSides, flagPositions }) => {
    if (!relief) island(b.x, b.z, b.half * 2, b.half * 2);
    if (!relief) groundTops.push({ x: b.x, z: b.z, width: b.half * 2 - 0.4, depth: b.half * 2 - 0.4, y: 0.141, rotation: 0 });
    // Interlocking pavers connect the production buildings without hiding the grass.
    for (let p = -b.half + 9; p <= b.half - 9; p += 3) {
      const color = p % 2 ? W.ashStone : W.dryOchre;
      if (relief) {
        if (open(b.x + p, b.z)) art.shape(floor, art.box, color, [b.x + p, 0, b.z], [2.7, 0.09, 3.5]);
        if (open(b.x, b.z + p)) art.shape(floor, art.box, color, [b.x, 0, b.z + p], [3.5, 0.08, 2.7]);
      } else {
        art.block(floor, color, [b.x + p, 0.19, b.z], [2.7, 0.17, 3.5]);
        art.block(floor, color, [b.x, 0.18, b.z + p], [3.5, 0.17, 2.7]);
      }
    }
    const { x: dx, z: dz } = wallSides;
    for (let p = -b.half + 4; p <= b.half - 4; p += 5.5) {
      for (const axis of [0, 1]) {
        const x = axis ? b.x + dx * (b.half - 2) : b.x + p, z = axis ? b.z + p : b.z + dz * (b.half - 2);
        if (!open(x, z)) continue;
        art.block(decor, C.stoneShade, [x, 0.75, z], [axis ? 1.4 : 5.15, 1.5, axis ? 5.15 : 1.4]);
        art.block(decor, C.stone, [x, 1.66, z], [axis ? 1.65 : 5.4, 0.35, axis ? 5.4 : 1.65]);
      }
    }
    for (const x of [-b.half + 4, b.half - 4]) for (const z of [-b.half + 4, b.half - 4]) {
      if (Math.sign(x) === -dx && Math.sign(z) === -dz) continue;
      if (open(b.x + x, b.z + z)) art.tree(decor, b.x + x, b.z + z, 0.64, site);
    }
    for (const flag of flagPositions) {
      if (!open(flag.x, flag.z)) continue;
      // S2's boundary stone stays in the baked decor; the heraldic banner on it stays unbaked so its owner can change.
      art.block(decor, C.stoneShade, [flag.x, 0.57, flag.z], [1.9, 1.15, 1.9]);
      const banner = createHeraldicBanner(null, 5);
      banner.position.set(flag.x, 1.15, flag.z);
      gltfDecor.add(banner);
      territoryBanners.push({ site, banner });
    }
  });
  // Ravine polygons join the shared animated water geometry after the bake.
  for (const obstacle of mapDefinition.obstacles) art.shape(decor, polygonGeometry(obstacle), W.darkOlive, [0, 0.22, 0], [1, 1, 1], [-Math.PI / 2, 0, 0]);
  const nearLane = (point: Point, margin: number) => lanes.some(lane => distance(point, projectSegment(point, lane.from, lane.to)) < margin);
  // Shallow cliff strata reveal why the four approaches are separated.
  if (!relief) for (let i = 0; i < 180; i++) {
    const x = -size.half + 3 + noise(i * 3) * (size.half * 2 - 6), z = -size.half + 3 + noise(i * 3 + 1) * (size.half * 2 - 6);
    if (walkableOnMap({ x, z }, mapDefinition)) continue;
    const nearLand = walkableOnMap({ x: x + 3, z }, mapDefinition) || walkableOnMap({ x: x - 3, z }, mapDefinition) || walkableOnMap({ x, z: z + 3 }, mapDefinition) || walkableOnMap({ x, z: z - 3 }, mapDefinition);
    if (nearLand) art.shape(decor, art.rock, i % 3 ? W.stoneShade : W.darkOlive, [x, -1.42, z], [1.4 + noise(i) * 1.2, 1.7, 1.5], [0, i, 0]);
  }
  for (let i = 0; i < 56; i++) {
    const side = i % 4, a = arena.x - arena.half + 5 + noise(i * 5) * (arena.half * 2 - 10), az = arena.z - arena.half + 5 + noise(i * 5) * (arena.half * 2 - 10), b = arena.half - 4.5 + noise(i * 5 + 1) * 2.8;
    const x = side < 2 ? a : (side === 2 ? arena.x + b : arena.x - b), z = side < 2 ? (side === 0 ? arena.z + b : arena.z - b) : az;
    // Keep entrances, the boss arena and the merchant completely legible.
    if (!open(x, z) || nearLane({ x, z }, mapDefinition.cartoon.nearLaneMargin) || Math.hypot(x - merchant.x, z - merchant.z) < merchant.radius + 4) continue;
    if (i % 3) art.tree(decor, x, z, 0.55 + noise(i + 3) * 0.3, i);
    else art.rockAt(decor, x, z, 1.1 + noise(i + 3), W.ashStone, i);
  }
  // Low scrub and fieldstone keep wild ground textured without bright flowers.
  for (let i = 0; i < 125; i++) {
    const x = arena.x - arena.half + 3 + noise(i * 7) * (arena.half * 2 - 6), z = arena.z - arena.half + 3 + noise(i * 7 + 1) * (arena.half * 2 - 6);
    if (!open(x, z) || Math.hypot(x - boss.x, z - boss.z) < boss.radius + 2 || Math.hypot(x - merchant.x, z - merchant.z) < merchant.radius + 2 || nearLane({ x, z }, mapDefinition.cartoon.tuftLaneMargin)) continue;
    if (i % 5 === 0) art.rockAt(decor, x, z, 0.4, W.stoneShade, i);
    else {
      art.shape(decor, art.cone, i % 2 ? W.scrubOlive : W.darkOlive, [x, 0.23, z], [0.18, 0.34, 0.2], [0, i, 0.12]);
      if (i % 3 === 0) art.shape(decor, art.ball, W.wetLoam, [x, 0.35, z], [0.13, 0.09, 0.13]);
    }
  }
  if (assets?.nature.length) {
    mapDefinition.dressing.filter(({ x, z }) => open(x, z) && !walkableOnMap({ x, z }, mapDefinition)).forEach(({ x, z }, i) => {
      const model = cloneSkinned(assets.nature[i % assets.nature.length]);
      muteNature(model);
      model.position.set(x, -0.18, z); model.scale.setScalar(i % 3 === 0 ? 2.2 : 1.35); gltfDecor.add(model);
    });
  }
  if (open(merchant.x, merchant.z)) createMerchant(art, decor, merchant, relief);
  createArena(art, floor, decor, gltfDecor, boss, assets, point => nearLane(point, mapDefinition.cartoon.nearLaneMargin), relief);
  art.bake(floor, { world: true });
  if (relief) {
    drapeBaked(floor, relief);
    const features = art.group(floor);
    features.name = 'terrain-rock-and-timber';
    addTerrainFeatures(art, features, mapDefinition, relief);
    art.bake(features, { world: true });
  }
  const splatPlan = planGroundSplat(mapDefinition);
  const splatTexture = new THREE.DataTexture(splatPlan.data, splatPlan.resolution, splatPlan.resolution, THREE.RGBAFormat, THREE.UnsignedByteType);
  splatTexture.magFilter = THREE.LinearFilter;
  splatTexture.minFilter = THREE.LinearMipmapLinearFilter;
  splatTexture.generateMipmaps = true;
  splatTexture.colorSpace = THREE.NoColorSpace;
  splatTexture.needsUpdate = true;
  const detailTexture = createDetailTexture();
  const groundMaterial = createGroundMaterial(splatTexture, detailTexture, size.half);
  const groundMesh = new THREE.Mesh(relief ? reliefGeometry(relief) : groundTopGeometry(groundTops), groundMaterial);
  groundMesh.name = 'terrain-ground-splat';
  groundMesh.receiveShadow = true;
  groundMesh.castShadow = false;
  groundMesh.userData.ownedGeometry = true;
  groundMesh.userData.drawCallCategory = 'terrain';
  floor.add(groundMesh);
  const ground = groundMesh.geometry, fullCount = ground.drawRange.count;
  root.setLowDetail = low => {
    if (!relief) return;
    const reducedCount = ground.index!.count - fullCount;
    if (low && reducedCount > 0) ground.setDrawRange(fullCount, reducedCount);
    else ground.setDrawRange(0, fullCount);
  };

  const waterMaterial = createWaterMaterial(detailTexture, size.half, !!relief);
  const waterMesh = new THREE.Mesh(waterSurfaceGeometry(waterExtent, mapDefinition.ravines, relief), waterMaterial);
  waterMesh.name = 'terrain-water-sheen';
  waterMesh.castShadow = false;
  waterMesh.userData.ownedGeometry = true;
  waterMesh.userData.drawCallCategory = 'terrain';
  waterMesh.onBeforeRender = () => {
    (waterMaterial.userData.uTime as THREE.IUniform<number>).value = performance.now() * 0.001;
  };
  floor.add(waterMesh);

  art.bake(decor, { world: true });
  if (relief) {
    drapeBaked(decor, relief);
    for (const child of [...gltfDecor.children]) {
      const { x, z } = child.position;
      if (!open(x, z)) gltfDecor.remove(child);
      else child.position.y += relief.height(x, z);
    }
  }
  let ownershipSignature = '';
  // Banner cloth uses its own heraldic material (team palette albedo, like unit cloth), not the baked
  // world vertex material, so WORLD_GRADE_BALANCE is never multiplied in and needs no dividing out.
  root.syncTerritoryBanners = (territories: readonly Territory[]) => {
    const owners = new Map(territories.map(territory => [territory.site, territory.owner]));
    const signature = territoryBanners.map(({ site }) => `${site}:${owners.get(site) ?? 'neutral'}`).join('|');
    if (signature === ownershipSignature) return;
    ownershipSignature = signature;
    for (const { site, banner } of territoryBanners) setHeraldicBannerOwner(banner, owners.get(site) ?? null);
  };
  return root;
}

function muteNature(model: THREE.Object3D) {
  model.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    const muted = materials.map(material => {
      const clone = material.clone();
      // Tint the atlas without crushing its texture values into dark brown.
      if ('color' in clone) (clone as THREE.MeshStandardMaterial).color.multiply(new THREE.Color('#BFC9AE'));
      if ('roughness' in clone) (clone as THREE.MeshStandardMaterial).roughness = 0.95;
      if ('metalness' in clone) (clone as THREE.MeshStandardMaterial).metalness = 0;
      clone.userData.ownedRuntimeMaterial = true;
      return clone;
    });
    object.material = Array.isArray(object.material) ? muted : muted[0];
  });
}

function createMerchant(art: CartoonArt, root: THREE.Group, merchant: MapDefinition['merchant'], relief?: TerrainRelief) {
  const { x, z, radius } = merchant, g = art.group(root, x, 0, z);
  if (relief) {
    plaza(art, g, 0, 0, radius, W.fieldLoam, W.mossOlive, relief);
  } else {
    art.shape(g, art.cylinder, W.fieldLoam, [0, 0.15, 0], [radius, 0.22, radius]);
    art.shape(g, art.ring, W.mossOlive, [0, 0.3, 0], [radius - 0.4, radius - 0.4, radius - 0.4], [-Math.PI / 2, 0, 0]);
  }
  art.block(g, C.woodDark, [0, 0.72, -1.5], [5.8, 1.1, 3.9]);
  for (const x of [-2.55, 2.55]) for (const z of [-3, 1.1]) art.shape(g, art.cylinder, C.wood, [x, 2.15, z], [0.17, 4.2, 0.17]);
  for (let i = 0; i < 7; i++) {
    art.shape(g, art.roof, i % 2 ? W.dryOchre : W.bronze, [i * 0.91 - 2.73, 4.5, -0.9], [0.94, 2.0, 4.85]);
    art.block(g, i % 2 ? W.dryOchre : W.bronze, [i * 0.91 - 2.73, 3.43, 1.55], [0.91, 0.49, 0.18]);
  }
  art.block(g, W.wetLoam, [0, 1.15, 1.85], [5.8, 0.72, 1.5]);
  art.block(g, W.ashStone, [0, 1.55, 1.85], [6.15, 0.16, 1.75]);
  for (const i of [-1, 0, 1]) {
    art.shape(g, art.ball, [W.stoneShade, W.bronze, W.shallowWater][i + 1], [i * 0.77 - 0.8, 1.93, 1.65], [0.24, 0.33, 0.24]);
    art.shape(g, art.cylinder, C.gold, [i * 0.77 - 0.8, 2.21, 1.65], [0.1, 0.15, 0.1]);
  }
  art.block(g, C.woodDark, [1.72, 1.87, 1.8], [1.42, 0.66, 0.83]);
  for (const x of [1.12, 2.32]) art.block(g, C.gold, [x, 1.93, 1.8], [0.16, 0.85, 0.93]);
  art.block(g, C.gold, [1.72, 1.92, 2.29], [0.27, 0.3, 0.14]);
  for (const x of [-4.1, 4.2]) {
    art.block(g, C.wood, [x, 0.68, -0.2], [1.62, 1.35, 1.49]);
    for (const sign of [-1, 1]) art.block(g, W.dryOchre, [x, 0.68, 0.62], [1.52, 0.13, 0.1], [0, 0, sign * 0.62]);
    art.shape(g, art.cylinder, C.woodDark, [x, 0.79, 2.3], [0.7, 1.5, 0.7]);
    for (const y of [0.3, 1.2]) art.shape(g, art.ring, C.iron, [x, y, 2.3], [0.71, 0.71, 0.71], [-Math.PI / 2, 0, 0]);
  }
  // The shopkeeper is deliberately a friendly, easily recognized miniature.
  art.block(g, W.darkOlive, [0, 2.0, -0.1], [0.82, 1, 0.7]);
  art.shape(g, art.ball, C.skin, [0, 2.88, -0.1], [0.46, 0.48, 0.4]);
  art.shape(g, art.cone, W.stoneShade, [0, 3.5, -0.1], [0.65, 0.83, 0.58]);
  art.block(g, W.bone, [0, 2.59, 0.22], [0.39, 0.48, 0.12]);
  for (const x of [-0.18, 0.18]) art.block(g, C.ink, [x, 2.96, 0.26], [0.06, 0.08, 0.04]);
  art.flag(g, W.neutralSteel, -5.35, 0.2, -3, 4.3);
}

export interface ArenaRuinWallPlacement { x: number; z: number; angle: number }

export function arenaRuinWallPlacements(
  boss: MapDefinition['boss'],
  nearLane: (point: Point) => boolean,
): ArenaRuinWallPlacement[] {
  const placements: ArenaRuinWallPlacement[] = [];
  const radius = boss.radius + 5;
  for (let index = 0; index < 6; index++) {
    const angle = Math.PI / 8 + index * (2 * Math.PI / 6);
    const point = { x: boss.x + Math.sin(angle) * radius, z: boss.z + Math.cos(angle) * radius };
    if (!nearLane(point)) placements.push({ ...point, angle });
  }
  return placements;
}

// Subdivide large pads radially before draping. A single fan cuts through the mound.
function plaza(art: CartoonArt, group: THREE.Group, x: number, z: number, radius: number, fill: string, trim: string, relief: TerrainRelief) {
  const pad = new THREE.RingGeometry(0, radius, 48, Math.ceil(radius / relief.grid.cell));
  art.shape(group, pad, fill, [x, 0.06, z], [1, 1, 1], [-Math.PI / 2, 0, 0]).userData.ownedGeometry = true;
  const rim = new THREE.RingGeometry(radius * 0.96, radius, 48);
  art.shape(group, rim, trim, [x, 0.085, z], [1, 1, 1], [-Math.PI / 2, 0, 0]).userData.ownedGeometry = true;
}

function createArena(
  art: CartoonArt,
  floor: THREE.Group,
  decor: THREE.Group,
  gltfDecor: THREE.Group,
  boss: MapDefinition['boss'],
  assets: RuntimeAssets | undefined,
  nearLane: (point: Point) => boolean,
  relief?: TerrainRelief,
) {
  const { x, z, radius } = boss;
  if (relief) {
    plaza(art, floor, x, z, radius, W.dryOchre, W.ashStone, relief);
  } else {
    art.shape(floor, art.cylinder, W.ashStone, [x, 0.12, z], [radius, 0.19, radius]);
    art.shape(floor, art.cylinder, W.dryOchre, [x, 0.24, z], [radius - 1.5, 0.09, radius - 1.5]);
    art.shape(floor, art.ring, W.bronze, [x, 0.31, z], [radius * 0.61, radius * 0.61, radius * 0.61], [-Math.PI / 2, 0, 0]);
  }
  for (let i = 0; i < 32; i++) {
    const angle = i / 32 * Math.PI * 2, px = x + Math.sin(angle) * (radius - 0.6), pz = z + Math.cos(angle) * (radius - 0.6);
    art.block(decor, i % 2 ? W.stoneShade : W.ashStone, [px, relief ? 0.24 : 0.39, pz], [2.7, 0.52, 1.3], [0, angle, 0]);
  }
  const ruinTower = assets?.pipeline?.[PIPELINE_RUIN_TOWER_ASSET];
  if (ruinTower) {
    for (let i = 0; i < 4; i++) {
      const angle = Math.PI / 4 + i * Math.PI / 2;
      const model = createPipelineStatic(ruinTower, -1, { width: 4.5 });
      model.position.set(x + Math.sin(angle) * (radius + 1), 0, z + Math.cos(angle) * (radius + 1));
      model.rotation.y = angle + Math.PI;
      model.userData.pickable = false;
      gltfDecor.add(model);
    }
  } else {
    const dome = new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2);
    for (let i = 0; i < 4; i++) {
      const angle = Math.PI / 4 + i * Math.PI / 2, px = x + Math.sin(angle) * (radius + 1), pz = z + Math.cos(angle) * (radius + 1);
      art.block(decor, W.stoneShade, [px, 1.05, pz], [1.8, 2.1, 1.8]);
      art.block(decor, W.dryOchre, [px, 2.24, pz], [2.3, 0.45, 2.3]);
      art.shape(decor, dome, W.bronze, [px, 2.45, pz], [1.36, 1.18, 1.36]);
      for (let rib = 0; rib < 4; rib++) {
        const ribAngle = angle + rib * Math.PI / 2;
        art.block(decor, W.darkTimber, [px + Math.sin(ribAngle) * 0.74, 2.96, pz + Math.cos(ribAngle) * 0.74], [0.11, 0.98, 0.14], [0, ribAngle, 0]);
      }
    }
  }
  const ruinWall = assets?.pipeline?.[PIPELINE_RUIN_WALL_ASSET];
  if (ruinWall) for (const placement of arenaRuinWallPlacements(boss, nearLane)) {
    const model = createPipelineStatic(ruinWall, -1, { width: 7, alignLongAxisToX: true });
    model.position.set(placement.x, 0, placement.z);
    model.rotation.y = placement.angle;
    model.userData.pickable = false;
    gltfDecor.add(model);
  }
  for (let i = 0; i < 8; i++) {
    const angle = i / 8 * Math.PI * 2, px = x + Math.sin(angle) * (radius * 0.34), pz = z + Math.cos(angle) * (radius * 0.34);
    art.block(floor, W.roadEdge, [px, relief ? 0.09 : 0.3, pz], [1.25, 0.035, 2.3], [0, angle, 0]);
  }
}
