import type { Point } from '../core';
import type { MapTerrain, TerrainShape } from './terrain';

/**
 * Terrain of the default Map: pure functions of coordinates that produce plain data (ADR 0002).
 * Nothing here reads another feature's registry. Metres, 625 m across (half 312.5).
 *
 * Layout in words (all of it has the full symmetry of the square: four rotations and the mirror
 * through each diagonal, so the four Teams are treated alike):
 * - A river ring, 22 m wide, circles the arena at 196 m from the centre. It crosses every lane
 *   between the arena corner and the Gate, so a base cannot reach the arena or a neighbour
 *   without crossing it.
 * - Each lane crosses the river by a 30 m central ford and two 8 m bridges 23 m to either side.
 * - Cliff outcrops flank each lane just before its crossing and narrow the road from 60 m to 40 m.
 * - Four standing stones (cliff) sit on the arena axes, outside the merchant's safe zone.
 * - Each lane's Gate stands just past the river's far bank. A cliff bluff rises on each side of the
 *   lane there, just outside its edges, so a wall across the lane at the Gate ends in rock on both
 *   sides without narrowing the road (see default-fortifications.ts).
 * - Only the Keep, Barracks and Workshop stand inside a base's wall. The gold mine, quarry and lumber
 *   camp stand outside it, set into the country: a rock hillside (cliff with real height) behind each
 *   gold mine and a cliff face behind each quarry, on ground that is not walkable anyway. The full
 *   symmetry gives each rock a mirror image across the lane (beside the lumber camp, for the quarry's
 *   face): plain scenery.
 * - Hills: a low mound under the arena, a hill on each flank of every lane, a hill on each axis
 *   between the bases and a gentle rise behind every base. They peak at about 14 m. The river bed
 *   is carved 2 m deep. Lanes, the arena and the bases stay gentle enough to read as walkable.
 */
export const DEFAULT_TERRAIN_CELL = 2.5;
const HALF = 312.5;
const RIVER_RADIUS = 196, RIVER_WIDTH = 22;
const round2 = (value: number) => Math.round(value * 100) / 100;
export const rotate = (p: Point): Point => ({ x: -p.z, z: p.x });
export const swap = (p: Point): Point => ({ x: p.z, z: p.x });
/** The four rotations of a point list about the Map centre; turning by 90 degrees is exact (negate and swap). */
function turns(points: Point[]): Point[][] {
  const out: Point[][] = [points];
  for (let k = 1; k < 4; k++) out.push(out[k - 1].map(rotate));
  return out;
}
/** A point on the lane through the (+,+) corner: u along it from the centre, v across it. Its mirror (-v) is the exact x/z swap. */
export const lanePoint = (u: number, v: number): Point => ({ x: round2((u + v) / Math.SQRT2), z: round2((u - v) / Math.SQRT2) });

function riverSegments(): TerrainShape[] {
  const octant: Point[] = [];
  for (let k = 0; k <= 8; k++) {
    const angle = Math.PI / 4 * k / 8;
    octant.push({ x: round2(RIVER_RADIUS * Math.cos(angle)), z: round2(RIVER_RADIUS * Math.sin(angle)) });
  }
  // The diagonal point must lie exactly on the diagonal so mirroring is exact.
  octant[8] = { x: octant[8].x, z: octant[8].x };
  // 0..90 degrees: the octant, then its mirror image back down to the z axis (the last point starts the next quadrant).
  const quadrant = [...octant, ...octant.slice(0, 8).reverse().map(swap)].slice(0, 16);
  const ring = turns(quadrant).flat();
  ring.push(ring[0]);
  const shapes: TerrainShape[] = [];
  // One shape per chord keeps each rasterised bounding box small.
  for (let i = 0; i + 1 < ring.length; i++) shapes.push({ path: [ring[i], ring[i + 1]], width: RIVER_WIDTH });
  return shapes;
}

function crossings() {
  const fords = turns([lanePoint(182, 0), lanePoint(212, 0)]).map(path => ({ path, width: 30 }));
  const bridgePath = [lanePoint(180, 23), lanePoint(212, 23)];
  const bridges = [...turns(bridgePath), ...turns(bridgePath.map(swap))].map(path => ({ path, width: 8 }));
  return { fords, bridges };
}

