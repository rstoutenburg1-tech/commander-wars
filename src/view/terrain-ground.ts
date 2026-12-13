import * as THREE from 'three';
import type { MapDefinition, MapLane } from '../game/maps';
import { laneRutSegments, planWildGroundPatches, WORLD_GRADE_BALANCE, WORLD_PALETTE as W } from './terrain-palette';

export interface GroundSplatPlan {
  /** RGBA bytes, with rows increasing from world z = -half to world z = +half. */
  data: Uint8Array;
  resolution: number;
  half: number;
}

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));
const smoothstep = (edge0: number, edge1: number, value: number) => {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
};

function hashNoise(x: number, y: number, seed: number): number {
  let hash = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + seed;
  hash = Math.imul(hash ^ (hash >>> 13), 1274126177);
  return ((hash ^ (hash >>> 16)) >>> 0) / 4294967295;
}

function valueNoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hashNoise(ix, iy, seed), b = hashNoise(ix + 1, iy, seed);
  const c = hashNoise(ix, iy + 1, seed), d = hashNoise(ix + 1, iy + 1, seed);
  return (a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sy;
}

function fbm(x: number, y: number, seed: number, octaves = 3): number {
  let value = 0, amplitude = 0.5, total = 0;
  for (let octave = 0; octave < octaves; octave++) {
    value += valueNoise(x, y, seed + octave * 1013) * amplitude;
    total += amplitude;
    x *= 2; y *= 2; amplitude *= 0.5;
  }
  return value / total;
}

function periodicHash(x: number, y: number, period: number, seed: number): number {
  const wrappedX = ((x % period) + period) % period, wrappedY = ((y % period) + period) % period;
  return hashNoise(wrappedX, wrappedY, seed);
}

