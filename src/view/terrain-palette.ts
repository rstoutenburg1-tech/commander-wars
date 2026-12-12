import type { MapLane } from '../game/maps';

/** View-only colours for ground, water, ruins, wilds and neutral markers. */
export const WORLD_PALETTE = {
  // Lift and cool the authored albedos to offset the warm key and grade.
  fieldLoam: '#9B9890',
  ashStone: '#A8A399',
  dryOchre: '#B89E7B',
  mossOlive: '#5F8A4F',
  smoke: '#81888A',
  oldBlood: '#33251F',
  darkOlive: '#627F58',
  scrubOlive: '#7D9765',
  roadRut: '#A99073',
  roadEdge: '#8C9271',
  wetLoam: '#85745F',
  water: '#657D8D',
  shallowWater: '#B5AC94',
  waterSheen: '#A8B8B4',
  waterReflection: '#C2CFD1',
  stoneShade: '#8E8A80',
  timber: '#806E54',
  darkTimber: '#706350',
  bronze: '#A08A6B',
  neutralSteel: '#899294',
  bone: '#D0C9BB',
} as const;

function rgb(hex: string): [number, number, number] {
  const value = hex.replace(/^#/, '');
  if (!/^[\da-f]{6}$/i.test(value)) throw new Error(`Expected a six-digit hex colour: ${hex}`);
  return [0, 2, 4].map(index => parseInt(value.slice(index, index + 2), 16) / 255) as [number, number, number];
}

/** HSL saturation of a CSS hex colour, from 0 (grey) to 1 (fully vivid). */
export function saturation(hex: string): number {
  const channels = rgb(hex);
  const max = Math.max(...channels), min = Math.min(...channels), lightness = (max + min) / 2;
  const range = max - min;
  return range === 0 ? 0 : range / (1 - Math.abs(2 * lightness - 1));
}

/** Highest sRGB channel, used to keep terrain albedos out of near-black. */
export function value(hex: string): number {
  return Math.max(...rgb(hex));
}

/** HSL hue in degrees; green albedos compensate for the warm match grade. */
export function hueDegrees(hex: string): number {
  const channels = rgb(hex), max = Math.max(...channels), min = Math.min(...channels), range = max - min;
  if (range === 0) return 0;
  let hue: number;
  if (max === channels[0]) hue = 60 * (((channels[1] - channels[2]) / range) % 6);
  else if (max === channels[1]) hue = 60 * ((channels[2] - channels[0]) / range + 2);
  else hue = 60 * ((channels[0] - channels[1]) / range + 4);
  return (hue + 360) % 360;
}

export interface TerrainVariationArea { x: number; z: number; width: number; depth: number }
export interface TerrainExclusion { x: number; z: number; radius: number }
export interface GroundPatchPoint { x: number; z: number }
export interface WildGroundPatch {
  points: GroundPatchPoint[];
  center: GroundPatchPoint;
  kind: 'moss' | 'scrub' | 'hollow';
  area: number;
}
export interface WildGroundPatchPlan {
  patches: WildGroundPatch[];
  eligibleCells: number;
  eligibleArea: number;
  grassArea: number;
}

function segmentDistance(point: GroundPatchPoint, from: GroundPatchPoint, to: GroundPatchPoint): number {
  const dx = to.x - from.x, dz = to.z - from.z;
  const lengthSquared = dx * dx + dz * dz;
  if (lengthSquared === 0) return Math.hypot(point.x - from.x, point.z - from.z);
  const along = Math.max(0, Math.min(1, ((point.x - from.x) * dx + (point.z - from.z) * dz) / lengthSquared));
  return Math.hypot(point.x - from.x - dx * along, point.z - from.z - dz * along);
}

function polygonArea(points: readonly GroundPatchPoint[]): number {
  let sum = 0;
  for (let index = 0; index < points.length; index++) {
    const current = points[index], next = points[(index + 1) % points.length];
    sum += current.x * next.z - next.x * current.z;
  }
  return Math.abs(sum) / 2;
}

/** Plan broad, irregular ground patches over open arena cells outside lanes and landmarks. */
export function planWildGroundPatches(
  area: TerrainVariationArea,
  lanes: readonly Pick<MapLane, 'from' | 'to' | 'width'>[],
  exclusions: readonly TerrainExclusion[] = [],
): WildGroundPatchPlan {
  if (![area.x, area.z, area.width, area.depth].every(Number.isFinite) || area.width <= 0 || area.depth <= 0) {
    throw new RangeError('Wild ground patches need a finite, non-zero area');
  }
  const columns = 8, rows = 8, cellWidth = area.width / columns, cellDepth = area.depth / rows;
  const cellArea = cellWidth * cellDepth, halfDiagonal = Math.hypot(cellWidth, cellDepth) / 2;
  const candidates: { column: number; row: number; center: GroundPatchPoint; score: number }[] = [];
  for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
    const center = {
      x: area.x - area.width / 2 + (column + 0.5) * cellWidth,
      z: area.z - area.depth / 2 + (row + 0.5) * cellDepth,
    };
    if (lanes.some(lane => segmentDistance(center, lane.from, lane.to) < lane.width / 2 + halfDiagonal)) continue;
    if (exclusions.some(exclusion => Math.hypot(center.x - exclusion.x, center.z - exclusion.z) < exclusion.radius + halfDiagonal)) continue;
    const broadNoise = Math.sin(column * 0.61 + row * 0.29 + 0.6) + Math.cos(row * 0.53 - column * 0.23 + 1.1) + Math.sin((column + row) * 0.21);
    candidates.push({ column, row, center, score: broadNoise + noise(row * columns + column + 401) * 0.24 });
  }
  candidates.sort((a, b) => a.score - b.score);
  const selectedCount = Math.ceil(candidates.length * 0.75);
  const selected = candidates.slice(0, selectedCount);
  const patches = selected.map(({ column, row, center }, ordinal) => {
    const index = row * columns + column;
    const points = Array.from({ length: 8 }, (_, point) => {
      const angle = point * Math.PI / 4 + (noise(index * 17 + point * 31 + 811) - 0.5) * 0.1;
      const radius = 0.46 + noise(index * 23 + point * 13 + 907) * 0.03;
      return {
        x: center.x + Math.cos(angle) * cellWidth * radius,
        z: center.z + Math.sin(angle) * cellDepth * radius,
      };
    });
    const kind: WildGroundPatch['kind'] = ordinal === 0 || ordinal % 11 === 0 ? 'hollow' : ordinal === 1 || ordinal % 7 === 0 ? 'scrub' : 'moss';
    return { points, center, kind, area: polygonArea(points) };
  });
  const eligibleArea = candidates.length * cellArea;
  const grassArea = patches.reduce((sum, patch) => sum + (patch.kind === 'hollow' ? 0 : patch.area), 0);
  return { patches, eligibleCells: candidates.length, eligibleArea, grassArea };
}

