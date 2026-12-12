import * as THREE from 'three';
import { TEAMS, projectSegment, walkableOnMap, distance, type Point, type Territory } from '../game/core';
import type { MapDefinition } from '../game/maps';
import { CartoonArt, PALETTE as C } from './cartoon-art';
import type { RuntimeAssets } from './asset-loader';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { laneRutSegments, planWildGroundPatches, waterReflectionProfile, WORLD_PALETTE as W } from './terrain-palette';

const noise = (i: number) => { const a = Math.sin(i * 127.1 + 311.7) * 43758.5453; return a - Math.floor(a); };

function polygonGeometry(polygon: Point[]) {
  const shape = new THREE.Shape();
  polygon.forEach((point, index) => index ? shape.lineTo(point.x, -point.z) : shape.moveTo(point.x, -point.z));
  shape.closePath();
  return new THREE.ShapeGeometry(shape);
}

function waterSurfaceGeometry(half: number) {
  const divisions = 48, extent = half + 18, step = extent * 2 / divisions;
  const positions: number[] = [], colors: number[] = [], normals: number[] = [], indices: number[] = [];
  const deep = new THREE.Color(W.water), sky = new THREE.Color(W.waterSheen), glint = new THREE.Color(W.waterReflection);
  for (let row = 0; row <= divisions; row++) for (let column = 0; column <= divisions; column++) {
    const x = -extent + column * step, z = -extent + row * step;
    const reflection = waterReflectionProfile(x, z, half);
    const color = deep.clone().lerp(sky, reflection.sky * 0.9).lerp(glint, reflection.glint * 0.82);
    positions.push(x, -2.235, z);
    colors.push(color.r, color.g, color.b);
    normals.push(0, 1, 0);
  }
  for (let row = 0; row < divisions; row++) for (let column = 0; column < divisions; column++) {
    const a = row * (divisions + 1) + column, b = a + 1, d = a + divisions + 1, c = d + 1;
    // Reverse the x/z winding so this horizontal surface faces upward.
    indices.push(a, d, b, b, d, c);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setIndex(indices);
  return geometry;
}

function wildGroundGeometry(patches: ReturnType<typeof planWildGroundPatches>['patches']) {
  const positions: number[] = [], colors: number[] = [], normals: number[] = [], indices: number[] = [];
  const ground = new THREE.Color(W.fieldLoam);
  const patchColors = {
    moss: new THREE.Color(W.mossOlive),
    scrub: new THREE.Color(W.scrubOlive),
    hollow: new THREE.Color(W.wetLoam),
  };
  for (const patch of patches) {
    const color = patchColors[patch.kind], centerIndex = positions.length / 3, ringStart = centerIndex + 1, outerStart = ringStart + patch.points.length;
    positions.push(patch.center.x, 0, patch.center.z);
    colors.push(color.r, color.g, color.b); normals.push(0, 1, 0);
    for (const point of patch.points) {
      positions.push(patch.center.x + (point.x - patch.center.x) * 0.88, 0, patch.center.z + (point.z - patch.center.z) * 0.88);
      colors.push(color.r, color.g, color.b); normals.push(0, 1, 0);
    }
    for (const point of patch.points) {
      positions.push(point.x, 0, point.z); colors.push(ground.r, ground.g, ground.b); normals.push(0, 1, 0);
    }
    for (let point = 0; point < patch.points.length; point++) {
      const next = (point + 1) % patch.points.length;
      // Reverse x/z winding to make each patch top-facing.
      indices.push(centerIndex, ringStart + next, ringStart + point);
      indices.push(ringStart + point, ringStart + next, outerStart + next);
      indices.push(ringStart + point, outerStart + next, outerStart + point);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setIndex(indices);
  return geometry;
}

export interface CartoonMapScene extends THREE.Group {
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
  // Keep the dark slate water as the visible surface; the silt bands below mark the edge.
  art.shape(floor, art.box, W.water, [0, -2.75, 0], [size.half * 2 + 36, 1, size.half * 2 + 36]);
  // Vertex colour carries the broad sky reflection and low-sun glint in the existing terrain batch.
  const waterSurface = art.shape(floor, waterSurfaceGeometry(size.half), W.water, [0, 0, 0], [1, 1, 1]);
  waterSurface.userData.ownedGeometry = true;
  // A low silt shelf marks the square map edge against the darker water.
  const edge = size.half + 1;
  art.shape(floor, art.box, W.shallowWater, [0, -2.1, -edge], [size.half * 2 + 4, 0.18, 3.6]);
  art.shape(floor, art.box, W.shallowWater, [0, -2.1, edge], [size.half * 2 + 4, 0.18, 3.6]);
  art.shape(floor, art.box, W.shallowWater, [-edge, -2.1, 0], [3.6, 0.18, size.half * 2 + 4]);
  art.shape(floor, art.box, W.shallowWater, [edge, -2.1, 0], [3.6, 0.18, size.half * 2 + 4]);
  const island = (x: number, z: number, sx: number, sz: number, color: string, rotation = 0, height = 0) => {
    art.shape(floor, art.box, W.shallowWater, [x, -2.1, z], [sx + 3.2, 0.18, sz + 3.2], [0, rotation, 0]);
    art.shape(floor, art.box, W.darkOlive, [x, -1.3, z], [sx, 2.5, sz], [0, rotation, 0]);
    art.shape(floor, art.box, W.mossOlive, [x, -0.17, z], [sx - 0.12, 0.45, sz - 0.12], [0, rotation, 0]);
    art.shape(floor, art.box, color, [x, height, z], [sx - 0.4, 0.2, sz - 0.4], [0, rotation, 0]);
  };
  for (const lane of lanes) {
    const x = (lane.from.x + lane.to.x) / 2, z = (lane.from.z + lane.to.z) / 2;
    const length = Math.hypot(lane.from.x - lane.to.x, lane.from.z - lane.to.z), angle = Math.atan2(lane.to.x - lane.from.x, lane.to.z - lane.from.z);
    island(x, z, lane.width, length + 3, W.roadEdge, angle);
    art.shape(floor, art.box, W.dryOchre, [x, 0.14, z], [lane.width * 0.78, 0.08, length], [0, angle, 0]);
    const ruts = laneRutSegments(lane);
    for (const rut of ruts) {
      const rutX = (rut.from.x + rut.to.x) / 2, rutZ = (rut.from.z + rut.to.z) / 2;
      const rutLength = Math.hypot(rut.to.x - rut.from.x, rut.to.z - rut.from.z);
      const rutAngle = Math.atan2(rut.to.x - rut.from.x, rut.to.z - rut.from.z);
      art.block(floor, W.roadRut, [rutX, 0.192, rutZ], [rut.width, 0.018, rutLength], [0, rutAngle, 0]);
    }
    const edgeOffset = lane.width * 0.44, normalX = -(lane.to.z - lane.from.z) / length, normalZ = (lane.to.x - lane.from.x) / length;
    for (const side of [-1, 1]) art.shape(floor, art.box, W.scrubOlive,
      [x + normalX * edgeOffset * side, 0.138, z + normalZ * edgeOffset * side], [2.3, 0.045, length], [0, angle, 0]);
  }
  island(arena.x, arena.z, arena.half * 2, arena.half * 2, W.fieldLoam, 0, 0.02);
  const wildPatches = planWildGroundPatches(
    { x: arena.x, z: arena.z, width: arena.half * 2, depth: arena.half * 2 },
    lanes,
    [
      { x: boss.x, z: boss.z, radius: boss.radius + 4 },
      { x: merchant.x, z: merchant.z, radius: merchant.radius + 4 },
    ],
  );
  if (wildPatches.patches.length) {
    const variation = art.shape(floor, wildGroundGeometry(wildPatches.patches), W.fieldLoam, [0, 0.123, 0], [1, 1, 1]);
    variation.userData.ownedGeometry = true;
  }
  const territoryBannerTags: { site: number; tag: string }[] = [];
  mapDefinition.territories.forEach(({ base: b, site, wallSides, flagPositions }) => {
    island(b.x, b.z, b.half * 2, b.half * 2, W.fieldLoam, 0, 0.04);
    art.shape(floor, art.box, W.fieldLoam, [b.x, 0.15, b.z], [b.half * 2 - 10, 0.1, b.half * 2 - 10]);
    const basePatches = planWildGroundPatches(
      { x: b.x, z: b.z, width: b.half * 2 - 10, depth: b.half * 2 - 10 },
      lanes,
      [
        { x: b.x, z: b.z, radius: 8 },
        ...flagPositions.map(flag => ({ x: flag.x, z: flag.z, radius: 2.5 })),
      ],
    );
    if (basePatches.patches.length) {
      const variation = art.shape(floor, wildGroundGeometry(basePatches.patches), W.fieldLoam, [0, 0.203, 0], [1, 1, 1]);
      variation.userData.ownedGeometry = true;
    }
    // Interlocking pavers connect the production buildings without hiding the grass.
    for (let p = -b.half + 9; p <= b.half - 9; p += 3) {
      art.block(floor, p % 2 ? W.ashStone : W.dryOchre, [b.x + p, 0.19, b.z], [2.7, 0.17, 3.5]);
      art.block(floor, p % 2 ? W.ashStone : W.dryOchre, [b.x, 0.18, b.z + p], [3.5, 0.17, 2.7]);
    }
    const { x: dx, z: dz } = wallSides;
    for (let p = -b.half + 4; p <= b.half - 4; p += 5.5) {
      for (const axis of [0, 1]) {
        const x = axis ? b.x + dx * (b.half - 2) : b.x + p, z = axis ? b.z + p : b.z + dz * (b.half - 2);
        art.block(decor, C.stoneShade, [x, 0.75, z], [axis ? 1.4 : 5.15, 1.5, axis ? 5.15 : 1.4]);
        art.block(decor, C.stone, [x, 1.66, z], [axis ? 1.65 : 5.4, 0.35, axis ? 5.4 : 1.65]);
      }
    }
    for (const x of [-b.half + 4, b.half - 4]) for (const z of [-b.half + 4, b.half - 4]) {
      if (Math.sign(x) === -dx && Math.sign(z) === -dz) continue;
      art.tree(decor, b.x + x, b.z + z, 0.64, site);
    }
    for (const [index, flag] of flagPositions.entries()) {
      const tag = `territory-banner-${site}-${index}`;
      territoryBannerTags.push({ site, tag });
      art.block(decor, C.stoneShade, [flag.x, 0.57, flag.z], [1.9, 1.15, 1.9]);
      art.shape(decor, art.cylinder, C.woodDark, [flag.x, 2.0, flag.z], [0.07, 2.65, 0.07]);
      const banner = art.block(decor, W.neutralSteel, [flag.x + 0.46, 2.83, flag.z], [0.9, 0.58, 0.08]);
      banner.userData.bakedColorTag = tag;
    }
  });
  for (const ravine of mapDefinition.ravines) art.shape(floor, polygonGeometry(ravine), W.water, [0, 0.12, 0], [1, 1, 1], [-Math.PI / 2, 0, 0]);
  for (const obstacle of mapDefinition.obstacles) art.shape(decor, polygonGeometry(obstacle), W.darkOlive, [0, 0.22, 0], [1, 1, 1], [-Math.PI / 2, 0, 0]);
  const nearLane = (point: Point, margin: number) => lanes.some(lane => distance(point, projectSegment(point, lane.from, lane.to)) < margin);
  // Shallow cliff strata reveal why the four approaches are separated.
  for (let i = 0; i < 180; i++) {
    const x = -size.half + 3 + noise(i * 3) * (size.half * 2 - 6), z = -size.half + 3 + noise(i * 3 + 1) * (size.half * 2 - 6);
    if (walkableOnMap({ x, z }, mapDefinition)) continue;
    const nearLand = walkableOnMap({ x: x + 3, z }, mapDefinition) || walkableOnMap({ x: x - 3, z }, mapDefinition) || walkableOnMap({ x, z: z + 3 }, mapDefinition) || walkableOnMap({ x, z: z - 3 }, mapDefinition);
    if (nearLand) art.shape(decor, art.rock, i % 3 ? W.stoneShade : W.darkOlive, [x, -1.42, z], [1.4 + noise(i) * 1.2, 1.7, 1.5], [0, i, 0]);
    else if (i % 8 === 0) art.shape(decor, art.disc, W.shallowWater, [x, -2.06, z], [1.9, 1.9, 1.9], [-Math.PI / 2, 0, 0]);
  }
  for (let i = 0; i < 56; i++) {
    const side = i % 4, a = arena.x - arena.half + 5 + noise(i * 5) * (arena.half * 2 - 10), az = arena.z - arena.half + 5 + noise(i * 5) * (arena.half * 2 - 10), b = arena.half - 4.5 + noise(i * 5 + 1) * 2.8;
    const x = side < 2 ? a : (side === 2 ? arena.x + b : arena.x - b), z = side < 2 ? (side === 0 ? arena.z + b : arena.z - b) : az;
    // Keep entrances, the boss arena and the merchant completely legible.
    if (nearLane({ x, z }, mapDefinition.cartoon.nearLaneMargin) || Math.hypot(x - merchant.x, z - merchant.z) < merchant.radius + 4) continue;
    if (i % 3) art.tree(decor, x, z, 0.55 + noise(i + 3) * 0.3, i);
    else art.rockAt(decor, x, z, 1.1 + noise(i + 3), W.ashStone, i);
  }
  // Low scrub and fieldstone keep wild ground textured without bright flowers.
  for (let i = 0; i < 125; i++) {
    const x = arena.x - arena.half + 3 + noise(i * 7) * (arena.half * 2 - 6), z = arena.z - arena.half + 3 + noise(i * 7 + 1) * (arena.half * 2 - 6);
    if (Math.hypot(x - boss.x, z - boss.z) < boss.radius + 2 || Math.hypot(x - merchant.x, z - merchant.z) < merchant.radius + 2 || nearLane({ x, z }, mapDefinition.cartoon.tuftLaneMargin)) continue;
    if (i % 5 === 0) art.rockAt(decor, x, z, 0.4, W.stoneShade, i);
    else {
      art.shape(decor, art.cone, i % 2 ? W.scrubOlive : W.darkOlive, [x, 0.23, z], [0.18, 0.34, 0.2], [0, i, 0.12]);
      if (i % 3 === 0) art.shape(decor, art.ball, W.wetLoam, [x, 0.35, z], [0.13, 0.09, 0.13]);
    }
  }
  if (assets?.nature.length) {
    mapDefinition.dressing.filter(({ x, z }) => !walkableOnMap({ x, z }, mapDefinition)).forEach(({ x, z }, i) => {
      const model = cloneSkinned(assets.nature[i % assets.nature.length]);
      muteNature(model);
      model.position.set(x, -0.18, z); model.scale.setScalar(i % 3 === 0 ? 2.2 : 1.35); gltfDecor.add(model);
    });
  }
  createMerchant(art, decor, merchant);
  createArena(art, floor, decor, boss);
  art.bake(floor);
  const bannerRanges = art.bake(decor);
  let ownershipSignature = '';
  root.syncTerritoryBanners = (territories: readonly Territory[]) => {
    const owners = new Map(territories.map(territory => [territory.site, territory.owner]));
    const signature = territoryBannerTags.map(({ site }) => `${site}:${owners.get(site) ?? 'neutral'}`).join('|');
    if (signature === ownershipSignature) return;
    ownershipSignature = signature;
    for (const { site, tag } of territoryBannerTags) {
      const owner = owners.get(site);
      const color = new THREE.Color(owner === null || owner === undefined ? W.neutralSteel : TEAMS[owner]?.color ?? W.neutralSteel);
      for (const range of bannerRanges.get(tag) ?? []) {
        const colors = range.mesh.geometry.getAttribute('color') as THREE.BufferAttribute;
        for (let vertex = range.start; vertex < range.start + range.count; vertex++) colors.setXYZ(vertex, color.r, color.g, color.b);
        colors.needsUpdate = true;
      }
    }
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

function createMerchant(art: CartoonArt, root: THREE.Group, merchant: MapDefinition['merchant']) {
  const { x, z, radius } = merchant, g = art.group(root, x, 0, z);
  art.shape(g, art.cylinder, W.fieldLoam, [0, 0.15, 0], [radius, 0.22, radius]);
  art.shape(g, art.ring, W.mossOlive, [0, 0.3, 0], [radius - 0.4, radius - 0.4, radius - 0.4], [-Math.PI / 2, 0, 0]);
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

function createArena(art: CartoonArt, floor: THREE.Group, decor: THREE.Group, boss: MapDefinition['boss']) {
  const { x, z, radius } = boss;
  art.shape(floor, art.cylinder, W.ashStone, [x, 0.12, z], [radius, 0.19, radius]);
  art.shape(floor, art.cylinder, W.dryOchre, [x, 0.24, z], [radius - 1.5, 0.09, radius - 1.5]);
  art.shape(floor, art.ring, W.bronze, [x, 0.31, z], [radius * 0.61, radius * 0.61, radius * 0.61], [-Math.PI / 2, 0, 0]);
  const dome = new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  for (let i = 0; i < 32; i++) {
    const angle = i / 32 * Math.PI * 2, px = x + Math.sin(angle) * (radius - 0.6), pz = z + Math.cos(angle) * (radius - 0.6);
    art.block(decor, i % 2 ? W.stoneShade : W.ashStone, [px, 0.39, pz], [2.7, 0.52, 1.3], [0, angle, 0]);
  }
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
  for (let i = 0; i < 8; i++) {
    const angle = i / 8 * Math.PI * 2, px = x + Math.sin(angle) * 6.8, pz = z + Math.cos(angle) * 6.8;
    art.block(floor, W.roadEdge, [px, 0.3, pz], [1.25, 0.035, 2.3], [0, angle, 0]);
  }
}
