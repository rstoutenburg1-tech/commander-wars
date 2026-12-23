import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { MAPS } from '../src/game/maps';
import { createDetailTexture, createGroundMaterial, createWaterMaterial, planGroundSplat } from '../src/view/terrain-ground';
import { laneRutSegments, WORLD_GRADE_BALANCE, WORLD_PALETTE } from '../src/view/terrain-palette';

const texelAt = (data: Uint8Array, resolution: number, half: number, x: number, z: number, channel: number) => {
  const column = Math.max(0, Math.min(resolution - 1, Math.floor((x + half) / (half * 2) * resolution)));
  const row = Math.max(0, Math.min(resolution - 1, Math.floor((z + half) / (half * 2) * resolution)));
  return data[(row * resolution + column) * 4 + channel];
};

test('ground splat is deterministic and centres ochre on every Map lane', () => {
  const map = MAPS.default, resolution = 256;
  const first = planGroundSplat(map, resolution), second = planGroundSplat(map, resolution);
  assert.deepEqual(first.data, second.data);
  assert.equal(first.resolution, resolution);
  assert.equal(first.half, map.size.half);
  for (const lane of map.lanes) {
    const x = (lane.from.x + lane.to.x) / 2, z = (lane.from.z + lane.to.z) / 2;
    assert.ok(texelAt(first.data, resolution, first.half, x, z, 0) > 200, `lane ${lane.territory} midpoint has a strong ochre weight`);
  }
  for (const { base } of map.territories) {
    assert.ok(texelAt(first.data, resolution, first.half, base.x, base.z, 0) < 8, `base (${base.x}, ${base.z}) centre is not a lane`);
  }
});

test('lane ochre edges fray and rut darkness follows broken tracks', () => {
  const map = MAPS.default, plan = planGroundSplat(map, 512), lane = map.lanes[0];
  const dx = lane.to.x - lane.from.x, dz = lane.to.z - lane.from.z, length = Math.hypot(dx, dz);
  const normal = { x: -dz / length, z: dx / length }, crossings: number[] = [];
  for (let sample = 0; sample < 18; sample++) {
    const along = 0.16 + sample / 17 * 0.68;
    const center = { x: lane.from.x + dx * along, z: lane.from.z + dz * along };
    for (let offset = 0; offset < lane.width * 0.7; offset += 0.25) {
      const weight = texelAt(plan.data, plan.resolution, plan.half, center.x + normal.x * offset, center.z + normal.z * offset, 0);
      if (weight <= 128) { crossings.push(offset); break; }
    }
  }
  assert.ok(Math.max(...crossings) - Math.min(...crossings) > 0.5, 'the ochre edge does not form a straight rail');

  for (const lane of map.lanes) {
    const rut = laneRutSegments(lane)[0];
    const rutMidpoint = { x: (rut.from.x + rut.to.x) / 2, z: (rut.from.z + rut.to.z) / 2 };
    const laneMidpoint = { x: (lane.from.x + lane.to.x) / 2, z: (lane.from.z + lane.to.z) / 2 };
    assert.ok(texelAt(plan.data, plan.resolution, plan.half, rutMidpoint.x, rutMidpoint.z, 2) > 0, `lane ${lane.territory} rut is darkened`);
    assert.equal(texelAt(plan.data, plan.resolution, plan.half, laneMidpoint.x, laneMidpoint.z, 2), 0, `lane ${lane.territory} centre stays between the ruts`);
  }
});

test('non-lane walkable ground has readable but incomplete grass coverage', () => {
  const map = MAPS.default, plan = planGroundSplat(map, 192);
  const step = map.size.half * 2 / plan.resolution;
  let land = 0, grass = 0;
  for (let row = 0; row < plan.resolution; row++) for (let column = 0; column < plan.resolution; column++) {
    const x = -map.size.half + (column + 0.5) * step, z = -map.size.half + (row + 0.5) * step;
    const inArena = Math.abs(x - map.arena.x) <= map.arena.half && Math.abs(z - map.arena.z) <= map.arena.half;
    const inBase = map.territories.some(({ base }) => Math.abs(x - base.x) <= base.half - 5 && Math.abs(z - base.z) <= base.half - 5);
    if (!inArena && !inBase) continue;
    const onBasePaverCross = map.territories.some(({ base }) =>
      Math.abs(x - base.x) <= base.half - 5 && Math.abs(z - base.z) <= base.half - 5
      && (Math.abs(x - base.x) < 1.8 || Math.abs(z - base.z) < 1.8));
    if (onBasePaverCross) continue;
    const laneDistance = map.lanes.some(lane => {
      const dx = lane.to.x - lane.from.x, dz = lane.to.z - lane.from.z;
      const along = Math.max(0, Math.min(1, ((x - lane.from.x) * dx + (z - lane.from.z) * dz) / (dx * dx + dz * dz)));
      return Math.hypot(x - lane.from.x - dx * along, z - lane.from.z - dz * along) < lane.width * 0.5;
    });
    if (laneDistance) continue;
    land++;
    if (texelAt(plan.data, plan.resolution, plan.half, x, z, 1) > 127) grass++;
  }
  const coverage = grass / land;
  assert.ok(coverage >= 0.5 && coverage <= 0.65, `grass covers ${(coverage * 100).toFixed(1)}% of open non-lane land`);
  for (const { base } of map.territories) for (let offset = -base.half + 9; offset <= base.half - 9; offset += 3) {
    assert.equal(texelAt(plan.data, plan.resolution, plan.half, base.x + offset, base.z, 1), 0, 'horizontal base pavers stay clear of grass');
    assert.equal(texelAt(plan.data, plan.resolution, plan.half, base.x, base.z + offset, 1), 0, 'vertical base pavers stay clear of grass');
  }
});