function periodicValueNoise(x: number, y: number, period: number, seed: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = periodicHash(ix, iy, period, seed), b = periodicHash(ix + 1, iy, period, seed);
  const c = periodicHash(ix, iy + 1, period, seed), d = periodicHash(ix + 1, iy + 1, period, seed);
  return (a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sy;
}

function periodicFbm(x: number, y: number, size: number, firstPeriod: number, seed: number, octaves = 3): number {
  let value = 0, amplitude = 0.5, total = 0, period = firstPeriod;
  for (let octave = 0; octave < octaves; octave++) {
    value += periodicValueNoise(x / size * period, y / size * period, period, seed + octave * 1013) * amplitude;
    total += amplitude;
    amplitude *= 0.5;
    period *= 2;
  }
  return value / total;
}

/** Build a tileable, linear-data RGBA detail map: grain, clumps, specks and bump height. */
export function createDetailTexture(size = 256): THREE.DataTexture {
  if (!Number.isInteger(size) || size < 4) throw new RangeError('Detail texture size must be an integer of at least 4');
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const fine = periodicFbm(x + 0.5, y + 0.5, size, 24, 4703, 3);
    const medium = periodicFbm(x + 0.5, y + 0.5, size, 5, 1931, 4);
    const speckle = periodicValueNoise((x + 0.5) / size * 128, (y + 0.5) / size * 128, 128, 7817);
    const height = fine * 0.52 + medium * 0.40 + speckle * 0.08;
    const offset = (y * size + x) * 4;
    data[offset] = Math.round(fine * 255);
    data[offset + 1] = Math.round(medium * 255);
    data[offset + 2] = Math.round(smoothstep(0.84, 0.96, speckle) * 255);
    data[offset + 3] = Math.round(height * 255);
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function gradeBalanceColor(): THREE.Color {
  return new THREE.Color().setRGB(...WORLD_GRADE_BALANCE);
}

function paletteUniform(hex: string): THREE.IUniform<THREE.Color> {
  return { value: new THREE.Color(hex).multiply(gradeBalanceColor()) };
}

function injectWorldPosition(shader: { vertexShader: string; fragmentShader: string }) {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vTerrainWorldPosition;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTerrainWorldPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vTerrainWorldPosition;');
}

const DERIVATIVE_BUMP = `
  vec3 terrainSigmaX = dFdx(-vViewPosition);
  vec3 terrainSigmaY = dFdy(-vViewPosition);
  vec3 terrainR1 = cross(terrainSigmaY, normal);
  vec3 terrainR2 = cross(normal, terrainSigmaX);
  float terrainDet = dot(terrainSigmaX, terrainR1);
  if (abs(terrainDet) > 0.00001) {
    vec3 terrainGradient = sign(terrainDet) * (dFdx(terrainHeight) * terrainR1 + dFdy(terrainHeight) * terrainR2);
    normal = normalize(abs(terrainDet) * normal - 0.14 * terrainGradient);
  }
`;

/** Make a muted Phong ground material whose colour and relief come from the world splat. */
export function createGroundMaterial(splat: THREE.DataTexture, detail: THREE.DataTexture, half: number): THREE.MeshPhongMaterial {
  if (!Number.isFinite(half) || half <= 0) throw new RangeError('Ground material needs a positive Map half-size');
  const uniforms = {
    uSplat: { value: splat },
    uDetail: { value: detail },
    uHalf: { value: half },
    uFieldLoam: paletteUniform(W.fieldLoam),
    uLaneOchre: paletteUniform(W.laneOchre),
    uGrassOlive: paletteUniform(W.grassOlive),
    uGrassDark: paletteUniform(W.grassDark),
    uGrassScrub: paletteUniform(W.grassScrub),
    uDryStraw: paletteUniform(W.dryStraw),
    uLaneRut: paletteUniform(W.laneRut),
    uWetLoam: paletteUniform(W.wetLoam),
  };
  const material = new THREE.MeshPhongMaterial({
    color: '#ffffff',
    specular: '#080807',
    shininess: 4,
    side: THREE.DoubleSide,
  });
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    injectWorldPosition(shader);
    // Reinforce the existing south-west key on shallow slopes, once per vertex.
    // The original flat tops have a vertical normal and a factor of exactly one.
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vSlopeShade;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSlopeShade = clamp(1.0 + dot(normal.xz, vec2(-1.65, 1.05)), 0.56, 1.48);');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `
#include <common>
  varying float vSlopeShade;
  uniform sampler2D uSplat;
  uniform sampler2D uDetail;
  uniform float uHalf;
  uniform vec3 uFieldLoam;
  uniform vec3 uLaneOchre;
  uniform vec3 uGrassOlive;
  uniform vec3 uGrassDark;
  uniform vec3 uGrassScrub;
  uniform vec3 uDryStraw;
  uniform vec3 uLaneRut;
  uniform vec3 uWetLoam;
`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
#include <color_fragment>
  vec2 terrainWorldXZ = vTerrainWorldPosition.xz;
  vec2 terrainSplatUv = clamp((terrainWorldXZ + vec2(uHalf)) / (2.0 * uHalf), vec2(0.0), vec2(1.0));
  vec4 terrainSplat = texture2D(uSplat, terrainSplatUv);
  vec4 terrainDetailFine = texture2D(uDetail, terrainWorldXZ * (1.0 / 7.0));
  vec4 terrainDetailBroad = texture2D(uDetail, mat2(0.8, -0.6, 0.6, 0.8) * terrainWorldXZ * (1.0 / 29.0));
  float terrainGrassWeight = smoothstep(0.32, 0.68, terrainSplat.g + (terrainDetailFine.g - 0.5) * 0.7);
  float terrainGrain = mix(terrainDetailFine.r, terrainDetailBroad.r, 0.32);
  float terrainClumps = terrainDetailBroad.g;
  vec3 terrainGrass = mix(uGrassDark, uGrassOlive, smoothstep(0.12, 0.5, terrainClumps));
  terrainGrass = mix(terrainGrass, uGrassScrub, smoothstep(0.48, 0.74, terrainClumps) * 0.78);
  terrainGrass = mix(terrainGrass, uDryStraw, smoothstep(0.8, 0.98, terrainClumps) * 0.52);
  vec3 terrainAlbedo = mix(uFieldLoam, uLaneOchre, terrainSplat.r);
  terrainAlbedo = mix(terrainAlbedo, terrainGrass, terrainGrassWeight);
  terrainAlbedo = mix(terrainAlbedo, uLaneRut, terrainSplat.b);
  terrainAlbedo = mix(terrainAlbedo, uWetLoam, terrainSplat.a);
  float terrainSpeckle = texture2D(uDetail, terrainWorldXZ * (1.0 / 2.2)).b;
  float dryDust = 1.0 + (1.0 - smoothstep(0.18, 0.28, terrainSpeckle)) * 0.10;
  float darkClods = smoothstep(0.72, 1.0, terrainSpeckle) * 0.25;
  diffuseColor.rgb = terrainAlbedo * vSlopeShade * (0.72 + 0.56 * terrainGrain) * dryDust * (1.0 - darkClods);
`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `
#include <normal_fragment_maps>
  float terrainHeight = mix(terrainDetailFine.a, terrainDetailBroad.a, 0.34) * 0.72
    + terrainGrassWeight * terrainDetailFine.g * 0.28
    + terrainSplat.b * 0.12;
${DERIVATIVE_BUMP}`);
  };
  material.customProgramCacheKey = () => 'commander-wars-terrain-ground-v1';
  material.userData.ownedRuntimeMaterial = true;
  material.userData.ownedTextures = [splat, detail];
  material.userData.terrainUniforms = uniforms;
  return material;
}

