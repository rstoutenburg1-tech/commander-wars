import type { Point } from '../core';
import type { MapCrossing, MapRiver, MapRiverPoint, MapTerrain, TerrainShape } from './terrain';

/**
 * Terrain of the default Map: pure functions of coordinates that produce plain data (ADR 0002).
 * Nothing here reads another feature's registry. Metres, 625 m across (half 312.5).
 *
 * Layout in words (the lanes, bases, arena and cliffs have the full symmetry of the square: four rotations and the
 * mirror through each diagonal, so the four Teams are treated alike; only the far reaches of the feeder streams, which
 * lie outside any walkable ground, meander with rotational symmetry alone):
 * - Water is a mid-map feature. No water touches a base or its outer Gate (a Map validation rule keeps it 30 m clear;
 *   here the nearest water or bridge ramp is about 56 m from a Gate).
 * - Two rivers enter the Map from the north and the south edge, run down the gaps between the bases, divide round the
 *   central hill (the arena, the boss and the merchant) in a loop about 270 m across, and leave by the east and the west
 *   edge. The loop is a meandering ring: it bulges outwards towards the gaps and is pinched in where each lane meets it,
 *   and its width varies from 15 to 22 m. The feeder streams meander and thin towards the Map edge.
 * - The river lies in a shallow valley: the ground falls 2.2 m from the top of the bank to the bed over about 28 m, so the
 *   banks slope down to the water, and a broad swale 1 m deep lies about it.
 * - Each lane meets the loop once, 133 m from the centre, square to the bank. There it crosses by a 24 m ford (a raised
 *   gravel bed, 0.4 m deep) in the middle of the lane, and by two 8 m bridges 22 m to either side, each with 16 m ramps up the bank and laid square to
 *   the bank where it stands. The arena corner outside the loop is cut off from every other corner, so a base cannot
 *   reach the arena or a neighbour without crossing its own loop crossing and then the neighbour's.
 * - Cliff outcrops flank each lane between the crossing and the Gate and narrow the road from 60 m to 40 m.
 * - Four standing stones (cliff) sit on the arena axes, outside the merchant's safe zone, on the central hill.
 * - A cliff bluff rises on each side of each lane at its Gate, just outside its edges, so a wall across the lane at the
 *   Gate ends in rock on both sides without narrowing the road (see default-fortifications.ts).
 * - Only the Keep, Barracks and Workshop stand inside a base's wall. The gold mine, quarry and lumber
 *   camp stand outside it, set into the country: a rock hillside (cliff with real height) behind each
 *   gold mine and a cliff face behind each quarry, on ground that is not walkable anyway. The full
 *   symmetry gives each rock a mirror image across the lane (beside the lumber camp, for the quarry's
 *   face): plain scenery.
 * - Hills: a low mound under the arena, a hill on each flank of every lane, a hill on each side of every feeder stream
 *   and a gentle rise behind every base. They peak at about 14 m. Lanes, the arena and the bases stay gentle enough to
 *   read as walkable.
 */
export const DEFAULT_TERRAIN_CELL = 2.5;
const HALF = 312.5;
/** Distance of the river loop's centre line from the Map centre where a lane crosses it (on the diagonal). */
export const RIVER_LANE_RADIUS = 133;
/** How far the loop bulges outwards at the axes, where the feeder streams join. */
const BULGE = 8;
const BANK_RUN = 28, BED_DEPTH = 2.2, FORD_BED = 0.82;
const FORD_WIDTH = 24, BRIDGE_WIDTH = 8, BRIDGE_OFFSET = 22, FORD_OVERHANG = 3.5, BRIDGE_APPROACH = 16;
const ARM_LENGTH = 195, ARM_STEP = 6.5, ARM_MEANDER_START = 60;
const round2 = (value: number) => Math.round(value * 100) / 100;
const smooth = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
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