function cliffShapes(): TerrainShape[] {
  // Flank outcrops: u runs along the lane, v across it.
  const flank = ([[145, 24], [153, 20], [168, 20], [172, 26], [172, 36], [145, 36]] as [number, number][]).map(([u, v]) => lanePoint(u, v));
  const stone: Point[] = [{ x: 101, z: -9 }, { x: 109, z: -6 }, { x: 110, z: 0 }, { x: 109, z: 6 }, { x: 101, z: 9 }, { x: 99, z: 0 }];
  // Gate bluffs: rock just outside each lane edge (v = 30) at the Gate (u = 217.2), 20 m along the lane.
  const bluff = ([[210, 31], [224, 31], [229, 38], [227, 46], [216, 48], [209, 43]] as [number, number][]).map(([u, v]) => lanePoint(u, v));
  return [...turns(flank), ...turns(flank.map(swap).reverse()), ...turns(stone), ...turns(bluff), ...turns(bluff.map(swap).reverse()), ...siteRocks()].map(polygon => ({ polygon }));
}

/** Rock behind the gold mine (a hillside) and the quarry (a cliff face) of Territory 0, with every symmetric image. */
function siteRocks(): Point[][] {
  const hillside: Point[] = [{ x: -131, z: 214 }, { x: -124, z: 210 }, { x: -114, z: 216 }, { x: -111, z: 230 }, { x: -117, z: 244 }, { x: -128, z: 246 }, { x: -132, z: 232 }];
  const face: Point[] = [{ x: -148, z: 282 }, { x: -136, z: 280 }, { x: -122, z: 283 }, { x: -118.5, z: 292 }, { x: -128.5, z: 298 }, { x: -146, z: 296 }];
  const images = (polygon: Point[]) => turns(polygon).flatMap(rotated => [rotated, rotated.map(swap).reverse()]);
  return [...images(hillside), ...images(face)];
}

interface Bump { x: number; z: number; height: number; spread: number }
/** The eight images of a point under the symmetry of the square, without duplicates. */
function orbit(p: Point): Point[] {
  const seen = new Set<string>(), out: Point[] = [];
  let q = p;
  for (let k = 0; k < 4; k++) {
    for (const image of [q, swap(q)]) {
      const key = `${image.x},${image.z}`;
      if (!seen.has(key)) { seen.add(key); out.push(image); }
    }
    q = rotate(q);
  }
  return out;
}
const BUMPS: Bump[] = ([
  // A low mound under the arena.
  { x: 0, z: 0, height: 5, spread: 45 },
  // A hill 100 m to either side of every lane, level with the crossing.
  { ...lanePoint(170, 100), height: 13, spread: 36 },
  // A hill on each axis between two bases.
  { x: 265, z: 0, height: 13, spread: 50 },
  // A rise behind each base.
  { x: 292, z: 292, height: 8, spread: 42 },
  // Rock of the gate bluffs, either side of every lane at its Gate: three narrow peaks 10 m outside the lane edge, so the road stays gentle.
  ...[212, 218, 224].map(u => ({ ...lanePoint(u, 40), height: 8.5, spread: 3.2 })),
  // Rock behind each gold mine (a hillside) and each quarry (a cliff face).
  { x: 120, z: 229, height: 11, spread: 6.5 },
  { x: 134, z: 292, height: 11, spread: 6.5 },
] as Bump[]).flatMap(bump => orbit(bump).map(({ x, z }) => ({ ...bump, x, z })));

function heightAt(x: number, z: number): number {
  // Fold into one octant so every symmetric image evaluates exactly the same numbers.
  const hi = Math.max(Math.abs(x), Math.abs(z)), lo = Math.min(Math.abs(x), Math.abs(z));
  let height = 1.5 * Math.cos(hi / 60) * Math.cos(lo / 60);
  for (const bump of BUMPS) {
    const dx = hi - bump.x, dz = lo - bump.z;
    height += bump.height * Math.exp(-(dx * dx + dz * dz) / (2 * bump.spread * bump.spread));
  }
  const offRiver = (Math.hypot(hi, lo) - RIVER_RADIUS) / 18;
  height -= 2 * Math.exp(-offRiver * offRiver);
  return Math.round(height * 20) / 20;
}

/** The default Map's Terrain: plain data, built once at import from pure coordinate functions. */
export function buildDefaultTerrain(): MapTerrain {
  const cell = DEFAULT_TERRAIN_CELL, columns = Math.round(HALF * 2 / cell), heights: number[] = [];
  for (let j = 0; j <= columns; j++) for (let i = 0; i <= columns; i++) heights.push(heightAt(-HALF + i * cell, -HALF + j * cell));
  const { fords, bridges } = crossings();
  return { cell, heights, deepWater: riverSegments(), cliffs: cliffShapes(), fords, bridges };
}