/** Make a subdued, animated Phong water material with grazing-angle sheen and ripple highlights. */
export function createWaterMaterial(detail: THREE.DataTexture, half: number, river = false): THREE.MeshPhongMaterial {
  if (!Number.isFinite(half) || half <= 0) throw new RangeError('Water material needs a positive Map half-size');
  const uniforms = {
    uDetail: { value: detail },
    uTime: { value: 0 },
    uHalf: { value: half },
    uWaterColor: paletteUniform(W.water),
    uSand: paletteUniform(W.shallowWater),
    uWaterSheen: paletteUniform(W.waterSheen),
  };
  const specular = new THREE.Color(W.waterReflection).multiplyScalar(0.6).multiply(gradeBalanceColor());
  const material = new THREE.MeshPhongMaterial({
    color: W.water,
    specular,
    shininess: 38,
    side: THREE.DoubleSide,
  });
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    injectWorldPosition(shader);
    if (river) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vWaterMask;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWaterMask = uv;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vWaterMask;\nuniform vec3 uSand;');
    }
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `
#include <common>
  uniform sampler2D uDetail;
  uniform float uTime;
  uniform float uHalf;
  uniform vec3 uWaterColor;
  uniform vec3 uWaterSheen;
`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `
#include <normal_fragment_maps>
  vec2 waterWorldXZ = vTerrainWorldPosition.xz;
  vec2 waterUvA = waterWorldXZ * (1.0 / 45.0) + vec2(uTime * 0.006, uTime * 0.0035);
  vec2 waterUvB = mat2(0.8, -0.6, 0.6, 0.8) * waterWorldXZ * (1.0 / 70.0) - vec2(uTime * 0.004, uTime * 0.0055);
  float terrainHeight = (texture2D(uDetail, waterUvA).a + texture2D(uDetail, waterUvB).a) * 0.5;
${DERIVATIVE_BUMP.replace('0.14 * terrainGradient', '0.10 * terrainGradient')}
  float waterFresnel = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 4.0);
  float waterHorizon = uHalf + uHalf * 0.144;
  float waterFarEdge = smoothstep(uHalf, waterHorizon, max(abs(waterWorldXZ.x), abs(waterWorldXZ.y)));
  float waterSky = smoothstep(-waterHorizon, waterHorizon, waterWorldXZ.y);
  vec3 waterGradient = mix(uWaterColor * 0.84, uWaterColor, waterFarEdge);
  waterGradient = mix(waterGradient, uWaterSheen, waterFarEdge * 0.20 + waterSky * 0.08);
  vec2 windDirection = normalize(vec2(0.8, 0.35));
  vec2 windCross = vec2(-windDirection.y, windDirection.x);
  vec2 slickPosition = waterWorldXZ - windDirection * (uTime * 0.12);
  vec2 slickUv = vec2(dot(slickPosition, windCross) / 75.0, dot(slickPosition, windDirection) / 300.0);
  float slickNoise = texture2D(uDetail, slickUv).g;
  float windSlick = smoothstep(0.44, 0.72, slickNoise) * 0.35;
  vec2 sunDirection = normalize(vec2(-55.0, 35.0));
  float sunSheen = (0.5 + 0.5 * dot(waterWorldXZ / waterHorizon, sunDirection)) * 0.15;
  waterGradient = mix(waterGradient, uWaterSheen, clamp(sunSheen, 0.0, 0.15));
  waterGradient = mix(waterGradient, uWaterSheen, windSlick);
  diffuseColor.rgb = mix(waterGradient, uWaterSheen, waterFresnel * 0.55);
${river ? `
  if (vWaterMask.x > 0.5) {
    vec3 deep = diffuseColor.rgb * vec3(0.26, 0.58, 0.72);
    float gravel = smoothstep(0.56, 0.72, texture2D(uDetail, waterWorldXZ / 13.0).r);
    vec3 shallows = mix(uWaterSheen * vec3(0.58, 1.06, 1.17), uSand * 1.35, gravel * 0.78);
    float ripple = texture2D(uDetail, waterWorldXZ * vec2(0.035, 0.27) + uTime * 0.035).r;
    diffuseColor.rgb = mix(deep, shallows, vWaterMask.y) + uWaterSheen * smoothstep(0.62, 0.76, ripple) * 0.48;
  }` : ''}
`);
  };
  material.customProgramCacheKey = () => river ? 'terrain-river-v1' : 'commander-wars-terrain-water-v1';
  material.userData.ownedRuntimeMaterial = true;
  material.userData.ownedTextures = [detail];
  material.userData.terrainUniforms = uniforms;
  material.userData.uTime = uniforms.uTime;
  return material;
}