// River loop: s = 0 on a diagonal (where a lane crosses), s = 1 on an axis (where a feeder stream joins).
const ringRadius = (s: number) => RIVER_LANE_RADIUS + BULGE * smooth(s) + 2.2 * (1 - Math.cos(2 * Math.PI * s)) + 1.3 * (1 - Math.cos(6 * Math.PI * s));
const ringWidth = (s: number) => 15 + 3.5 * smooth(s) + 1.6 * (1 - Math.cos(4 * Math.PI * s));
/** The centre line of the loop at angle `phi` degrees from the +x axis, 0 to 90. Exactly mirrored about the diagonal. */
function ringAt(phi: number): MapRiverPoint {
  if (phi > 45) { const m = ringAt(90 - phi); return { x: m.z, z: m.x, width: m.width }; }
  const s = (45 - phi) / 45, radius = ringRadius(s), angle = phi * Math.PI / 180;
  return { x: round2(radius * Math.cos(angle)), z: round2(radius * Math.sin(angle)), width: round2(ringWidth(s)) };
}
const turnPoint = (p: MapRiverPoint): MapRiverPoint => ({ ...rotate(p), width: p.width });
const RING_STEPS = 48;
/** The loop's first quadrant, from the +x axis to the +z axis. */
const QUADRANT: MapRiverPoint[] = Array.from({ length: RING_STEPS + 1 }, (_, k) => ringAt(90 * k / RING_STEPS));
function turnsOf(points: MapRiverPoint[]): MapRiverPoint[][] {
  const out = [points];
  for (let k = 1; k < 4; k++) out.push(out[k - 1].map(turnPoint));
  return out;
}
/** A feeder stream leaving the loop along the +x axis: it runs straight where it could touch walkable ground and meanders beyond. */
function arm(): MapRiverPoint[] {
  const start = QUADRANT[0], out: MapRiverPoint[] = [];
  for (let t = 0; t <= ARM_LENGTH + 1e-9; t += ARM_STEP) {
    const amplitude = 9 * smooth((t - ARM_MEANDER_START) / 70);
    out.push({
      x: round2(start.x + t), z: round2(amplitude * Math.sin(2 * Math.PI * (t - ARM_MEANDER_START) / 85)),
      width: round2(start.width - 7.5 * smooth(t / ARM_LENGTH) + 1.2 * Math.sin(t / 17)),
    });
  }
  out[0] = start;
  return out;
}
const ARMS = turnsOf(arm());

/** River reaches in flow order. The north and south streams run in and divide round the hill; the east and west streams run out. */
function buildRivers(): MapRiver[] {
  const quadrants = turnsOf(QUADRANT);
  return [
    { name: 'north stream', points: [...ARMS[1]].reverse() },
    { name: 'south stream', points: [...ARMS[3]].reverse() },
    // The first quadrant runs from the east axis to the north axis; the water goes the other way, from the north to the east.
    { name: 'north-east branch', points: [...quadrants[0]].reverse() },
    { name: 'north-west branch', points: quadrants[1] },
    { name: 'south-west branch', points: [...quadrants[2]].reverse() },
    { name: 'south-east branch', points: quadrants[3] },
    { name: 'east stream', points: ARMS[0] },
    { name: 'west stream', points: ARMS[2] },
  ];
}

/** One shape per chord keeps each rasterised bounding box small. */
function riverShapes(rivers: MapRiver[]): TerrainShape[] {
  const shapes: TerrainShape[] = [];
  for (const river of rivers) for (let i = 0; i + 1 < river.points.length; i++) {
    const a = river.points[i], b = river.points[i + 1];
    shapes.push({ path: [{ x: a.x, z: a.z }, { x: b.x, z: b.z }], width: round2((a.width + b.width) / 2) });
  }
  return shapes;
}