export interface WaterReflectionProfile { sky: number; glint: number }

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Broad sky reflection toward the map edge and a low-sun glint on the camera-facing shore. */
export function waterReflectionProfile(x: number, z: number, half: number): WaterReflectionProfile {
  if (![x, z, half].every(Number.isFinite) || half <= 0) throw new RangeError('Water reflections need finite coordinates and a positive map half-size');
  const edgeDistance = Math.max(Math.abs(x), Math.abs(z));
  const extent = half + 18;
  const depthGradient = smoothstep(-extent, extent, z) * 0.46;
  const shorelineReflection = smoothstep(half + 1, half + 18, edgeDistance) * 0.1;
  const sky = 0.03 + depthGradient + shorelineReflection;
  const lateralWidth = half * 0.62;
  const frontDistance = z - (half + 8.5);
  const sunwardLateral = x + half * 0.12;
  const frontDepth = Math.max(4.6, half * 0.16);
  const frontGlint = Math.exp(-0.5 * ((sunwardLateral / lateralWidth) ** 2 + (frontDistance / frontDepth) ** 2)) * 0.95;
  const midWaterGlint = Math.exp(-0.5 * ((x / (half * 0.82)) ** 2 + ((z - half * 0.12) / (half * 0.18)) ** 2)) * 0.6;
  const glint = Math.max(frontGlint, midWaterGlint);
  return { sky, glint };
}

export interface RutPlacement {
  from: { x: number; z: number };
  to: { x: number; z: number };
  width: number;
  track: -1 | 1;
}

const noise = (index: number) => {
  const seed = Math.sin(index * 127.1 + 311.7) * 43758.5453;
  return seed - Math.floor(seed);
};

/** Broken, subtly uneven wheel ruts offset from the centerline of a Map lane. */
export function laneRutSegments(lane: Pick<MapLane, 'from' | 'to' | 'width'>): RutPlacement[] {
  const dx = lane.to.x - lane.from.x, dz = lane.to.z - lane.from.z;
  const length = Math.hypot(dx, dz);
  if (!Number.isFinite(length) || length === 0 || !Number.isFinite(lane.width) || lane.width <= 0) {
    throw new RangeError('A lane rut needs a non-zero Map lane and positive width');
  }
  const normalX = -dz / length, normalZ = dx / length, segments: RutPlacement[] = [];
  for (const track of [-1, 1] as const) {
    let along = 0.025, index = track === -1 ? 0 : 97;
    while (along < 0.94) {
      const segmentLength = 4.5 + noise(index) * 5.5;
      const start = along * length, end = Math.min(length * 0.975, start + segmentLength);
      const offset = lane.width * (0.13 + noise(index + 1) * 0.025) * track;
      const lateral = lane.width * (noise(index + 2) - 0.5) * 0.012;
      const point = (distance: number, sideJitter: number) => ({
        x: lane.from.x + dx / length * distance + normalX * (offset + lateral + sideJitter),
        z: lane.from.z + dz / length * distance + normalZ * (offset + lateral + sideJitter),
      });
      segments.push({
        from: point(start, -0.12), to: point(end, 0.12),
        width: 0.48 + noise(index + 3) * 0.6, track,
      });
      along = end / length + (3.2 + noise(index + 4) * 3.8) / length;
      index++;
    }
  }
  return segments;
}

export type ScarQuality = 'low' | 'medium' | 'high';
export const BATTLE_SCAR_CAPS: Record<ScarQuality, number> = { low: 60, medium: 150, high: 300 };

/** Retain the newest scars, evicting oldest instances first. */
export function capBattleScars<T>(scars: readonly T[], quality: ScarQuality): T[] {
  return scars.slice(-BATTLE_SCAR_CAPS[quality]);
}

export function battleScarCap(quality: ScarQuality): number {
  return BATTLE_SCAR_CAPS[quality];
}