function segmentDistance(x: number, z: number, fromX: number, fromZ: number, dx: number, dz: number, lengthSquared: number): number {
  const along = clamp01(((x - fromX) * dx + (z - fromZ) * dz) / lengthSquared);
  return Math.hypot(x - fromX - dx * along, z - fromZ - dz * along);
}

function pointInPolygon(x: number, z: number, points: readonly { x: number; z: number }[]): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i], b = points[j];
    if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

function polygonEdgeDistance(x: number, z: number, points: readonly { x: number; z: number }[]): number {
  let nearest = Infinity;
  for (let index = 0; index < points.length; index++) {
    const from = points[index], to = points[(index + 1) % points.length];
    const dx = to.x - from.x, dz = to.z - from.z, lengthSquared = dx * dx + dz * dz;
    nearest = Math.min(nearest, segmentDistance(x, z, from.x, from.z, dx, dz, lengthSquared));
  }
  return nearest;
}

interface PreparedLane {
  fromX: number;
  fromZ: number;
  dx: number;
  dz: number;
  lengthSquared: number;
  width: number;
  baseX?: number;
  baseZ?: number;
  baseHalf?: number;
}

function prepareLane(lane: MapLane, map: MapDefinition): PreparedLane {
  const territory = map.territories.find(entry => entry.site === lane.territory);
  return {
    fromX: lane.from.x,
    fromZ: lane.from.z,
    dx: lane.to.x - lane.from.x,
    dz: lane.to.z - lane.from.z,
    lengthSquared: (lane.to.x - lane.from.x) ** 2 + (lane.to.z - lane.from.z) ** 2,
    width: lane.width,
    baseX: territory?.base.x,
    baseZ: territory?.base.z,
    baseHalf: territory?.base.half,
  };
}