/** The ford and the two bridges of the (+,+) lane (Territory 3), each laid square to the bank, as polygons with their spans. */
function crossingsOfLane() {
  const halfDepth = ringWidth(0) / 2 + FORD_OVERHANG, lane = (u: number, v: number) => lanePoint(u, v);
  const ford: MapCrossing = { kind: 'ford', territory: 3, start: lane(RIVER_LANE_RADIUS + halfDepth, 0), end: lane(RIVER_LANE_RADIUS - halfDepth, 0), width: FORD_WIDTH };
  const fordShape: Point[] = [lane(RIVER_LANE_RADIUS + halfDepth, FORD_WIDTH / 2), lane(RIVER_LANE_RADIUS - halfDepth, FORD_WIDTH / 2), lane(RIVER_LANE_RADIUS - halfDepth, -FORD_WIDTH / 2), lane(RIVER_LANE_RADIUS + halfDepth, -FORD_WIDTH / 2)];
  // The bridge on the +v side: the point of the centre line that lies BRIDGE_OFFSET across the lane, and its normal.
  let lo = 0, hi = 40;
  for (let k = 0; k < 60; k++) {
    const mid = (lo + hi) / 2, p = ringAt(45 - mid);
    if ((p.x - p.z) / Math.SQRT2 < BRIDGE_OFFSET) lo = mid; else hi = mid;
  }
  const phi = 45 - (lo + hi) / 2, centre = ringAt(phi), before = ringAt(phi - 0.1), after = ringAt(phi + 0.1);
  const tx = after.x - before.x, tz = after.z - before.z, length = Math.hypot(tx, tz);
  let nx = -tz / length, nz = tx / length;
  if (nx * centre.x + nz * centre.z < 0) { nx = -nx; nz = -nz; }
  const tangent = { x: tx / length, z: tz / length }, reach = centre.width / 2 + BRIDGE_APPROACH, half = BRIDGE_WIDTH / 2;
  const at = (n: number, t: number): Point => ({ x: round2(centre.x + nx * n + tangent.x * t), z: round2(centre.z + nz * n + tangent.z * t) });
  const bridge: MapCrossing = { kind: 'bridge', territory: 3, start: at(reach, 0), end: at(-reach, 0), width: BRIDGE_WIDTH };
  // The shape is a path whose round caps (radius half the width) reach the span's ends; the view reads the deck from the path, so the ends
  // stand 12 m up the bank, where the ground has risen, and the deck climbs from there over the water.
  const bridgePath: Point[] = [at(reach - half, 0), at(-(reach - half), 0)];
  const mirror = (c: MapCrossing): MapCrossing => ({ ...c, start: swap(c.start), end: swap(c.end) });
  return { ford, fordShape, bridges: [bridge, mirror(bridge)], bridgePaths: [bridgePath, bridgePath.map(swap)] };
}

function crossings() {
  const lane = crossingsOfLane();
  // Territory 3 turns into 0, 0 into 1 and 1 into 2, as in default-fortifications.ts.
  const territories = [3, 0, 1, 2];
  const turnCrossing = (c: MapCrossing, k: number): MapCrossing => {
    let start = c.start, end = c.end;
    for (let i = 0; i < k; i++) { start = rotate(start); end = rotate(end); }
    return { ...c, territory: territories[k], start, end };
  };
  const fords = turns(lane.fordShape).map(polygon => ({ polygon }));
  const bridges = [...turns(lane.bridgePaths[0]), ...turns(lane.bridgePaths[1])].map(path => ({ path, width: BRIDGE_WIDTH }));
  const spans: MapCrossing[] = [];
  for (let k = 0; k < 4; k++) spans.push(turnCrossing(lane.ford, k), turnCrossing(lane.bridges[0], k), turnCrossing(lane.bridges[1], k));
  return { fords, bridges, spans };
}

function cliffShapes(): TerrainShape[] {
  // Flank outcrops between the crossing and the Gate: u runs along the lane, v across it.
  const flank = ([[168, 24], [176, 20], [190, 20], [194, 26], [194, 36], [168, 36]] as [number, number][]).map(([u, v]) => lanePoint(u, v));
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
  // A hill 112 m to either side of every lane, beyond the crossing.
  { ...lanePoint(170, 112), height: 13, spread: 36 },
  // A hill each side of every feeder stream, between two bases.
  { x: 270, z: 55, height: 12, spread: 32 },
  // A rise behind each base.
  { x: 292, z: 292, height: 8, spread: 42 },
  // Rock of the gate bluffs, either side of every lane at its Gate: three narrow peaks 10 m outside the lane edge, so the road stays gentle.
  ...[212, 218, 224].map(u => ({ ...lanePoint(u, 40), height: 8.5, spread: 3.2 })),
  // Rock behind each gold mine (a hillside) and each quarry (a cliff face).
  { x: 120, z: 229, height: 11, spread: 6.5 },
  { x: 134, z: 292, height: 11, spread: 6.5 },
] as Bump[]).flatMap(bump => orbit(bump).map(({ x, z }) => ({ ...bump, x, z })));