test('detail texture wraps without stronger seams than its interior grain', () => {
  const texture = createDetailTexture(128), data = texture.image.data as Uint8Array, size = texture.image.width;
  assert.equal(texture.wrapS, THREE.RepeatWrapping);
  assert.equal(texture.wrapT, THREE.RepeatWrapping);
  const averageDifference = (pairs: readonly [number, number][]) => {
    let sum = 0;
    for (const [a, b] of pairs) for (let channel = 0; channel < 4; channel++) sum += Math.abs(data[a * 4 + channel] - data[b * 4 + channel]);
    return sum / (pairs.length * 4);
  };
  const horizontalSeam: [number, number][] = [], horizontalInterior: [number, number][] = [];
  const verticalSeam: [number, number][] = [], verticalInterior: [number, number][] = [];
  for (let index = 0; index < size; index++) {
    horizontalSeam.push([index * size, index * size + size - 1]);
    horizontalInterior.push([index * size + 1, index * size + 2]);
    verticalSeam.push([index, (size - 1) * size + index]);
    verticalInterior.push([size + index, 2 * size + index]);
  }
  assert.ok(averageDifference(horizontalSeam) <= averageDifference(horizontalInterior) * 1.5 + 2, 'left and right edges tile smoothly');
  assert.ok(averageDifference(verticalSeam) <= averageDifference(verticalInterior) * 1.5 + 2, 'top and bottom edges tile smoothly');
  texture.dispose();
});

test('ground and water materials expose stable terrain uniforms without a renderer', () => {
  const detail = createDetailTexture(32);
  const splat = new THREE.DataTexture(new Uint8Array(4 * 4 * 4), 4, 4, THREE.RGBAFormat, THREE.UnsignedByteType);
  const ground = createGroundMaterial(splat, detail, MAPS.default.size.half);
  const water = createWaterMaterial(detail, MAPS.default.size.half);
  const groundUniforms = ground.userData.terrainUniforms as Record<string, { value: unknown }>;
  const waterUniforms = water.userData.terrainUniforms as Record<string, { value: unknown }>;
  assert.ok(ground instanceof THREE.MeshPhongMaterial);
  assert.ok(water instanceof THREE.MeshPhongMaterial);
  assert.equal(ground.userData.ownedRuntimeMaterial, true);
  assert.equal(water.userData.ownedRuntimeMaterial, true);
  assert.equal(groundUniforms.uSplat.value, splat);
  assert.equal(groundUniforms.uDetail.value, detail);
  assert.equal(groundUniforms.uHalf.value, MAPS.default.size.half);
  assert.equal(waterUniforms.uDetail.value, detail);
  assert.equal(waterUniforms.uHalf.value, MAPS.default.size.half);
  const balance = new THREE.Color().setRGB(...WORLD_GRADE_BALANCE);
  assert.ok((groundUniforms.uLaneOchre.value as THREE.Color).equals(new THREE.Color(WORLD_PALETTE.laneOchre).multiply(balance)));
  for (const [uniform, palette] of [['uGrassOlive', 'grassOlive'], ['uGrassDark', 'grassDark'], ['uGrassScrub', 'grassScrub']] as const) {
    assert.ok((groundUniforms[uniform].value as THREE.Color).equals(new THREE.Color(WORLD_PALETTE[palette]).multiply(balance)));
  }
  assert.ok((waterUniforms.uWaterColor.value as THREE.Color).equals(new THREE.Color(WORLD_PALETTE.water).multiply(balance)));
  assert.ok(water.specular.equals(new THREE.Color(WORLD_PALETTE.waterReflection).multiplyScalar(0.6).multiply(balance)));
  assert.equal(water.userData.uTime, waterUniforms.uTime);
  const secondGround = createGroundMaterial(splat, detail, MAPS.default.size.half);
  const secondWater = createWaterMaterial(detail, MAPS.default.size.half);
  assert.equal(ground.customProgramCacheKey(), secondGround.customProgramCacheKey());
  assert.equal(water.customProgramCacheKey(), secondWater.customProgramCacheKey());
  ground.dispose(); water.dispose(); secondGround.dispose(); secondWater.dispose(); detail.dispose(); splat.dispose();
});