function rasterizePatch(
  target: Float32Array,
  resolution: number,
  half: number,
  step: number,
  points: readonly { x: number; z: number }[],
  strength: number,
  seed: number,
) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const point of points) {
    minX = Math.min(minX, point.x); maxX = Math.max(maxX, point.x);
    minZ = Math.min(minZ, point.z); maxZ = Math.max(maxZ, point.z);
  }
  const minColumn = Math.max(0, Math.floor((minX + half) / step));
  const maxColumn = Math.min(resolution - 1, Math.ceil((maxX + half) / step));
  const minRow = Math.max(0, Math.floor((minZ + half) / step));
  const maxRow = Math.min(resolution - 1, Math.ceil((maxZ + half) / step));
  for (let row = minRow; row <= maxRow; row++) {
    const z = -half + (row + 0.5) * step;
    for (let column = minColumn; column <= maxColumn; column++) {
      const x = -half + (column + 0.5) * step;
      const inside = pointInPolygon(x, z, points);
      const edgeDistance = polygonEdgeDistance(x, z, points);
      const signedDistance = inside ? edgeDistance : -edgeDistance;
      const edgeNoise = (fbm(x * 0.15, z * 0.15, seed, 2) - 0.5) * 1.6;
      const weight = strength * smoothstep(-0.9, 0.9, signedDistance + edgeNoise);
      const index = row * resolution + column;
      if (weight > target[index]) target[index] = weight;
    }
  }
}

function rasterizeRut(target: Float32Array, resolution: number, half: number, step: number, rut: ReturnType<typeof laneRutSegments>[number]) {
  const dx = rut.to.x - rut.from.x, dz = rut.to.z - rut.from.z, lengthSquared = dx * dx + dz * dz;
  const reach = rut.width * 0.5 + 0.35;
  const minColumn = Math.max(0, Math.floor((Math.min(rut.from.x, rut.to.x) - reach + half) / step));
  const maxColumn = Math.min(resolution - 1, Math.ceil((Math.max(rut.from.x, rut.to.x) + reach + half) / step));
  const minRow = Math.max(0, Math.floor((Math.min(rut.from.z, rut.to.z) - reach + half) / step));
  const maxRow = Math.min(resolution - 1, Math.ceil((Math.max(rut.from.z, rut.to.z) + reach + half) / step));
  for (let row = minRow; row <= maxRow; row++) {
    const z = -half + (row + 0.5) * step;
    for (let column = minColumn; column <= maxColumn; column++) {
      const x = -half + (column + 0.5) * step;
      const distance = segmentDistance(x, z, rut.from.x, rut.from.z, dx, dz, lengthSquared);
      const weight = 1 - smoothstep(rut.width * 0.5, reach, distance);
      const index = row * resolution + column;
      if (weight > target[index]) target[index] = weight;
    }
  }
}

/**
 * Make a deterministic RGBA ground mask over world x,z in [-map.size.half, +map.size.half].
 * Texel columns increase with world x and rows increase with world z; RGBA stores ochre,
 * grass, rut darkness and wet-loam darkening respectively.
 */