interface Chord { ax: number; az: number; bx: number; bz: number; wa: number; wb: number; x0: number; x1: number; z0: number; z1: number }
/** The river's chords with bounding boxes padded by the reach of the bank, so a sample only visits the chords near it. */
function riverChords(rivers: MapRiver[]): Chord[] {
  const out: Chord[] = [];
  for (const river of rivers) for (let i = 0; i + 1 < river.points.length; i++) {
    const a = river.points[i], b = river.points[i + 1], reach = Math.max(a.width, b.width) / 2 + BANK_RUN + 1;
    out.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, wa: a.width, wb: b.width, x0: Math.min(a.x, b.x) - reach, x1: Math.max(a.x, b.x) + reach, z0: Math.min(a.z, b.z) - reach, z1: Math.max(a.z, b.z) + reach });
  }
  return out;
}
/** Distance from (x, z) to the nearest water's edge: negative in the water, `BANK_RUN` when the river is that far or farther. */
function edgeDistance(chords: readonly Chord[], x: number, z: number): number {
  let best = BANK_RUN;
  for (const c of chords) {
    if (x < c.x0 || x > c.x1 || z < c.z0 || z > c.z1) continue;
    const dx = c.bx - c.ax, dz = c.bz - c.az, t = Math.max(0, Math.min(1, ((x - c.ax) * dx + (z - c.az) * dz) / (dx * dx + dz * dz || 1)));
    const edge = Math.hypot(x - (c.ax + dx * t), z - (c.az + dz * t)) - (c.wa + (c.wb - c.wa) * t) / 2;
    if (edge < best) best = edge;
  }
  return best;
}

function heightAt(chords: readonly Chord[], x: number, z: number): number {
  // Fold into one octant so every symmetric image evaluates exactly the same numbers.
  const hi = Math.max(Math.abs(x), Math.abs(z)), lo = Math.min(Math.abs(x), Math.abs(z));
  let height = 1.5 * Math.cos(hi / 60) * Math.cos(lo / 60);
  for (const bump of BUMPS) {
    const dx = hi - bump.x, dz = lo - bump.z;
    height += bump.height * Math.exp(-(dx * dx + dz * dz) / (2 * bump.spread * bump.spread));
  }
  // A broad swale about the river's skeleton (a loop and the four axes), symmetric by construction.
  const axis = RIVER_LANE_RADIUS + BULGE;
  const toLoop = Math.abs(Math.hypot(hi, lo) - axis - 3), toAxis = hi >= axis ? lo : Math.hypot(axis - hi, lo);
  const swale = Math.min(toLoop, toAxis) / 65;
  height -= Math.exp(-swale * swale);
  // The channel: a flat bed with banks that slope up over BANK_RUN metres, raised to a gravel bed at each ford.
  const edge = edgeDistance(chords, x, z);
  if (edge < BANK_RUN) {
    const profile = edge <= 0 ? 1 : 1 - smooth(edge / BANK_RUN);
    const u = (hi + lo) / Math.SQRT2, v = (hi - lo) / Math.SQRT2;
    const q = Math.hypot(Math.max(0, v - FORD_WIDTH / 2 + 1), Math.max(0, Math.abs(u - RIVER_LANE_RADIUS) - ringWidth(0) / 2));
    height -= BED_DEPTH * profile * (1 - FORD_BED * (1 - smooth(q / 24)));
  }
  return Math.round(height * 20) / 20;
}

/** The default Map's Terrain: plain data, built once at import from pure coordinate functions. */
export function buildDefaultTerrain(): MapTerrain {
  const cell = DEFAULT_TERRAIN_CELL, columns = Math.round(HALF * 2 / cell), heights: number[] = [];
  const rivers = buildRivers(), chords = riverChords(rivers);
  for (let j = 0; j <= columns; j++) for (let i = 0; i <= columns; i++) heights.push(heightAt(chords, -HALF + i * cell, -HALF + j * cell));
  const { fords, bridges, spans } = crossings();
  return { cell, heights, deepWater: riverShapes(rivers), cliffs: cliffShapes(), fords, bridges, rivers, crossings: spans };
}