export function planGroundSplat(map: MapDefinition, resolution = 512): GroundSplatPlan {
  const half = map.size.half;
  if (!Number.isInteger(resolution) || resolution < 2) throw new RangeError('Ground splat resolution must be an integer of at least 2');
  if (!Number.isFinite(half) || half <= 0) throw new RangeError('Ground splat needs a positive Map size');
  const pixelCount = resolution * resolution, data = new Uint8Array(pixelCount * 4);
  const grass = new Float32Array(pixelCount), ruts = new Float32Array(pixelCount);
  const step = half * 2 / resolution;

  const plans = [
    planWildGroundPatches(
      { x: map.arena.x, z: map.arena.z, width: map.arena.half * 2, depth: map.arena.half * 2 },
      map.lanes,
      [{ x: map.boss.x, z: map.boss.z, radius: map.boss.radius + 4 }, { x: map.merchant.x, z: map.merchant.z, radius: map.merchant.radius + 4 }],
    ),
    ...map.territories.map(({ base, flagPositions }) => planWildGroundPatches(
      { x: base.x, z: base.z, width: base.half * 2 - 10, depth: base.half * 2 - 10 },
      map.lanes,
      [{ x: base.x, z: base.z, radius: 8 }, ...flagPositions.map(flag => ({ x: flag.x, z: flag.z, radius: 2.5 }))],
    )),
  ];
  let patchSeed = 241;
  for (const plan of plans) for (const patch of plan.patches) {
    if (patch.kind !== 'hollow') rasterizePatch(grass, resolution, half, step, patch.points, patch.kind === 'scrub' ? 0.76 : 0.96, patchSeed++ * 79);
  }

  for (const lane of map.lanes) for (const rut of laneRutSegments(lane)) rasterizeRut(ruts, resolution, half, step, rut);
  const preparedLanes = map.lanes.map(lane => prepareLane(lane, map));
  for (let row = 0; row < resolution; row++) {
    const z = -half + (row + 0.5) * step;
    for (let column = 0; column < resolution; column++) {
      const x = -half + (column + 0.5) * step, index = row * resolution + column;
      const broad = fbm(x * 0.035, z * 0.035, 1207, 3);
      const edgeNoise = (fbm(x * 0.12, z * 0.12, 445, 2) - 0.5) * 3;
      const grassFieldNoise = fbm(x * 0.09, z * 0.09, 908, 2);
      let ochre = 0, verge = 0, grassOutsideLane = 1, onLane = false;
      for (const lane of preparedLanes) {
        const distance = segmentDistance(x, z, lane.fromX, lane.fromZ, lane.dx, lane.dz, lane.lengthSquared);
        if (distance <= lane.width / 2) onLane = true;
        const inner = lane.width * 0.30 + edgeNoise, outer = lane.width * 0.46 + edgeNoise;
        let weight = 1 - smoothstep(inner, outer, distance);
        let laneEndFade = 1;
        if (lane.baseX !== undefined && lane.baseZ !== undefined && lane.baseHalf !== undefined) {
          const baseDistance = Math.hypot(x - lane.baseX, z - lane.baseZ);
          laneEndFade = smoothstep(lane.baseHalf * 0.18, lane.baseHalf * 0.66, baseDistance);
          weight *= laneEndFade;
        }
        const bleed = smoothstep(lane.width * 0.47 + edgeNoise, lane.width * 0.54 + edgeNoise, distance)
          * (1 - smoothstep(lane.width * 0.63 + edgeNoise, lane.width * 0.70 + edgeNoise, distance))
          * smoothstep(0.62, 0.82, grassFieldNoise) * 0.24 * laneEndFade;
        ochre = Math.max(ochre, weight, bleed);
        grassOutsideLane = Math.min(grassOutsideLane, smoothstep(lane.width * 0.36, lane.width * 0.46, distance));
        const vergeWeight = smoothstep(lane.width * 0.42 + edgeNoise, lane.width * 0.48 + edgeNoise, distance)
          * (1 - smoothstep(lane.width * 0.60 + edgeNoise, lane.width * 0.68 + edgeNoise, distance));
        verge = Math.max(verge, vergeWeight);
      }
      const grassNoise = 0.78 + broad * 0.42;
      const fieldGrass = smoothstep(0.44, 0.70, grassFieldNoise) * 0.98 * grassOutsideLane;
      let grassWeight = Math.max(grass[index] * grassNoise, fieldGrass, verge * smoothstep(0.32, 0.68, broad));
      for (const { base } of map.territories) {
        const inBase = Math.abs(x - base.x) <= base.half - 5 && Math.abs(z - base.z) <= base.half - 5;
        if (inBase && (Math.abs(x - base.x) < 1.8 || Math.abs(z - base.z) < 1.8)) grassWeight = 0;
      }
      // The old islands were surrounded by sea. Keep their playable outlines legible
      // on the continuous mesh with cooler, darker wild ground between them.
      if (map.terrain && !onLane &&
          (Math.abs(x - map.arena.x) > map.arena.half || Math.abs(z - map.arena.z) > map.arena.half) &&
          !map.territories.some(({ base }) => Math.abs(x - base.x) <= base.half && Math.abs(z - base.z) <= base.half)) {
        grassWeight = 1;
      }
      const centerWet = Math.exp(-Math.hypot(x - map.arena.x, z - map.arena.z) / (map.arena.half * 0.84)) * 0.28;
      const wet = clamp01(0.045 + smoothstep(0.52, 0.79, broad) * 0.28 + centerWet);
      const offset = index * 4;
      data[offset] = Math.round(clamp01(ochre) * 255);
      data[offset + 1] = Math.round(clamp01(grassWeight) * 255);
      data[offset + 2] = Math.round(ruts[index] * 255);
      data[offset + 3] = Math.round(wet * 255);
    }
  }
  return { data, resolution, half };
}
