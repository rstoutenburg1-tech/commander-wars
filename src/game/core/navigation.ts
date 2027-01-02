import { mapBlockers, terrainBlockingKey, terrainBlocksAt, terrainBlocksWithin, type MapDefinition } from '../maps';
import { STRUCTURES } from '../structures';
import { unitDefinition } from '../units';
import { clamp, copyPoint, distance, moveToward } from './math';
import type { Point, Structure, Unit } from './types';

// One-unit cells leave usable clearance through narrow map passages. The
// 625 m default Map is a 625x625 grid; search scratch memory is shared between
// grids of the same size (see sharedScratch) so rebuilding a grid stays cheap.
const CELL_SIZE = 1;
/** Pathfinding grid cell edge, exported so clients can describe the walkability grid. */
export const NAVIGATION_CELL_SIZE = CELL_SIZE;
const PATH_CACHE_LIMIT = 512;
const DIAGONAL = Math.SQRT2;
const PROJECTION_CLEARANCE = 0.4;
// How much farther than the nearest open cell centre the exact geometry projection may be and still win (it sits a hair inside an edge, a cell centre half a cell in).
const PROJECTION_SLACK = CELL_SIZE * 1.5;
// A weighted octile heuristic keeps cross-map search cost down; line-of-sight
// smoothing removes grid turns from the resulting route.
const HEURISTIC_WEIGHT = 2;
const NEIGHBORS = [
  { dx: 0, dz: -1, cost: 1 }, { dx: -1, dz: 0, cost: 1 }, { dx: 1, dz: 0, cost: 1 }, { dx: 0, dz: 1, cost: 1 },
  { dx: -1, dz: -1, cost: DIAGONAL }, { dx: 1, dz: -1, cost: DIAGONAL },
  { dx: -1, dz: 1, cost: DIAGONAL }, { dx: 1, dz: 1, cost: DIAGONAL },
] as const;

/** Only a box turned off the axes has `turn`: its yaw, and how far it reaches along x and z. */
interface Turn { yaw: number; sin: number; cos: number; reachX: number; reachZ: number }
interface Placement extends Point { id: string; halfWidth: number; halfDepth: number; turn?: Turn }
interface SearchScratch {
  costs: Float64Array;
  costStamp: Uint32Array;
  previous: Int32Array;
  closedStamp: Uint32Array;
  /** The open set, a binary heap: at each place of it the node and its two keys, cost + weighted heuristic and the heuristic, side by side. */
  heapNodes: Int32Array;
  heapPriorities: Float64Array;
  heapHeuristics: Float64Array;
  /** Where a node stands in the heap, while `heapStamp` is of this search. */
  heapPositions: Int32Array;
  heapStamp: Uint32Array;
  searchGeneration: number;
}
interface NavGrid {
  key: number;
  signature: string;
  min: number;
  columns: number;
  rows: number;
  walkable: Uint8Array;
  geometryEdge: Uint8Array;
  /** Cells that may hold blocked ground (a blocked, Terrain-edge or polygon-edge cell), whether or not the search uses them. */
  hazard: Uint8Array;
  /** Cells the search could use if no footprint stood on the Map. */
  ground: Uint8Array;
  footprintCells: Uint8Array;
  component: Int32Array;
  mainComponent: number;
  placements: readonly Placement[];
  /** True when any placement is turned off the axes. */
  turned: boolean;
  /** Only on one side's own grid (`gridShutting`): the placements and the Gate openings shut to that side, for the straight ways of a route. */
  routePlacements?: readonly Placement[];
  cellPaths: Map<number, number[]>;
  search?: SearchScratch;
}
interface PlacementSignature { id: string; x: number; z: number; halfWidth: number; halfDepth: number; yaw: number }
interface MapGeometrySnapshot {
  sizeHalf: number;
  arena: number[];
  lanes: number[][];
  territories: number[][];
  ravines: number[][][];
  obstacles: number[][][];
}
interface PlacementData {
  key: number;
  signature: string;
  placements: Placement[];
  structureMembers?: Map<Structure, PlacementSignature>;
  unitMembers?: Map<Unit, PlacementSignature>;
  units?: readonly Unit[];
}
interface GridCache { geometryKey: string; placementKey: number; grid: NavGrid }
interface GeometryLayer { key: string; min: number; columns: number; rows: number; walkable: Uint8Array; geometryEdge: Uint8Array; hazard: Uint8Array }
interface WalkabilityLayer { key: string; walkable: Uint8Array; footprintCells: Uint8Array; component: Int32Array; mainComponent: number; placements: readonly Placement[] }
const grids = new WeakMap<MapDefinition, GridCache>();
const livePlacementCache = new WeakMap<readonly Structure[], PlacementData>();
const staticPlacementCache = new WeakMap<MapDefinition, { sites: { territory: number; index: number; structure: string; x: number; z: number }[]; data: PlacementData }>();
const geometryKeys = new WeakMap<MapDefinition, { key: string; snapshot: MapGeometrySnapshot; terrainKey: string }>();
const activeNavigation = new WeakMap<readonly Structure[], { map: MapDefinition; units: readonly Unit[]; grid: NavGrid; geometryKey: string; base?: NavGrid }>();
const gridBuildCounts = new WeakMap<MapDefinition, number>();
const geometryLayers: GeometryLayer[] = [];
const walkabilityLayers: WalkabilityLayer[] = [];
const LAYER_CACHE_LIMIT = 4;
let nextPlacementKey = 1;
let nextGridKey = 1;
let geometryBuildCount = 0;

function stableSignature(value: string) {
  let first = 0x811c9dc5, second = 0x9e3779b9;
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    first = Math.imul(first ^ code, 0x01000193);
    second = Math.imul(second ^ code, 0x85ebca6b);
  }
  return `${(first >>> 0).toString(36)}.${(second >>> 0).toString(36)}`;
}
export const compactSignature = stableSignature;

export function projectSegment(p: Point, a: Point, b: Point): Point {
  const dx = b.x - a.x, dz = b.z - a.z;
  const t = clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
  return { x: a.x + dx * t, z: a.z + dz * t };
}
// Polygons are tiny next to the Map and most queries are far from them, so a bounding box test rejects almost every one.
const polygonBoxes = new WeakMap<readonly Point[], { left: number; right: number; top: number; bottom: number }>();
function polygonBox(polygon: readonly Point[]) {
  let box = polygonBoxes.get(polygon);
  if (!box) {
    box = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
    for (const { x, z } of polygon) { box.left = Math.min(box.left, x); box.right = Math.max(box.right, x); box.top = Math.min(box.top, z); box.bottom = Math.max(box.bottom, z); }
    polygonBoxes.set(polygon, box);
  }
  return box;
}
function insidePolygon(p: Point, polygon: readonly Point[]) {
  const box = polygonBox(polygon);
  if (p.x < box.left || p.x > box.right || p.z < box.top || p.z > box.bottom) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if ((a.z > p.z) !== (b.z > p.z) && p.x < (b.x - a.x) * (p.z - a.z) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}
// A level can hold thousands of obstacles, and the walkability grid asks about each of its 390k cells, so the
// blocking polygons are bucketed on a coarse grid (one index per blockers array, rebuilt when its length changes)
// and a query only looks at the polygons whose bounding box touches its own buckets. Answers are exactly the same
// as testing every polygon: a bucket holds every polygon whose box overlaps it.
const BUCKET = 16;
interface BlockerIndex { count: number; buckets: Map<number, number[]>; stamps: Uint32Array; generation: number }
const blockerIndexes = new WeakMap<readonly Point[][], BlockerIndex>();
const bucketKey = (bx: number, bz: number) => (bx + 4096) * 8192 + (bz + 4096);
function blockerIndex(blockers: readonly Point[][]): BlockerIndex {
  const cached = blockerIndexes.get(blockers);
  if (cached && cached.count === blockers.length) return cached;
  const buckets = new Map<number, number[]>();
  blockers.forEach((polygon, index) => {
    const box = polygonBox(polygon);
    for (let bz = Math.floor(box.top / BUCKET); bz <= Math.floor(box.bottom / BUCKET); bz++) for (let bx = Math.floor(box.left / BUCKET); bx <= Math.floor(box.right / BUCKET); bx++) {
      const key = bucketKey(bx, bz), list = buckets.get(key);
      if (list) list.push(index); else buckets.set(key, [index]);
    }
  });
  const made = { count: blockers.length, buckets, stamps: new Uint32Array(blockers.length), generation: 0 };
  blockerIndexes.set(blockers, made);
  return made;
}
/** Calls fn for each blocking polygon whose buckets touch the box (once each, ascending bucket order); stops when fn returns true. */
function someBlockerInBox(map: MapDefinition, left: number, right: number, top: number, bottom: number, fn: (polygon: Point[], index: number) => boolean): boolean {
  const blockers = mapBlockers(map);
  if (blockers.length === 0) return false;
  const index = blockerIndex(blockers);
  const generation = index.generation = (index.generation + 1) >>> 0 || 1;
  if (generation === 1) index.stamps.fill(0);
  for (let bz = Math.floor(top / BUCKET); bz <= Math.floor(bottom / BUCKET); bz++) for (let bx = Math.floor(left / BUCKET); bx <= Math.floor(right / BUCKET); bx++) {
    const list = index.buckets.get(bucketKey(bx, bz));
    if (!list) continue;
    for (const polygonIndex of list) {
      if (index.stamps[polygonIndex] === generation) continue;
      index.stamps[polygonIndex] = generation;
      if (fn(blockers[polygonIndex], polygonIndex)) return true;
    }
  }
  return false;
}
/** An authored Map (ADR 0012) has no arena, base square or lane to stand on: its playable ground is the walkable ground inside the Map's square. */
const authoredMap = (map: MapDefinition) => map.source === 'authored';
const insideMapSquare = (p: Point, map: MapDefinition) => Math.abs(p.x) <= map.size.half && Math.abs(p.z) <= map.size.half;
function walkableGeometry(p: Point, map: MapDefinition) {
  if (authoredMap(map)) {
    if (!insideMapSquare(p, map)) return false;
    for (const area of map.ravines) if (insidePolygon(p, area)) return false;
    if (someBlockerInBox(map, p.x, p.x, p.z, p.z, area => insidePolygon(p, area))) return false;
    return !(map.terrain && terrainBlocksAt(map, p.x, p.z));
  }
  const onArena = Math.abs(p.x - map.arena.x) <= map.arena.half && Math.abs(p.z - map.arena.z) <= map.arena.half;
  let onBase = false;
  for (const { base } of map.territories) if (Math.abs(p.x - base.x) <= base.half && Math.abs(p.z - base.z) <= base.half) { onBase = true; break; }
  let onLane = false;
  for (const lane of map.lanes) if (distance(p, projectSegment(p, lane.from, lane.to)) <= lane.width / 2) { onLane = true; break; }
  if (!onArena && !onBase && !onLane) return false;
  for (const area of map.ravines) if (insidePolygon(p, area)) return false;
  if (someBlockerInBox(map, p.x, p.x, p.z, p.z, area => insidePolygon(p, area))) return false;
  if (map.terrain && terrainBlocksAt(map, p.x, p.z)) return false;
  return true;
}
const CELL_GEOMETRY_RADIUS = Math.SQRT1_2;
// Routes keep this far from blocking Terrain (a cliff or deep water) so a unit steering along a route
// never clips a Terrain corner and gets projected to the far side of it.
const TERRAIN_CLEARANCE = 1;
function terrainClear(p: Point, map: MapDefinition, clearance = TERRAIN_CLEARANCE) {
  return !terrainBlocksWithin(map, p.x, p.z, clearance);
}
/** True when the cell around p straddles a Terrain cell boundary where blocking changes, so its centre cannot speak for the whole cell. */
function terrainCellEdge(p: Point, map: MapDefinition) {
  const blocked = terrainBlocksAt(map, p.x, p.z), reach = CELL_SIZE / 2 - 1e-6;
  return terrainBlocksAt(map, p.x - reach, p.z - reach) !== blocked || terrainBlocksAt(map, p.x + reach, p.z - reach) !== blocked ||
    terrainBlocksAt(map, p.x - reach, p.z + reach) !== blocked || terrainBlocksAt(map, p.x + reach, p.z + reach) !== blocked;
}
function rectangleClearance(p: Point, center: Point, half: number) {
  const dx = Math.abs(p.x - center.x), dz = Math.abs(p.z - center.z);
  return dx <= half && dz <= half ? Math.min(half - dx, half - dz) : -Infinity;
}
function geometryNeedsExactPointCheck(p: Point, map: MapDefinition, reach = CELL_GEOMETRY_RADIUS) {
  // Terrain blocking is rasterised on its own grid: cells that straddle a blocking change take the exact point check.
  if (map.terrain && terrainCellEdge(p, map)) return true;
  let playableClearance = rectangleClearance(p, map.arena, map.arena.half);
  for (const { base } of map.territories) playableClearance = Math.max(playableClearance, rectangleClearance(p, base, base.half));
  for (const lane of map.lanes) playableClearance = Math.max(playableClearance, lane.width / 2 - distance(p, projectSegment(p, lane.from, lane.to)));
  if (authoredMap(map)) playableClearance = rectangleClearance(p, { x: 0, z: 0 }, map.size.half);
  if (playableClearance <= reach) return true;
  for (const polygon of map.ravines) for (let i = 0; i < polygon.length; i++) {
    if (distance(p, projectSegment(p, polygon[i], polygon[(i + 1) % polygon.length])) <= reach) return true;
  }
  return someBlockerInBox(map, p.x - reach, p.x + reach, p.z - reach, p.z + reach, polygon => {
    for (let i = 0; i < polygon.length; i++) if (distance(p, projectSegment(p, polygon[i], polygon[(i + 1) % polygon.length])) <= reach) return true;
    return false;
  });
}
/** Routes keep this far (centre to edge) from blocking shapes on the ground: a footman (0.5 m) clears them with room to spare and the hero (1 m) is held off by the sweep. Exact queries need no such margin. */
const PLAN_CLEARANCE = 0.75;
function nearEdge(p: Point, polygon: readonly Point[], reach: number) {
  if (insidePolygon(p, polygon)) return true;
  for (let i = 0; i < polygon.length; i++) if (distance(p, projectSegment(p, polygon[i], polygon[(i + 1) % polygon.length])) < reach) return true;
  return false;
}
const RING_DX = Array.from({ length: 8 }, (_, i) => Math.cos(i * Math.PI / 4)), RING_DZ = Array.from({ length: 8 }, (_, i) => Math.sin(i * Math.PI / 4));
const groundCorners = new WeakMap<MapDefinition, Point[]>();
/**
 * Where the blocked ground outside the arena, the bases and the lanes comes to a point: the crossings of their edges that lie inside none of them. Such a tip can reach into a body
 * between two of the samples round it, so it is asked for by itself (ADR 0009).
 */
function blockedCorners(map: MapDefinition): Point[] {
  const known = groundCorners.get(map);
  if (known) return known;
  const corners: Point[] = [];
  if (!authoredMap(map)) {
    const squares = [map.arena, ...map.territories.map(territory => territory.base)];
    const edges: { zone: number; a: Point; b: Point }[] = squares.flatMap(({ x, z, half }, zone) => {
      const at = [{ x: x - half, z: z - half }, { x: x + half, z: z - half }, { x: x + half, z: z + half }, { x: x - half, z: z + half }];
      return at.map((a, i) => ({ zone, a, b: at[(i + 1) % 4] }));
    });
    map.lanes.forEach((lane, i) => {
      const length = distance(lane.from, lane.to) || 1, nx = -(lane.to.z - lane.from.z) / length * lane.width / 2, nz = (lane.to.x - lane.from.x) / length * lane.width / 2;
      for (const side of [1, -1]) edges.push({ zone: squares.length + i, a: { x: lane.from.x + nx * side, z: lane.from.z + nz * side }, b: { x: lane.to.x + nx * side, z: lane.to.z + nz * side } });
    });
    const inside = (p: Point) => squares.some(({ x, z, half }) => Math.abs(p.x - x) < half - 1e-6 && Math.abs(p.z - z) < half - 1e-6) || map.lanes.some(lane => distance(p, projectSegment(p, lane.from, lane.to)) < lane.width / 2 - 1e-6);
    for (let i = 0; i < edges.length; i++) for (let j = i + 1; j < edges.length; j++) {
      const { zone, a, b } = edges[i], other = edges[j];
      if (zone === other.zone) continue;
      const rx = b.x - a.x, rz = b.z - a.z, sx = other.b.x - other.a.x, sz = other.b.z - other.a.z, cross = rx * sz - rz * sx;
      if (Math.abs(cross) < 1e-9) continue;
      const t = ((other.a.x - a.x) * sz - (other.a.z - a.z) * sx) / cross, u = ((other.a.x - a.x) * rz - (other.a.z - a.z) * rx) / cross;
      if (t < 0 || t > 1 || u < 0 || u > 1) continue;
      const corner = { x: a.x + rx * t, z: a.z + rz * t };
      if (!inside(corner)) corners.push(corner);
    }
  }
  groundCorners.set(map, corners);
  return corners;
}
/** Exact test that a body of `radius` centred on p stands wholly on walkable Map ground: no blocking shape, ravine, Terrain or edge of the playable ground within the radius. Structures are not counted. */
function geometryFits(p: Point, map: MapDefinition, radius: number) {
  if (!walkableGeometry(p, map)) return false;
  for (const corner of blockedCorners(map)) if (Math.abs(corner.x - p.x) < radius && Math.abs(corner.z - p.z) < radius && distance(corner, p) < radius) return false;
  if (map.terrain && terrainBlocksWithin(map, p.x, p.z, radius)) return false;
  for (const area of map.ravines) if (nearEdge(p, area, radius)) return false;
  if (someBlockerInBox(map, p.x - radius, p.x + radius, p.z - radius, p.z + radius, area => nearEdge(p, area, radius))) return false;
  for (let i = 0; i < 8; i++) if (!walkableGeometry({ x: p.x + RING_DX[i] * radius, z: p.z + RING_DZ[i] * radius }, map)) return false;
  return true;
}
/** The footprint of this Unit (its own, else its definition's), or undefined. */
export const unitFootprint = (unit: Unit): { halfWidth: number; halfDepth: number; yaw?: number } | undefined => unit.footprint ?? unitDefinition(unit.kind).footprint;
function makePlacement(id: string, x: number, z: number, { halfWidth, halfDepth, yaw }: { halfWidth: number; halfDepth: number; yaw?: number }): Placement {
  if (!yaw) return { id, x, z, halfWidth, halfDepth };
  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  const turn = { yaw, sin, cos, reachX: Math.abs(cos) * halfWidth + Math.abs(sin) * halfDepth, reachZ: Math.abs(sin) * halfWidth + Math.abs(cos) * halfDepth };
  return { id, x, z, halfWidth, halfDepth, turn };
}
/** True when p is in the box grown by `margin` on each side, in the box's own axes. */
function insideTurned(p: Point, placement: Placement, turn: Turn, margin: number) {
  const dx = p.x - placement.x, dz = p.z - placement.z;
  return Math.abs(dx * turn.cos - dz * turn.sin) <= placement.halfWidth + margin && Math.abs(dx * turn.sin + dz * turn.cos) <= placement.halfDepth + margin;
}
/** A turned box's four projection points: the point of each side nearest p, pushed out from that side. Shared by the reference and the fast projection, so both get the same bits. */
function turnedProjectionPoints(p: Point, placement: Placement, turn: Turn, add: (x: number, z: number) => void) {
  const { x, z, halfWidth, halfDepth } = placement, { sin, cos } = turn;
  const dx = p.x - x, dz = p.z - z, across = dx * cos - dz * sin, along = dx * sin + dz * cos;
  const at = (u: number, v: number) => add(x + u * cos + v * sin, z - u * sin + v * cos);
  at(-halfWidth - PROJECTION_CLEARANCE, clamp(along, -halfDepth, halfDepth));
  at(halfWidth + PROJECTION_CLEARANCE, clamp(along, -halfDepth, halfDepth));
  at(clamp(across, -halfWidth, halfWidth), -halfDepth - PROJECTION_CLEARANCE);
  at(clamp(across, -halfWidth, halfWidth), halfDepth + PROJECTION_CLEARANCE);
}
const sameSignature = (left: PlacementSignature | undefined, id: string, x: number, z: number, halfWidth: number, halfDepth: number, yaw = 0) =>
  !!left && left.id === id && left.x === x && left.z === z && left.halfWidth === halfWidth && left.halfDepth === halfDepth && left.yaw === yaw;
function placementOrder(a: Placement, b: Placement) {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : a.x - b.x || a.z - b.z || a.halfWidth - b.halfWidth || a.halfDepth - b.halfDepth || (a.turn?.yaw ?? 0) - (b.turn?.yaw ?? 0);
}
function makePlacementData(placements: Placement[], structureMembers?: Map<Structure, PlacementSignature>, unitMembers?: Map<Unit, PlacementSignature>, units?: readonly Unit[]): PlacementData {
  placements.sort(placementOrder);
  const signature = JSON.stringify(placements.map(({ id, x, z, halfWidth, halfDepth, turn }) => turn ? [id, x, z, halfWidth, halfDepth, turn.yaw] : [id, x, z, halfWidth, halfDepth]));
  return { key: nextPlacementKey++, signature, placements, structureMembers, unitMembers, units };
}
function staticPlacementData(map: MapDefinition): PlacementData {
  const cached = staticPlacementCache.get(map);
  if (cached) {
    let cursor = 0, unchanged = true;
    for (const territory of map.territories) {
      if (!unchanged) break;
      for (let index = 0; index < territory.structures.length; index++) {
        const site = territory.structures[index], prior = cached.sites[cursor++];
        if (!prior || prior.territory !== territory.site || prior.index !== index || prior.structure !== site.structure || prior.x !== site.x || prior.z !== site.z) { unchanged = false; break; }
      }
    }
    if (unchanged && cursor === cached.sites.length) return cached.data;
  }
  const placements: Placement[] = [], sites: { territory: number; index: number; structure: string; x: number; z: number }[] = [];
  for (const territory of map.territories) for (let index = 0; index < territory.structures.length; index++) {
    const site = territory.structures[index], footprint = STRUCTURES[site.structure].footprint;
    sites.push({ territory: territory.site, index, structure: site.structure, x: site.x, z: site.z });
    placements.push({ id: `site:${territory.site}:${index}:${site.structure}`, x: site.x, z: site.z, ...footprint });
  }
  const data = makePlacementData(placements);
  staticPlacementCache.set(map, { sites, data });
  return data;
}
/** A finished Gate with an opening (a Kingdom one) is told apart from the solid site it was, so the walk grid is taken again. */
const unitPlacementId = (unit: Unit) => unit.opening && !unit.build ? `unit:${unit.id}:${unit.kind}:open` : `unit:${unit.id}:${unit.kind}`;
/** The two parts of a Gate's footprint beside its opening. */
function besideOpening(id: string, at: Point, { halfWidth, halfDepth, yaw = 0 }: { halfWidth: number; halfDepth: number; yaw?: number }, opening: number): Placement[] {
  const half = (halfWidth - opening) / 2, out = opening + half;
  return [-1, 1].map(side => makePlacement(`${id}:${side}`, at.x + side * out * Math.cos(yaw), at.z - side * out * Math.sin(yaw), { halfWidth: half, halfDepth, yaw }));
}
function livePlacementData(structures: readonly Structure[], units: readonly Unit[]): PlacementData {
  const cached = livePlacementCache.get(structures);
  let unchanged = cached?.structureMembers?.size === structures.length;
  if (unchanged && cached?.structureMembers) for (const structure of structures) {
    const footprint = STRUCTURES[structure.structure].footprint;
    if (!sameSignature(cached.structureMembers.get(structure), `structure:${structure.id}:${structure.structure}`, structure.x, structure.z, footprint.halfWidth, footprint.halfDepth)) { unchanged = false; break; }
  }
  let buildingUnits = 0;
  if (unchanged && cached?.unitMembers) for (const unit of units) {
    const footprint = unit.hp > 0 ? unitFootprint(unit) : undefined;
    if (!footprint) continue;
    buildingUnits++;
    if (!sameSignature(cached.unitMembers.get(unit), unitPlacementId(unit), unit.x, unit.z, footprint.halfWidth, footprint.halfDepth, footprint.yaw)) { unchanged = false; break; }
  } else unchanged = false;
  if (unchanged && cached?.unitMembers && buildingUnits !== cached.unitMembers.size) unchanged = false;
  if (unchanged && cached?.structureMembers) { cached.units = units; return cached; }

  const unitMembers = new Map<Unit, PlacementSignature>();
  const placements: Placement[] = [];
  const structureMembers = new Map<Structure, PlacementSignature>();
  for (const structure of structures) {
    const footprint = STRUCTURES[structure.structure].footprint;
    const id = `structure:${structure.id}:${structure.structure}`;
    const signature = { id, x: structure.x, z: structure.z, halfWidth: footprint.halfWidth, halfDepth: footprint.halfDepth, yaw: 0 };
    structureMembers.set(structure, signature);
    placements.push({ id, x: structure.x, z: structure.z, ...footprint });
  }
  for (const unit of units) {
    if (unit.hp <= 0) continue;
    // Gates keep their explicit open/closed crossing rule in gates.ts. Only
    // units with a footprint of their own or of their definition add blocked grid occupancy.
    const footprint = unitFootprint(unit);
    if (!footprint) continue;
    const id = unitPlacementId(unit);
    const signature = { id, x: unit.x, z: unit.z, halfWidth: footprint.halfWidth, halfDepth: footprint.halfDepth, yaw: footprint.yaw ?? 0 };
    unitMembers.set(unit, signature);
    if (unit.opening && !unit.build) placements.push(...besideOpening(id, unit, footprint, unit.opening));
    else placements.push(makePlacement(id, unit.x, unit.z, footprint));
  }
  const data = makePlacementData(placements, structureMembers, unitMembers, units);
  livePlacementCache.set(structures, data);
  return data;
}
function occupies(p: Point, placements: readonly Placement[], margin = 0) {
  for (let index = 0; index < placements.length; index++) {
    const placement = placements[index];
    if (placement.turn) { if (insideTurned(p, placement, placement.turn, margin)) return true; continue; }
    if (Math.abs(p.x - placement.x) <= placement.halfWidth + margin && Math.abs(p.z - placement.z) <= placement.halfDepth + margin) return true;
  }
  return false;
}
function walkableWithPlacements(p: Point, map: MapDefinition, placements: readonly Placement[]) {
  return walkableGeometry(p, map) && !occupies(p, placements);
}
// A real Map's blocking shapes serialise to many kilobytes and the geometry key is hashed and compared on
// every grid lookup, so the key carries a compact signature of them instead of the text.
const terrainSignatures = new WeakMap<object, string>();
function terrainSignature(map: MapDefinition) {
  if (!map.terrain) return '';
  let signature = terrainSignatures.get(map.terrain);
  if (signature === undefined) { signature = stableSignature(terrainBlockingKey(map)); terrainSignatures.set(map.terrain, signature); }
  return signature;
}
function mapGeometryKey(map: MapDefinition) {
  const cached = geometryKeys.get(map), terrainKey = terrainSignature(map);
  if (cached && cached.terrainKey === terrainKey) {
    const previous = cached.snapshot;
    let same = previous.sizeHalf === map.size.half && previous.arena[0] === map.arena.x && previous.arena[1] === map.arena.z && previous.arena[2] === map.arena.half &&
      previous.lanes.length === map.lanes.length && previous.territories.length === map.territories.length && previous.ravines.length === map.ravines.length && previous.obstacles.length === mapBlockers(map).length;
    for (let i = 0; same && i < map.lanes.length; i++) {
      const lane = map.lanes[i], before = previous.lanes[i];
      same = before[0] === lane.territory && before[1] === lane.from.x && before[2] === lane.from.z && before[3] === lane.to.x && before[4] === lane.to.z && before[5] === lane.width;
    }
    for (let i = 0; same && i < map.territories.length; i++) {
      const { site, base } = map.territories[i], before = previous.territories[i];
      same = before[0] === site && before[1] === base.x && before[2] === base.z && before[3] === base.half;
    }
    for (const [areas, beforeAreas] of [[map.ravines, previous.ravines], [mapBlockers(map), previous.obstacles]] as const) {
      for (let i = 0; same && i < areas.length; i++) {
        const polygon = areas[i], before = beforeAreas[i];
        same = polygon.length === before.length;
        for (let j = 0; same && j < polygon.length; j++) same = polygon[j].x === before[j][0] && polygon[j].z === before[j][1];
      }
      if (!same) break;
    }
    if (same) return cached.key;
  }
  const laneSnapshot = map.lanes
    .map(lane => [lane.territory, lane.from.x, lane.from.z, lane.to.x, lane.to.z, lane.width]);
  const territorySnapshot = map.territories
    .map(({ site, base }) => [site, base.x, base.z, base.half]);
  const lanes = [...map.lanes].sort((a, b) => a.territory - b.territory)
    .map(lane => [lane.territory, lane.from.x, lane.from.z, lane.to.x, lane.to.z, lane.width]);
  const territories = [...map.territories].sort((a, b) => a.site - b.site)
    .map(({ site, base }) => [site, base.x, base.z, base.half]);
  const ravines = map.ravines.map(polygon => polygon.map(({ x, z }) => [x, z]));
  const obstacles = mapBlockers(map).map(polygon => polygon.map(({ x, z }) => [x, z]));
  const snapshot: MapGeometrySnapshot = { sizeHalf: map.size.half, arena: [map.arena.x, map.arena.z, map.arena.half], lanes: laneSnapshot, territories: territorySnapshot, ravines, obstacles };
  const key = JSON.stringify([snapshot.sizeHalf, snapshot.arena, lanes, territories, ravines, obstacles]) + terrainKey + (map.source === 'authored' ? '|authored' : '');
  geometryKeys.set(map, { key, snapshot, terrainKey });
  return key;
}
export function navigationGeometryBuildCountForTests() { return geometryBuildCount; }
export function navigationGeometryKeyForTests(map: MapDefinition) { return mapGeometryKey(map); }
/** Open cells shut off in groups of at most this many, as between a wall and a tree beside it, are not planned on: a body standing there would find no way anywhere. It goes by the nearest other cell instead. */
const CRANNY = 4;
function labelComponents(walkable: Uint8Array, columns: number, rows: number) {
  const component = new Int32Array(walkable.length).fill(-1), queue = new Int32Array(walkable.length);
  let componentCount = 0, mainComponent = -1, mainSize = -1;
  for (let seed = 0; seed < walkable.length; seed++) {
    if (!walkable[seed] || component[seed] !== -1) continue;
    let head = 0, tail = 0;
    queue[tail++] = seed; component[seed] = componentCount;
    while (head < tail) {
      const current = queue[head++], x = current % columns, z = Math.floor(current / columns);
      for (const { dx, dz } of NEIGHBORS) {
        const nx = x + dx, nz = z + dz;
        if (nx < 0 || nx >= columns || nz < 0 || nz >= rows) continue;
        const next = nz * columns + nx;
        if (!walkable[next] || component[next] !== -1) continue;
        if (dx && dz && (!walkable[z * columns + nx] || !walkable[nz * columns + x])) continue;
        component[next] = componentCount; queue[tail++] = next;
      }
    }
    if (tail <= CRANNY) { for (let i = 0; i < tail; i++) { walkable[queue[i]] = 0; component[queue[i]] = -1; } continue; }
    if (tail > mainSize) { mainSize = tail; mainComponent = componentCount; }
    componentCount++;
  }
  return { component, mainComponent };
}
function getRecentLayer<T extends { key: string }>(cache: T[], key: string) {
  for (let index = 0; index < cache.length; index++) if (cache[index].key === key) {
    const [layer] = cache.splice(index, 1);
    cache.push(layer);
    return layer;
  }
  return undefined;
}
function keepRecentLayer<T extends { key: string }>(cache: T[], layer: T) {
  if (cache.length >= LAYER_CACHE_LIMIT) cache.shift();
  cache.push(layer);
}
/** Whether a point of the Map's ground is walkable: no footprint counts. */
export const groundOpen = (p: Point, map: MapDefinition) => walkableGeometry(p, map);
/** How far from a blocking shape a cell of the walk grid can depend on it, and a little more. */
const PATCH_REACH = 3;
/**
 * Puts `obstacles` in place of the Map's, which differ only in the shapes `changed`. Only the cells round those are worked out
 * again: working out the whole grid takes over a second on a large Map with thousands of shapes.
 */
export function replaceObstacles(map: MapDefinition, obstacles: Point[][], changed: readonly Point[][]) {
  const before = mapGeometryKey(map), old = geometryLayers.find(layer => layer.key === before);
  map.obstacles = obstacles;
  if (!old) return;
  const key = mapGeometryKey(map);
  if (geometryLayers.some(layer => layer.key === key)) return;
  const layer: GeometryLayer = { ...old, key, walkable: old.walkable.slice(), geometryEdge: old.geometryEdge.slice(), hazard: old.hazard.slice() };
  const { min, columns, rows } = layer;
  for (const polygon of changed) {
    const box = polygonBox(polygon);
    const cell = (v: number, most: number) => Math.max(0, Math.min(most - 1, Math.floor((v - min) / CELL_SIZE)));
    for (let z = cell(box.top - PATCH_REACH, rows); z <= cell(box.bottom + PATCH_REACH, rows); z++) for (let x = cell(box.left - PATCH_REACH, columns); x <= cell(box.right + PATCH_REACH, columns); x++) geometryCell(layer, map, x, z);
  }
  keepRecentLayer(geometryLayers, layer);
}
function geometryCell({ min, columns, walkable, geometryEdge, hazard }: GeometryLayer, map: MapDefinition, x: number, z: number) {
  const point = { x: min + (x + 0.5) * CELL_SIZE, z: min + (z + 0.5) * CELL_SIZE };
  const index = z * columns + x;
  walkable[index] = 0; geometryEdge[index] = 0; hazard[index] = 0;
  if (!walkableGeometry(point, map)) { hazard[index] = 1; return; }
  // Cells within a metre of blocking Terrain stay out of the search; exact point queries still accept them.
  if (map.terrain && !terrainClear(point, map)) { hazard[index] = 1; return; }
  const edge = geometryNeedsExactPointCheck(point, map);
  if (edge) { geometryEdge[index] = 1; hazard[index] = 1; }
  // Routes keep PLAN_CLEARANCE from every blocking shape, so a body walking a route is not pressed against it (#142); exact point queries still accept the cell.
  if (!(edge || geometryNeedsExactPointCheck(point, map, CELL_GEOMETRY_RADIUS + PLAN_CLEARANCE)) || geometryFits(point, map, PLAN_CLEARANCE)) walkable[index] = 1;
}
/**
 * Could a walker get from beside a new footprint to the Map's main ground? `felled` are the round obstacles that go when it is
 * built, on the ground of `open`, the Map without them. Looks no further than the ground close by.
 */
export function footprintReachable(box: GroundBox, felled: readonly { x: number; z: number; r: number }[], open: MapDefinition, taken: WalkGrid): boolean {
  const grid = taken as NavGrid, { columns, rows, min } = grid;
  const lost = new Set<number>();
  forEachFootprintCell(grid, makePlacement('candidate', box.x, box.z, box), index => lost.add(index));
  const freed = (index: number) => {
    if (grid.ground[index] || grid.footprintCells[index]) return false;
    const x = index % columns, p = { x: min + (x + 0.5) * CELL_SIZE, z: min + ((index - x) / columns + 0.5) * CELL_SIZE };
    return felled.some(tree => distance(tree, p) <= tree.r + PATCH_REACH) && groundOpen(p, open);
  };
  const seen = new Set<number>(lost), queue: number[] = [];
  const visit = (index: number) => {
    const x = index % columns, z = (index - x) / columns;
    for (const next of [x > 0 ? index - 1 : -1, x < columns - 1 ? index + 1 : -1, z > 0 ? index - columns : -1, z < rows - 1 ? index + columns : -1]) {
      if (next < 0 || seen.has(next) || !grid.walkable[next] && !freed(next)) continue;
      seen.add(next); queue.push(next);
    }
  };
  lost.forEach(visit);
  for (let head = 0; head < queue.length && head < 3000; head++) {
    if (grid.walkable[queue[head]] && grid.component[queue[head]] === grid.mainComponent) return true;
    visit(queue[head]);
  }
  return queue.length >= 3000;
}
function geometryLayerFor(map: MapDefinition, key: string) {
  const cached = getRecentLayer(geometryLayers, key);
  if (cached) return cached;
  const min = -map.size.half, columns = Math.ceil(map.size.half * 2 / CELL_SIZE), rows = columns;
  const walkable = new Uint8Array(columns * rows), geometryEdge = new Uint8Array(columns * rows), hazard = new Uint8Array(columns * rows);
  const layer = { key, min, columns, rows, walkable, geometryEdge, hazard };
  for (let z = 0; z < rows; z++) for (let x = 0; x < columns; x++) geometryCell(layer, map, x, z);
  keepRecentLayer(geometryLayers, layer);
  geometryBuildCount++;
  return layer;
}
/** Calls `block` for each grid cell a footprint shuts. */
function forEachFootprintCell(geometry: { min: number; columns: number; rows: number }, placement: Placement, block: (index: number) => void) {
  const margin = CELL_SIZE / 2, turn = placement.turn;
  if (turn) {
    // A cell is blocked when its square touches the turned box, as the margin of half a cell does for a box on the axes: an open cell is never asked about footprints.
    const cellMargin = margin * (Math.abs(turn.sin) + Math.abs(turn.cos)), reachX = turn.reachX + margin, reachZ = turn.reachZ + margin;
    const left = Math.max(0, Math.floor((placement.x - reachX - geometry.min) / CELL_SIZE)), right = Math.min(geometry.columns - 1, Math.floor((placement.x + reachX - geometry.min) / CELL_SIZE));
    const top = Math.max(0, Math.floor((placement.z - reachZ - geometry.min) / CELL_SIZE)), bottom = Math.min(geometry.rows - 1, Math.floor((placement.z + reachZ - geometry.min) / CELL_SIZE));
    for (let z = top; z <= bottom; z++) for (let x = left; x <= right; x++) {
      const cell = { x: geometry.min + (x + 0.5) * CELL_SIZE, z: geometry.min + (z + 0.5) * CELL_SIZE };
      if (Math.abs(cell.x - placement.x) > reachX || Math.abs(cell.z - placement.z) > reachZ || !insideTurned(cell, placement, turn, cellMargin)) continue;
      block(z * geometry.columns + x);
    }
    return;
  }
  const left = Math.max(0, Math.floor((placement.x - placement.halfWidth - margin - geometry.min) / CELL_SIZE));
  const right = Math.min(geometry.columns - 1, Math.floor((placement.x + placement.halfWidth + margin - geometry.min) / CELL_SIZE));
  const top = Math.max(0, Math.floor((placement.z - placement.halfDepth - margin - geometry.min) / CELL_SIZE));
  const bottom = Math.min(geometry.rows - 1, Math.floor((placement.z + placement.halfDepth + margin - geometry.min) / CELL_SIZE));
  for (let z = top; z <= bottom; z++) {
    const cellZ = geometry.min + (z + 0.5) * CELL_SIZE;
    if (Math.abs(cellZ - placement.z) > placement.halfDepth + margin) continue;
    for (let x = left; x <= right; x++) {
      const cellX = geometry.min + (x + 0.5) * CELL_SIZE;
      if (Math.abs(cellX - placement.x) > placement.halfWidth + margin) continue;
      block(z * geometry.columns + x);
    }
  }
}
function walkabilityLayerFor(geometryKey: string, geometry: GeometryLayer, placementData: PlacementData) {
  const key = `${geometryKey}\u0000${placementData.signature}`;
  const cached = getRecentLayer(walkabilityLayers, key);
  if (cached) return cached;
  const walkable = geometry.walkable.slice(), footprintCells = new Uint8Array(walkable.length);
  for (const placement of placementData.placements) forEachFootprintCell(geometry, placement, index => { footprintCells[index] = 1; walkable[index] = 0; });
  const { component, mainComponent } = labelComponents(walkable, geometry.columns, geometry.rows);
  const layer = { key, walkable, footprintCells, component, mainComponent, placements: placementData.placements };
  keepRecentLayer(walkabilityLayers, layer);
  return layer;
}
function gridFor(map: MapDefinition, placementData: PlacementData, geometryKey = mapGeometryKey(map)): NavGrid {
  const cached = grids.get(map);
  if (cached?.geometryKey === geometryKey && cached.placementKey === placementData.key) return cached.grid;

  const geometry = geometryLayerFor(map, geometryKey);
  const layer = walkabilityLayerFor(geometryKey, geometry, placementData);
  const grid: NavGrid = {
    key: nextGridKey++, signature: stableSignature(`${geometryKey}|${placementData.signature}`), min: geometry.min, columns: geometry.columns, rows: geometry.rows,
    walkable: layer.walkable, geometryEdge: geometry.geometryEdge, hazard: geometry.hazard, ground: geometry.walkable, footprintCells: layer.footprintCells,
    component: layer.component, mainComponent: layer.mainComponent, placements: layer.placements,
    turned: layer.placements.some(placement => !!placement.turn),
    cellPaths: new Map<number, number[]>(),
  };
  grids.set(map, { geometryKey, placementKey: placementData.key, grid });
  gridBuildCounts.set(map, (gridBuildCounts.get(map) ?? 0) + 1);
  return grid;
}
function runtimeGridUnprepared(map: MapDefinition, structures: readonly Structure[], units: readonly Unit[]) {
  return gridFor(map, livePlacementData(structures, units));
}
export function beginNavigationTick(map: MapDefinition, structures: readonly Structure[], units: readonly Unit[]) {
  const geometryKey = mapGeometryKey(map);
  activeNavigation.set(structures, { map, units, geometryKey, grid: gridFor(map, livePlacementData(structures, units), geometryKey) });
}
/**
 * Takes the tick's grid again after something may have moved a footprint (a Structure built, a Keep fallen) without the Map's
 * ground changing: only the placements are checked again, not the Map geometry (the costly part with a level's obstacles).
 */
export function refreshNavigationTick(map: MapDefinition, structures: readonly Structure[], units: readonly Unit[]) {
  const active = activeNavigation.get(structures);
  if (!active || active.map !== map) { beginNavigationTick(map, structures, units); return; }
  active.units = units;
  active.base = undefined;
  active.grid = gridFor(map, livePlacementData(structures, units), active.geometryKey);
}
/** The walk grid as a rule may read it (kingdom/side-ground.ts). */
export type WalkGrid = Readonly<Pick<NavGrid, 'key' | 'signature' | 'min' | 'columns' | 'rows' | 'walkable' | 'ground' | 'component' | 'mainComponent'>>;
/** The walk grid as it stands, for everybody: no Gate opening is shut in it. */
export function walkGrid(map: MapDefinition, structures: readonly Structure[], units: readonly Unit[]): WalkGrid {
  const active = activeNavigation.get(structures);
  return active?.map === map && active.units === units ? active.base ?? active.grid : runtimeGridUnprepared(map, structures, units);
}
/** A copy of the grid for one side, with the openings `shut` closed to its routes; `walkable` and `component` say so for the cells. */
export function gridShutting(grid: WalkGrid, shut: readonly GroundBox[], walkable: Uint8Array, component: Int32Array, signature: string): WalkGrid {
  const whole = grid as NavGrid;
  const side: NavGrid = { ...whole, key: nextGridKey++, signature, walkable, component, cellPaths: new Map(), routePlacements: [...whole.placements, ...shut.map(box => makePlacement('shut', box.x, box.z, box))] };
  return side;
}
/** Until the next call (or the end of the tick) every ground query of the tick is answered from `grid`; with none, from everybody's grid again. */
export function walkOn(structures: readonly Structure[], grid?: WalkGrid) {
  const active = activeNavigation.get(structures);
  if (!active || !grid && !active.base) return;
  active.base ??= active.grid;
  active.grid = grid as NavGrid | undefined ?? active.base;
}
/** Every cell a box shuts, as a footprint does. */
export const boxCells = (grid: WalkGrid, box: GroundBox, visit: (index: number) => void) => forEachFootprintCell(grid, makePlacement('box', box.x, box.z, box), visit);
/** The open cell nearest p, of one component if given. */
export const openCellNear = (grid: WalkGrid, p: Point, component?: number) => nearestWalkableCell(p, grid as NavGrid, component);
export function endNavigationTick(structures: readonly Structure[]) { activeNavigation.delete(structures); }
function runtimeGrid(map: MapDefinition, structures: readonly Structure[], units: readonly Unit[]) {
  const active = activeNavigation.get(structures);
  return active?.map === map && active.units === units ? active.grid : runtimeGridUnprepared(map, structures, units);
}
export function navigationGridBuildCountForTests(map: MapDefinition) { return gridBuildCounts.get(map) ?? 0; }
function staticGrid(map: MapDefinition) { return gridFor(map, staticPlacementData(map)); }
function cellIndexAt(grid: NavGrid, p: Point) {
  const x = clamp(Math.floor((p.x - grid.min) / CELL_SIZE), 0, grid.columns - 1);
  const z = clamp(Math.floor((p.z - grid.min) / CELL_SIZE), 0, grid.rows - 1);
  return z * grid.columns + x;
}
function cellAt(grid: NavGrid, p: Point) {
  const x = clamp(Math.floor((p.x - grid.min) / CELL_SIZE), 0, grid.columns - 1);
  const z = clamp(Math.floor((p.z - grid.min) / CELL_SIZE), 0, grid.rows - 1);
  return { x, z, index: z * grid.columns + x };
}
function cellPoint(grid: NavGrid, index: number): Point {
  const x = index % grid.columns, z = Math.floor(index / grid.columns);
  return { x: grid.min + (x + 0.5) * CELL_SIZE, z: grid.min + (z + 0.5) * CELL_SIZE };
}
function walkableOnGrid(p: Point, map: MapDefinition, grid: NavGrid) {
  const index = cellIndexAt(grid, p);
  if (grid.walkable[index]) return !grid.geometryEdge[index] || walkableGeometry(p, map);
  if (!walkableGeometry(p, map)) return false;
  return !grid.footprintCells[index] || !occupies(p, grid.placements);
}
/** The search before #220b, kept as the reference: every ring scanned the whole square and skipped the inside. */
function nearestWalkableCellReference(p: Point, grid: NavGrid, component?: number): number {
  const origin = cellAt(grid, p);
  let best = -1, bestDistance = Infinity;
  const maxRadius = Math.max(grid.columns, grid.rows);
  for (let radius = 0; radius < maxRadius; radius++) {
    const left = Math.max(0, origin.x - radius), right = Math.min(grid.columns - 1, origin.x + radius);
    const top = Math.max(0, origin.z - radius), bottom = Math.min(grid.rows - 1, origin.z + radius);
    for (let z = top; z <= bottom; z++) for (let x = left; x <= right; x++) {
      if (radius && Math.abs(x - origin.x) !== radius && Math.abs(z - origin.z) !== radius) continue;
      const index = z * grid.columns + x;
      if (!grid.walkable[index] || component !== undefined && grid.component[index] !== component) continue;
      const point = cellPoint(grid, index), dx = point.x - p.x, dz = point.z - p.z, squared = dx * dx + dz * dz;
      if (squared < bestDistance || squared === bestDistance && index < best) { best = index; bestDistance = squared; }
    }
    if (best >= 0) {
      const nextDistance = Math.max(0, radius + 0.5) * CELL_SIZE;
      if (nextDistance * nextDistance > bestDistance) return best;
    }
    if (left === 0 && right === grid.columns - 1 && top === 0 && bottom === grid.rows - 1) break;
  }
  return best >= 0 ? best : cellAt(grid, { x: 0, z: 0 }).index;
}
function nearestWalkableCell(p: Point, grid: NavGrid, component?: number): number {
  if (projectionMode === 'fast') return nearestWalkableCellFast(p, grid, component);
  const reference = nearestWalkableCellReference(p, grid, component);
  if (projectionMode === 'both') { const fast = nearestWalkableCellFast(p, grid, component); if (fast !== reference) throw new Error(`nearest walkable cell differs at ${p.x},${p.z}: ${fast} against ${reference}`); }
  return reference;
}
/**
 * The same cell as the reference, visiting only the cells on each ring (#220b): a point far from open ground (a soldier's spot deep in rock, or off the Map) used to scan the whole
 * square of every ring, a cost that grew with the cube of the distance. The best cell is the smallest squared distance, then the smallest index, whatever order the ring is walked in.
 */
function nearestWalkableCellFast(p: Point, grid: NavGrid, component?: number): number {
  const origin = cellAt(grid, p), { columns, rows, walkable, component: components } = grid;
  let best = -1, bestDistance = Infinity;
  const maxRadius = Math.max(columns, rows), min = grid.min, ox = origin.x, oz = origin.z;
  for (let radius = 0; radius < maxRadius; radius++) {
    const left = Math.max(0, ox - radius), right = Math.min(columns - 1, ox + radius);
    const top = Math.max(0, oz - radius), bottom = Math.min(rows - 1, oz + radius);
    // The ring as up to four runs of cells: its top and bottom rows, then its left and right columns without their corners.
    for (let run = radius === 0 ? 3 : 0; run < 4; run++) {
      let x0: number, x1: number, z0: number, z1: number;
      if (radius === 0) { x0 = x1 = ox; z0 = z1 = oz; }
      else if (run === 0) { if (oz - radius < 0) continue; x0 = left; x1 = right; z0 = z1 = oz - radius; }
      else if (run === 1) { if (oz + radius > rows - 1) continue; x0 = left; x1 = right; z0 = z1 = oz + radius; }
      else if (run === 2) { if (ox - radius < 0) continue; x0 = x1 = ox - radius; z0 = Math.max(top, oz - radius + 1); z1 = Math.min(bottom, oz + radius - 1); }
      else { if (ox + radius > columns - 1) continue; x0 = x1 = ox + radius; z0 = Math.max(top, oz - radius + 1); z1 = Math.min(bottom, oz + radius - 1); }
      for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
        const index = z * columns + x;
        if (!walkable[index] || component !== undefined && components[index] !== component) continue;
        const dx = min + (x + 0.5) * CELL_SIZE - p.x, dz = min + (z + 0.5) * CELL_SIZE - p.z, squared = dx * dx + dz * dz;
        if (squared < bestDistance || squared === bestDistance && index < best) { best = index; bestDistance = squared; }
      }
    }
    if (best >= 0) {
      const nextDistance = Math.max(0, radius + 0.5) * CELL_SIZE;
      if (nextDistance * nextDistance > bestDistance) return best;
    }
    if (left === 0 && right === columns - 1 && top === 0 && bottom === rows - 1) break;
  }
  return best >= 0 ? best : cellAt(grid, { x: 0, z: 0 }).index;
}
function componentAt(p: Point, grid: NavGrid) {
  const index = cellIndexAt(grid, p);
  // A cell can be conservatively blocked because its square touches a
  // footprint even when the unit centre is still on walkable ground. Resolve
  // that boundary position to its nearest open cell instead of treating it
  // as a componentless mover and repeatedly projecting it from scratch.
  return grid.component[index] >= 0 ? grid.component[index] : grid.component[nearestWalkableCell(p, grid)];
}
// With thousands of blockers only those within this reach of p are asked for projection points (the nearest edge is
// near p); a search that finds nothing there falls back to every blocker.
const BLOCKER_PROJECTION_REACH = 24, BLOCKER_PROJECTION_ALL = 64;
function nearestGeometryPoint(p: Point, map: MapDefinition, grid: NavGrid, component?: number): Point | undefined {
  const blockers = mapBlockers(map);
  if (blockers.length <= BLOCKER_PROJECTION_ALL) return nearestGeometryPointAmong(p, map, grid, component, blockers);
  const near: Point[][] = [];
  someBlockerInBox(map, p.x - BLOCKER_PROJECTION_REACH, p.x + BLOCKER_PROJECTION_REACH, p.z - BLOCKER_PROJECTION_REACH, p.z + BLOCKER_PROJECTION_REACH, polygon => { near.push(polygon); return false; });
  return nearestGeometryPointAmong(p, map, grid, component, near) ?? nearestGeometryPointAmong(p, map, grid, component, blockers);
}
/** The projection before #220, kept as the reference the fast one is tested against (and compared with over whole matches). */
function nearestGeometryPointAmongReference(p: Point, map: MapDefinition, grid: NavGrid, component: number | undefined, blockers: readonly Point[][]): Point | undefined {
  const candidates: Point[] = [];
  const consider = (candidate: Point) => {
    if (!walkableWithPlacements(candidate, map, grid.placements)) return;
    candidates.push(candidate);
  };
  const clampRect = (left: number, right: number, top: number, bottom: number) => {
    const x = clamp(p.x, left + PROJECTION_CLEARANCE, right - PROJECTION_CLEARANCE);
    const z = clamp(p.z, top + PROJECTION_CLEARANCE, bottom - PROJECTION_CLEARANCE);
    consider({ x, z });
  };
  if (authoredMap(map)) clampRect(-map.size.half, map.size.half, -map.size.half, map.size.half);
  clampRect(map.arena.x - map.arena.half, map.arena.x + map.arena.half, map.arena.z - map.arena.half, map.arena.z + map.arena.half);
  for (const { base } of map.territories) clampRect(base.x - base.half, base.x + base.half, base.z - base.half, base.z + base.half);
  for (const lane of map.lanes) {
    const q = projectSegment(p, lane.from, lane.to), dx = p.x - q.x, dz = p.z - q.z, d = Math.hypot(dx, dz);
    const radius = Math.max(0, lane.width / 2 - PROJECTION_CLEARANCE);
    if (d > 1e-6) consider({ x: q.x + dx / d * radius, z: q.z + dz / d * radius });
    else {
      const length = Math.hypot(lane.to.x - lane.from.x, lane.to.z - lane.from.z) || 1;
      const nx = -(lane.to.z - lane.from.z) / length, nz = (lane.to.x - lane.from.x) / length;
      consider({ x: q.x + nx * radius, z: q.z + nz * radius });
      consider({ x: q.x - nx * radius, z: q.z - nz * radius });
    }
  }
  for (const polygon of [...map.ravines, ...blockers]) for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length], q = projectSegment(p, a, b);
    const dx = p.x - q.x, dz = p.z - q.z, d = Math.hypot(dx, dz);
    if (d > 1e-6) {
      consider({ x: q.x + dx / d * PROJECTION_CLEARANCE, z: q.z + dz / d * PROJECTION_CLEARANCE });
      consider({ x: q.x - dx / d * PROJECTION_CLEARANCE, z: q.z - dz / d * PROJECTION_CLEARANCE });
    } else {
      const length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const nx = -(b.z - a.z) / length, nz = (b.x - a.x) / length;
      consider({ x: q.x + nx * PROJECTION_CLEARANCE, z: q.z + nz * PROJECTION_CLEARANCE });
      consider({ x: q.x - nx * PROJECTION_CLEARANCE, z: q.z - nz * PROJECTION_CLEARANCE });
    }
  }
  for (const placement of grid.placements) {
    const { x, z, halfWidth, halfDepth, turn } = placement;
    if (turn) { turnedProjectionPoints(p, placement, turn, (cx, cz) => consider({ x: cx, z: cz })); continue; }
    const left = x - halfWidth, right = x + halfWidth, top = z - halfDepth, bottom = z + halfDepth;
    consider({ x: left - PROJECTION_CLEARANCE, z: clamp(p.z, top, bottom) });
    consider({ x: right + PROJECTION_CLEARANCE, z: clamp(p.z, top, bottom) });
    consider({ x: clamp(p.x, left, right), z: top - PROJECTION_CLEARANCE });
    consider({ x: clamp(p.x, left, right), z: bottom + PROJECTION_CLEARANCE });
  }
  candidates.sort((a, b) => distance(a, p) - distance(b, p) || a.x - b.x || a.z - b.z);
  for (const candidate of candidates) {
    const nearbyCell = nearestWalkableCell(candidate, grid, component), cell = cellPoint(grid, nearbyCell);
    if (component !== undefined && grid.component[nearbyCell] !== component) continue;
    if (distance(candidate, cell) <= CELL_SIZE * 1.5 && geometrySegmentWalkable(candidate, cell, map, grid.placements)) return candidate;
  }
  return undefined;
}
// Which projection runs: the fast one, the reference, or both with a throw on any difference (tests and a debug comparison over whole matches).
let projectionMode: 'fast' | 'reference' | 'both' = 'fast';
export function setProjectionModeForTests(mode: 'fast' | 'reference' | 'both') { projectionMode = mode; }
function nearestGeometryPointAmong(p: Point, map: MapDefinition, grid: NavGrid, component: number | undefined, blockers: readonly Point[][]): Point | undefined {
  if (projectionMode === 'fast') return nearestGeometryPointAmongFast(p, map, grid, component, blockers);
  const reference = nearestGeometryPointAmongReference(p, map, grid, component, blockers);
  if (projectionMode === 'both') {
    const fast = nearestGeometryPointAmongFast(p, map, grid, component, blockers);
    if (!(reference === undefined ? fast === undefined : fast !== undefined && Object.is(fast.x, reference.x) && Object.is(fast.z, reference.z))) throw new Error(`projection differs at ${p.x},${p.z}: ${JSON.stringify(fast)} against ${JSON.stringify(reference)}`);
  }
  return reference;
}
// Candidate points of one projection, in scratch arrays reused between calls (a projection runs for every blocked spot of a burst).
let candX = new Float64Array(256), candZ = new Float64Array(256), candD = new Float64Array(256), candOrder = new Int32Array(256), candCount = 0;
function addCandidate(x: number, z: number, px: number, pz: number) {
  if (candCount === candX.length) {
    const size = candCount * 2, nx = new Float64Array(size), nz = new Float64Array(size), nd = new Float64Array(size), no = new Int32Array(size);
    nx.set(candX); nz.set(candZ); nd.set(candD); no.set(candOrder); candX = nx; candZ = nz; candD = nd; candOrder = no;
  }
  candX[candCount] = x; candZ[candCount] = z; candD[candCount] = Math.hypot(x - px, z - pz); candOrder[candCount] = candCount; candCount++;
}
/** The reference's order: nearer first, then smaller x, then smaller z (equal points are the same point, so their order cannot show). */
function candidateBefore(i: number, j: number) {
  return (candD[i] - candD[j] || candX[i] - candX[j] || candZ[i] - candZ[j]) < 0;
}
/**
 * The same answer as the reference, found without testing every candidate (#220). The reference keeps the candidates that stand on walkable ground
 * (the dear test: it asks every footprint), sorts them and returns the first whose nearest open cell is close and in line of sight. The test of one
 * candidate does not depend on the others, so the candidates are put in the same order first and tested only as far as the first that passes.
 */
let segX = 0, segZ = 0;
/** `projectSegment` without the result object: the nearest point of the segment a-b to (px, pz), left in segX, segZ (same arithmetic). */
function projectSegmentInto(px: number, pz: number, a: Point, b: Point) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const t = clamp(((px - a.x) * dx + (pz - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
  segX = a.x + dx * t; segZ = a.z + dz * t;
}
function addRect(left: number, right: number, top: number, bottom: number, px: number, pz: number) {
  addCandidate(clamp(px, left + PROJECTION_CLEARANCE, right - PROJECTION_CLEARANCE), clamp(pz, top + PROJECTION_CLEARANCE, bottom - PROJECTION_CLEARANCE), px, pz);
}
function nearestGeometryPointAmongFast(p: Point, map: MapDefinition, grid: NavGrid, component: number | undefined, blockers: readonly Point[][]): Point | undefined {
  candCount = 0;
  const px = p.x, pz = p.z;
  if (authoredMap(map)) addRect(-map.size.half, map.size.half, -map.size.half, map.size.half, px, pz);
  addRect(map.arena.x - map.arena.half, map.arena.x + map.arena.half, map.arena.z - map.arena.half, map.arena.z + map.arena.half, px, pz);
  for (const { base } of map.territories) addRect(base.x - base.half, base.x + base.half, base.z - base.half, base.z + base.half, px, pz);
  for (const lane of map.lanes) {
    const q = projectSegment(p, lane.from, lane.to), dx = px - q.x, dz = pz - q.z, d = Math.hypot(dx, dz);
    const radius = Math.max(0, lane.width / 2 - PROJECTION_CLEARANCE);
    if (d > 1e-6) addCandidate(q.x + dx / d * radius, q.z + dz / d * radius, px, pz);
    else {
      const length = Math.hypot(lane.to.x - lane.from.x, lane.to.z - lane.from.z) || 1;
      const nx = -(lane.to.z - lane.from.z) / length, nz = (lane.to.x - lane.from.x) / length;
      addCandidate(q.x + nx * radius, q.z + nz * radius, px, pz);
      addCandidate(q.x - nx * radius, q.z - nz * radius, px, pz);
    }
  }
  for (let set = 0; set < 2; set++) {
    const polygons = set === 0 ? map.ravines : blockers;
    for (let k = 0; k < polygons.length; k++) {
      const polygon = polygons[k];
      for (let i = 0; i < polygon.length; i++) {
        const a = polygon[i], b = polygon[(i + 1) % polygon.length];
        projectSegmentInto(px, pz, a, b);
        const qx = segX, qz = segZ, dx = px - qx, dz = pz - qz, d = Math.hypot(dx, dz);
        if (d > 1e-6) {
          addCandidate(qx + dx / d * PROJECTION_CLEARANCE, qz + dz / d * PROJECTION_CLEARANCE, px, pz);
          addCandidate(qx - dx / d * PROJECTION_CLEARANCE, qz - dz / d * PROJECTION_CLEARANCE, px, pz);
        } else {
          const length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
          const nx = -(b.z - a.z) / length, nz = (b.x - a.x) / length;
          addCandidate(qx + nx * PROJECTION_CLEARANCE, qz + nz * PROJECTION_CLEARANCE, px, pz);
          addCandidate(qx - nx * PROJECTION_CLEARANCE, qz - nz * PROJECTION_CLEARANCE, px, pz);
        }
      }
    }
  }
  const placements = grid.placements;
  // The shapes other than Structure footprints first: if one of them is a valid answer at distance d, a footprint whose every candidate is farther than d cannot come before it.
  const first = firstValidCandidate(p, map, grid, component, placements);
  if (placements.length === 0) return first?.point;
  const bound = first ? first.distance * (1 + 1e-9) + 1e-9 : Infinity, before = candCount;
  for (let k = 0; k < placements.length; k++) {
    const placement = placements[k], { x, z, halfWidth, halfDepth, turn } = placement;
    if (bound !== Infinity) {
      // Every candidate of this footprint lies in the box round it grown by the clearance, so none is nearer than that box.
      const gx = Math.max(0, Math.abs(px - x) - (turn ? turn.reachX : halfWidth) - PROJECTION_CLEARANCE), gz = Math.max(0, Math.abs(pz - z) - (turn ? turn.reachZ : halfDepth) - PROJECTION_CLEARANCE);
      if (Math.hypot(gx, gz) * (1 - 1e-9) - 1e-9 > bound) continue;
    }
    if (turn) { turnedProjectionPoints(p, placement, turn, (cx, cz) => addCandidate(cx, cz, px, pz)); continue; }
    const left = x - halfWidth, right = x + halfWidth, top = z - halfDepth, bottom = z + halfDepth;
    addCandidate(left - PROJECTION_CLEARANCE, clamp(pz, top, bottom), px, pz);
    addCandidate(right + PROJECTION_CLEARANCE, clamp(pz, top, bottom), px, pz);
    addCandidate(clamp(px, left, right), top - PROJECTION_CLEARANCE, px, pz);
    addCandidate(clamp(px, left, right), bottom + PROJECTION_CLEARANCE, px, pz);
  }
  if (candCount === before) return first?.point;
  return firstValidCandidate(p, map, grid, component, placements)?.point;
}
const testPoint: Point = { x: 0, z: 0 };
/** The first candidate, in the reference's order, that stands on walkable ground with an open cell close by and in line of sight; tested one at a time, only as far as the first that passes. */
function firstValidCandidate(p: Point, map: MapDefinition, grid: NavGrid, component: number | undefined, placements: readonly Placement[]): { point: Point; distance: number } | undefined {
  const count = candCount;
  for (let i = 0; i < count; i++) candOrder[i] = i;
  // The first few in order by selection; the rest, if a search goes that far, by sorting what is left.
  const SELECTED = 8;
  let sorted = false, remaining: number[] | undefined;
  for (let rank = 0; rank < count; rank++) {
    let at: number;
    if (rank < SELECTED) {
      let best = rank;
      for (let i = rank + 1; i < count; i++) if (candidateBefore(candOrder[i], candOrder[best])) best = i;
      const swap = candOrder[rank]; candOrder[rank] = candOrder[best]; candOrder[best] = swap;
      at = candOrder[rank];
    } else {
      if (!sorted) {
        remaining = Array.from(candOrder.subarray(rank, count)).sort((a, b) => candD[a] - candD[b] || candX[a] - candX[b] || candZ[a] - candZ[b]);
        sorted = true;
      }
      at = remaining![rank - SELECTED];
    }
    const candidate = testPoint; candidate.x = candX[at]; candidate.z = candZ[at];
    if (!walkableWithPlacements(candidate, map, placements)) continue;
    const nearbyCell = nearestWalkableCell(candidate, grid, component), cell = cellPoint(grid, nearbyCell);
    if (component !== undefined && grid.component[nearbyCell] !== component) continue;
    if (distance(candidate, cell) <= CELL_SIZE * 1.5 && geometrySegmentWalkable(candidate, cell, map, placements)) return { point: { x: candidate.x, z: candidate.z }, distance: candD[at] };
  }
  return undefined;
}
/**
 * The nearest walkable point to p: the exact geometry projection (a hair inside an edge) or the centre of the nearest
 * walkable cell. The geometry one wins unless it is more than PROJECTION_SLACK farther. Its candidates only know the arena, bases, lanes, ravines, blockers and
 * placements, not Terrain or gate walls, so on its own it can name a point on the far side of a cliff, river or wall
 * (#117: a unit pushed onto a cliff edge was moved 67 m across the lane).
 */
function nearestProjection(p: Point, map: MapDefinition, grid: NavGrid, component?: number): Point {
  const cell = cellPoint(grid, nearestWalkableCell(p, grid, component)), projected = nearestGeometryPoint(p, map, grid, component);
  return projected && distance(projected, p) <= distance(cell, p) + PROJECTION_SLACK ? projected : cell;
}
function projectOnComponent(p: Point, map: MapDefinition, grid: NavGrid, component: number): Point {
  if (walkableOnGrid(p, map, grid) && componentAt(p, grid) === component) return { x: p.x, z: p.z };
  return nearestProjection(p, map, grid, component);
}
function projectStartingPoint(p: Point, map: MapDefinition, grid: NavGrid): Point {
  if (walkableOnGrid(p, map, grid) && componentAt(p, grid) >= 0) return { x: p.x, z: p.z };
  return nearestProjection(p, map, grid);
}
export function walkableOnMap(p: Point, map: MapDefinition) {
  return walkableOnGrid(p, map, staticGrid(map));
}
/**
 * `walkable` with no footprints, or with `startingStructures` `walkableOnMap`, for many points of a Map that does not change meanwhile: the
 * grid is taken once. Taking it for each point compares every blocking shape of the Map again (#215).
 */
export function walkTest(map: MapDefinition, startingStructures: boolean): (p: Point) => boolean {
  const grid = startingStructures ? staticGrid(map) : runtimeGridUnprepared(map, [], []);
  return p => walkableOnGrid(p, map, grid);
}
export function projectWalkableOnMap(p: Point, map: MapDefinition): Point {
  const grid = staticGrid(map);
  return projectOnComponent(p, map, grid, grid.mainComponent);
}
/** True when both points lie in the same connected walkable region of the Map with its starting Structures in place. */
export function connectedOnMap(a: Point, b: Point, map: MapDefinition) {
  const grid = staticGrid(map);
  const left = componentAt(a, grid);
  return left >= 0 && left === componentAt(b, grid);
}
export function routeOnMap(a: Point, destination: Point, map: MapDefinition): Point[] {
  return routeOnGrid(a, destination, map, staticGrid(map));
}
/** A box on the ground that may be turned: `yaw` as `Unit.footprint` has it. */
export interface GroundBox extends Point { halfWidth: number; halfDepth: number; yaw: number }
/** The point `across` along the box's width and `along` its depth from its centre. */
function boxPoint(box: GroundBox, across: number, along: number): Point {
  const sin = Math.sin(box.yaw), cos = Math.cos(box.yaw);
  return { x: box.x + across * cos + along * sin, z: box.z - across * sin + along * cos };
}
export const boxCorners = (box: GroundBox): Point[] => ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([a, b]) => boxPoint(box, a * box.halfWidth, b * box.halfDepth));
/** How far p is from the box; 0 inside it. */
export function boxDistance(p: Point, box: GroundBox): number {
  const dx = p.x - box.x, dz = p.z - box.z, sin = Math.sin(box.yaw), cos = Math.cos(box.yaw);
  return Math.hypot(Math.max(0, Math.abs(dx * cos - dz * sin) - box.halfWidth), Math.max(0, Math.abs(dx * sin + dz * cos) - box.halfDepth));
}
/** The point of the box's edge nearest p (p's own nearest edge when p is inside it). */
export function nearestOnBox(p: Point, box: GroundBox): Point {
  const dx = p.x - box.x, dz = p.z - box.z, sin = Math.sin(box.yaw), cos = Math.cos(box.yaw);
  let across = clamp(dx * cos - dz * sin, -box.halfWidth, box.halfWidth), along = clamp(dx * sin + dz * cos, -box.halfDepth, box.halfDepth);
  if (boxDistance(p, box) === 0) {
    if (box.halfWidth - Math.abs(across) < box.halfDepth - Math.abs(along)) across = across < 0 ? -box.halfWidth : box.halfWidth;
    else along = along < 0 ? -box.halfDepth : box.halfDepth;
  }
  return boxPoint(box, across, along);
}
/**
 * The way round a box, `offset` metres out from it: straight along its sides and on a quarter circle round each corner. `at(s)` is the
 * point `s` metres along it (wrapping), `nearest(p)` the metres at which it comes closest to p.
 */
export function roundBox(box: GroundBox, offset: number) {
  const w = box.halfWidth, d = box.halfDepth, quarter = Math.PI / 2 * offset;
  // Each side, followed by the quarter circle round its far corner, clockwise in (across, along) from the left end of the +along side; `out` is the way the side faces.
  const sides = [
    { from: [-w, d], step: [1, 0], out: 0, length: 2 * w }, { from: [w, d], step: [0, -1], out: Math.PI / 2, length: 2 * d },
    { from: [w, -d], step: [-1, 0], out: Math.PI, length: 2 * w }, { from: [-w, -d], step: [0, 1], out: -Math.PI / 2, length: 2 * d },
  ];
  const length = 4 * (w + d + quarter);
  const at = (s: number): Point => {
    let left = ((s % length) + length) % length;
    for (const side of sides) {
      const x = side.from[0], z = side.from[1];
      if (left <= side.length) return boxPoint(box, x + side.step[0] * left + Math.sin(side.out) * offset, z + side.step[1] * left + Math.cos(side.out) * offset);
      left -= side.length;
      if (left <= quarter) {
        const angle = side.out + (offset > 0 ? left / offset : 0);
        return boxPoint(box, x + side.step[0] * side.length + Math.sin(angle) * offset, z + side.step[1] * side.length + Math.cos(angle) * offset);
      }
      left -= quarter;
    }
    return boxPoint(box, -w, d + offset);
  };
  const nearest = (p: Point): number => {
    const dx = p.x - box.x, dz = p.z - box.z, sin = Math.sin(box.yaw), cos = Math.cos(box.yaw);
    const u = dx * cos - dz * sin, v = dx * sin + dz * cos;
    let best = 0, bestGap = Infinity, before = 0;
    for (const side of sides) {
      const [x, z] = side.from, [sx, sz] = side.step, ox = Math.sin(side.out), oz = Math.cos(side.out);
      const on = clamp((u - x) * sx + (v - z) * sz, 0, side.length);
      let gap = Math.hypot(u - (x + sx * on + ox * offset), v - (z + sz * on + oz * offset));
      if (gap < bestGap) { bestGap = gap; best = before + on; }
      before += side.length;
      const cx = x + sx * side.length, cz = z + sz * side.length;
      const turn = clamp(Math.atan2(Math.sin(Math.atan2(u - cx, v - cz) - side.out), Math.cos(Math.atan2(u - cx, v - cz) - side.out)), 0, Math.PI / 2);
      gap = Math.hypot(u - (cx + Math.sin(side.out + turn) * offset), v - (cz + Math.cos(side.out + turn) * offset));
      if (gap < bestGap) { bestGap = gap; best = before + turn * offset; }
      before += quarter;
    }
    return best;
  };
  return { length, at, nearest };
}
/** True when the box and the polygon share any ground. */
export function boxOverlapsPolygon(box: GroundBox, polygon: readonly Point[]): boolean {
  const corners = boxCorners(box);
  return polygon.some(p => boxDistance(p, box) === 0) || corners.some(p => insidePolygon(p, polygon)) ||
    corners.some((a, i) => segmentHitsPolygon(a, corners[(i + 1) % 4], polygon));
}
/** Points over the whole box, edges included, no more than `spacing` apart. */
export function boxSamples(box: GroundBox, spacing: number): Point[] {
  const across = Math.ceil(box.halfWidth * 2 / spacing), along = Math.ceil(box.halfDepth * 2 / spacing), out: Point[] = [];
  for (let i = 0; i <= across; i++) for (let j = 0; j <= along; j++) out.push(boxPoint(box, box.halfWidth * (2 * i / across - 1), box.halfDepth * (2 * j / along - 1)));
  return out;
}
/** True when any of the box is on blocked Map ground: a blocking shape, ravine, cliff, deep water or ground outside what is played on. Footprints are not counted. */
export function boxOnBlockedGround(box: GroundBox, map: MapDefinition): boolean {
  const reach = Math.hypot(box.halfWidth, box.halfDepth);
  if (map.ravines.some(area => boxOverlapsPolygon(box, area))) return true;
  if (someBlockerInBox(map, box.x - reach, box.x + reach, box.z - reach, box.z + reach, area => boxOverlapsPolygon(box, area))) return true;
  return boxSamples(box, CELL_SIZE / 2).some(p => !walkableGeometry(p, map));
}
/** How far round a new footprint the walk grid is searched for another way before the whole grid is. */
const DETOUR_REACH = 12;
/** Open cells that are shut off and no more than this many are a pocket, not ground that is lost to anybody. */
const POCKET = 600;
/** So far the ways round a footprint are followed before the whole grid is asked instead. */
const SEARCH = 30000;
/**
 * Would a new footprint cut any of `targets` off from the Map's main ground? Targets inside a footprint are not asked about.
 * Nothing can be cut off if the open cells round the new footprint that could reach each other still can, close by; only when
 * they cannot is the whole walk grid labelled again.
 */
export function footprintCutsOff(box: GroundBox, targets: readonly Point[], map: MapDefinition, structures: readonly Structure[], units: readonly Unit[], taken?: WalkGrid): boolean {
  // `taken`: the grid of just these, from `walkGrid`, for one who asks about many footprints: getting it is not free.
  const grid = taken as NavGrid | undefined ?? runtimeGrid(map, structures, units), { columns, rows } = grid;
  const placement = makePlacement('candidate', box.x, box.z, box), lost = new Set<number>();
  forEachFootprintCell(grid, placement, index => { if (grid.walkable[index]) lost.add(index); });
  if (!lost.size) return false;
  let left = columns, right = 0, top = rows, bottom = 0;
  for (const index of lost) { const x = index % columns, z = (index - x) / columns; left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, z); bottom = Math.max(bottom, z); }
  left = Math.max(0, left - DETOUR_REACH); right = Math.min(columns - 1, right + DETOUR_REACH); top = Math.max(0, top - DETOUR_REACH); bottom = Math.min(rows - 1, bottom + DETOUR_REACH);
  const beside = (index: number) => {
    const x = index % columns, z = (index - x) / columns, out: number[] = [];
    if (x > left) out.push(index - 1);
    if (x < right) out.push(index + 1);
    if (z > top) out.push(index - columns);
    if (z < bottom) out.push(index + columns);
    return out;
  };
  // The open cells round the footprint, by the ground they were on. A diagonal step needs both cells beside it, so four neighbours give the same regions.
  const rings = new Map<number, Set<number>>();
  for (const index of lost) for (const next of beside(index)) if (grid.walkable[next] && !lost.has(next)) {
    const component = grid.component[next], ring = rings.get(component);
    if (ring) ring.add(next); else rings.set(component, new Set([next]));
  }
  const stillJoined = (ring: Set<number>) => {
    const first: number = ring.values().next().value!, seen = new Set([first]), queue = [first];
    let found = 1;
    for (let head = 0; head < queue.length && found < ring.size; head++) for (const next of beside(queue[head])) {
      if (seen.has(next) || !grid.walkable[next] || lost.has(next)) continue;
      seen.add(next); queue.push(next);
      if (ring.has(next)) found++;
    }
    return found === ring.size;
  };
  // A pocket too small to matter (between a footprint and trees) with no target in it cuts nothing off: only where two or more
  // larger stretches of the ring can no longer reach each other close by is the whole grid asked.
  const held = new Set(targets.map(target => nearestWalkableCell(target, grid)));
  // Searches from every cell of the ring at once, joining those that meet, until only one is still going.
  const oneWayOn = (ring: Set<number>) => {
    const queue = [...ring], group = new Map(queue.map((index, i) => [index, i]));
    const up = queue.map((_, i) => i), open = queue.map(() => 1), cells = queue.map(() => 1), target = queue.map(index => held.has(index));
    const rootOf = (i: number) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
    let going = queue.length;
    for (let head = 0; head < queue.length && queue.length <= SEARCH; head++) {
      if (going <= 1) return true;
      const index = queue[head], x = index % columns, z = (index - x) / columns;
      let mine = rootOf(group.get(index)!);
      for (const next of [x > 0 ? index - 1 : index, x < columns - 1 ? index + 1 : index, z > 0 ? index - columns : index, z < rows - 1 ? index + columns : index]) {
        if (!grid.walkable[next] || lost.has(next)) continue;
        const known = group.get(next);
        if (known === undefined) {
          group.set(next, mine); queue.push(next); open[mine]++; cells[mine]++;
          if (held.has(next)) target[mine] = true;
          continue;
        }
        const other = rootOf(known);
        if (other === mine) continue;
        up[other] = mine; open[mine] += open[other]; cells[mine] += cells[other]; target[mine] ||= target[other]; going--;
      }
      mine = rootOf(mine);
      // Searched out: a shut pocket. One too large for that, or with a target in it, is for the whole grid to judge.
      if (!--open[mine]) {
        if (cells[mine] > POCKET || target[mine]) return false;
        going--;
      }
    }
    return going <= 1;
  };
  if ([...rings.values()].every(ring => stillJoined(ring) || oneWayOn(ring))) return false;
  const walkable = grid.walkable.slice();
  for (const index of lost) walkable[index] = 0;
  const after = { ...grid, walkable, ...labelComponents(walkable, columns, rows) };
  const placements = [...grid.placements, placement];
  return targets.some(target => !occupies(target, placements) &&
    grid.component[nearestWalkableCell(target, grid)] === grid.mainComponent && after.component[nearestWalkableCell(target, after)] !== after.mainComponent);
}
/** True when a unit of this radius at `p` would touch a Structure or gate footprint (each box grown by the radius). Terrain is not counted. */
export function touchesFootprint(p: Point, radius: number, map: MapDefinition, structures: readonly Structure[], units: readonly Unit[]) {
  return occupies(p, runtimeGrid(map, structures, units).placements, radius);
}
/**
 * True when a body of `radius` centred on p stands wholly on open ground: clear of every blocking shape, cliff, deep water,
 * the edge of the playable ground and every Structure and Gate footprint (#142). The unit's centre being walkable is not enough.
 */
export function bodyFits(p: Point, radius: number, map: MapDefinition, structures: readonly Structure[], units: readonly Unit[], structureRoom = radius) {
  const grid = runtimeGrid(map, structures, units);
  // The corner of a turned box grown by the radius lies up to √2 radii off along x or z, so the window looks that far.
  const reach = Math.ceil(grid.turned ? radius * Math.SQRT2 : radius), centre = cellAt(grid, p);
  let open = p.x - reach >= grid.min && p.z - reach >= grid.min && p.x + reach <= grid.min + grid.columns && p.z + reach <= grid.min + grid.rows;
  for (let z = Math.max(0, centre.z - reach); open && z <= Math.min(grid.rows - 1, centre.z + reach); z++) for (let x = Math.max(0, centre.x - reach); x <= Math.min(grid.columns - 1, centre.x + reach); x++) {
    const index = z * grid.columns + x;
    if (grid.hazard[index] || grid.footprintCells[index]) { open = false; break; }
  }
  return open || geometryFits(p, map, radius) && !occupies(p, grid.placements, structureRoom);
}
/** True when both points lie in the same connected region of the Map as it stands now (Structures included). */
export function connectedOnGround(a: Point, b: Point, map: MapDefinition, structures: readonly Structure[], units: readonly Unit[]) {
  const grid = runtimeGrid(map, structures, units), left = componentAt(a, grid);
  return left >= 0 && left === componentAt(b, grid);
}
const blockerIds = new WeakMap<object, number>();
let nextBlockerId = 1;
/**
 * What a ground query that starts from `from` depends on besides its own arguments (#220): the grid as it stands (it changes with every Structure, Gate and footprint unit that comes or goes), the blocking
 * shapes of the Map (the projection reads them directly, and they are replaced when an obstacle becomes active) and the component `from` is on (the Map's main ground with no `from`).
 * The same arguments with the same key give the same answer. Undefined when `from` is on no component: its answer then depends on where exactly it stands, so it is not remembered.
 */
export function groundQueryKey(from: Point | undefined, map: MapDefinition, structures: readonly Structure[], units: readonly Unit[]): string | undefined {
  const grid = runtimeGrid(map, structures, units), blockers = mapBlockers(map);
  let id = blockerIds.get(blockers);
  if (id === undefined) blockerIds.set(blockers, id = nextBlockerId++);
  const component = from ? componentAt(from, grid) : grid.mainComponent;
  return component >= 0 ? `${grid.key}.${id}.${blockers.length}.${component}` : undefined;
}
export function projectionModeIsFast() { return projectionMode === 'fast'; }
export function walkable(p: Point, map: MapDefinition, structures: readonly Structure[], units: readonly Unit[]) {
  return walkableOnGrid(p, map, runtimeGrid(map, structures, units));
}
export function projectWalkable(p: Point, map: MapDefinition, structures: readonly Structure[], units: readonly Unit[], from?: Point): Point {
  const grid = runtimeGrid(map, structures, units);
  const component = from ? componentAt(from, grid) : grid.mainComponent;
  if (component >= 0) return projectOnComponent(p, map, grid, component);
  const start = projectStartingPoint(from ?? { x: map.arena.x, z: map.arena.z }, map, grid), startComponent = grid.component[cellAt(grid, start).index];
  return projectOnComponent(p, map, grid, startComponent);
}

/** Every so many samples of a line are looked at first. */
const COARSE = 8;
function segmentWalkable(a: Point, b: Point, map: MapDefinition, grid: NavGrid) {
  if (!walkableOnGrid(a, map, grid) || !walkableOnGrid(b, map, grid)) return false;
  const count = Math.max(1, Math.ceil(distance(a, b) / (CELL_SIZE / 2)));
  const { columns, rows, min, walkable, geometryEdge } = grid, right = columns - 1, bottom = rows - 1, ax = a.x, az = a.z, dx = b.x - ax, dz = b.z - az;
  // A long line that is shut is most often shut by a wide thing, which every few samples find at once: the answer is the same in any order.
  for (let i = COARSE; i < count; i += COARSE) {
    const t = i / count;
    let x = Math.floor((ax + dx * t - min) / CELL_SIZE), z = Math.floor((az + dz * t - min) / CELL_SIZE);
    x = x < 0 ? 0 : x > right ? right : x; z = z < 0 ? 0 : z > bottom ? bottom : z;
    if (!walkable[z * columns + x]) return false;
  }
  let previousX = -1, previousZ = -1;
  for (let i = 0; i <= count; i++) {
    const t = i / count, px = ax + dx * t, pz = az + dz * t;
    let x = Math.floor((px - min) / CELL_SIZE), z = Math.floor((pz - min) / CELL_SIZE);
    x = x < 0 ? 0 : x > right ? right : x; z = z < 0 ? 0 : z > bottom ? bottom : z;
    const index = z * columns + x;
    if (!walkable[index]) return false;
    // A cell whose centre is open can still hold a sliver of Terrain (a narrow gap between a ford and a bridge): take the exact point test there.
    if (geometryEdge[index] && !walkableGeometry({ x: px, z: pz }, map)) return false;
    if (previousX >= 0 && x !== previousX && z !== previousZ &&
      (!walkable[previousZ * columns + x] || !walkable[z * columns + previousX])) return false;
    previousX = x; previousZ = z;
  }
  return true;
}
type ParameterInterval = [number, number];
function clipLinearRange(start: number, velocity: number, min: number, max: number, interval: ParameterInterval) {
  if (Math.abs(velocity) < 1e-12) return start >= min && start <= max;
  const a = (min - start) / velocity, b = (max - start) / velocity;
  interval[0] = Math.max(interval[0], Math.min(a, b));
  interval[1] = Math.min(interval[1], Math.max(a, b));
  return interval[0] <= interval[1];
}
function rectangleInterval(a: Point, b: Point, left: number, right: number, top: number, bottom: number): ParameterInterval | undefined {
  const interval: ParameterInterval = [0, 1];
  return clipLinearRange(a.x, b.x - a.x, left, right, interval) && clipLinearRange(a.z, b.z - a.z, top, bottom, interval) ? interval : undefined;
}
function circleInterval(a: Point, b: Point, center: Point, radius: number): ParameterInterval | undefined {
  const dx = b.x - a.x, dz = b.z - a.z, ox = a.x - center.x, oz = a.z - center.z;
  const quadratic = dx * dx + dz * dz;
  if (quadratic < 1e-12) return ox * ox + oz * oz <= radius * radius ? [0, 1] : undefined;
  const linear = 2 * (ox * dx + oz * dz), constant = ox * ox + oz * oz - radius * radius;
  const discriminant = linear * linear - 4 * quadratic * constant;
  if (discriminant < 0) return undefined;
  const root = Math.sqrt(discriminant), low = Math.max(0, (-linear - root) / (2 * quadratic)), high = Math.min(1, (-linear + root) / (2 * quadratic));
  return low <= high ? [low, high] : undefined;
}
function laneIntervals(a: Point, b: Point, lane: MapDefinition['lanes'][number]): ParameterInterval[] {
  const lx = lane.to.x - lane.from.x, lz = lane.to.z - lane.from.z, length = Math.hypot(lx, lz), radius = lane.width / 2;
  if (length < 1e-9) {
    const interval = circleInterval(a, b, lane.from, radius);
    return interval ? [interval] : [];
  }
  const ux = lx / length, uz = lz / length, nx = -uz, nz = ux;
  const dx = b.x - a.x, dz = b.z - a.z, ox = a.x - lane.from.x, oz = a.z - lane.from.z;
  const strip: ParameterInterval = [0, 1];
  const s = ox * nx + oz * nz, sVelocity = dx * nx + dz * nz, q = ox * ux + oz * uz, qVelocity = dx * ux + dz * uz;
  const intervals: ParameterInterval[] = [];
  if (clipLinearRange(s, sVelocity, -radius, radius, strip) && clipLinearRange(q, qVelocity, 0, length, strip)) intervals.push(strip);
  const startCap = circleInterval(a, b, lane.from, radius), endCap = circleInterval(a, b, lane.to, radius);
  if (startCap) intervals.push(startCap);
  if (endCap) intervals.push(endCap);
  return intervals;
}
function samePlayableRegionContainsSegment(a: Point, b: Point, map: MapDefinition) {
  if (authoredMap(map)) return insideMapSquare(a, map) && insideMapSquare(b, map);
  const containsRect = (center: Point, half: number) => Math.abs(a.x - center.x) <= half && Math.abs(a.z - center.z) <= half && Math.abs(b.x - center.x) <= half && Math.abs(b.z - center.z) <= half;
  if (containsRect(map.arena, map.arena.half)) return true;
  for (const { base } of map.territories) if (containsRect(base, base.half)) return true;
  for (const lane of map.lanes) {
    const radius = lane.width / 2;
    if (distance(a, projectSegment(a, lane.from, lane.to)) <= radius && distance(b, projectSegment(b, lane.from, lane.to)) <= radius) return true;
  }
  return false;
}
function lineCoveredByPlayableGeometry(a: Point, b: Point, map: MapDefinition) {
  if (authoredMap(map)) return insideMapSquare(a, map) && insideMapSquare(b, map);
  if (samePlayableRegionContainsSegment(a, b, map)) return true;
  const intervals: ParameterInterval[] = [];
  const arena = map.arena;
  const arenaInterval = rectangleInterval(a, b, arena.x - arena.half, arena.x + arena.half, arena.z - arena.half, arena.z + arena.half);
  if (arenaInterval) intervals.push(arenaInterval);
  for (const { base } of map.territories) {
    const interval = rectangleInterval(a, b, base.x - base.half, base.x + base.half, base.z - base.half, base.z + base.half);
    if (interval) intervals.push(interval);
  }
  for (const lane of map.lanes) intervals.push(...laneIntervals(a, b, lane));
  intervals.sort((left, right) => left[0] - right[0] || left[1] - right[1]);
  let covered = 0;
  for (const [start, end] of intervals) {
    if (start > covered + 1e-9) return false;
    covered = Math.max(covered, end);
    if (covered >= 1 - 1e-9) return true;
  }
  return false;
}
function segmentsIntersect(a: Point, b: Point, c: Point, d: Point) {
  const cross = (p: Point, q: Point, r: Point) => (q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x);
  const onSegment = (p: Point, q: Point, r: Point) => r.x >= Math.min(p.x, q.x) - 1e-9 && r.x <= Math.max(p.x, q.x) + 1e-9 && r.z >= Math.min(p.z, q.z) - 1e-9 && r.z <= Math.max(p.z, q.z) + 1e-9;
  const abC = cross(a, b, c), abD = cross(a, b, d), cdA = cross(c, d, a), cdB = cross(c, d, b);
  if (Math.abs(abC) < 1e-9 && onSegment(a, b, c) || Math.abs(abD) < 1e-9 && onSegment(a, b, d) || Math.abs(cdA) < 1e-9 && onSegment(c, d, a) || Math.abs(cdB) < 1e-9 && onSegment(c, d, b)) return true;
  return (abC > 0) !== (abD > 0) && (cdA > 0) !== (cdB > 0);
}
function segmentHitsPolygon(a: Point, b: Point, polygon: readonly Point[]) {
  const box = polygonBox(polygon);
  if (Math.max(a.x, b.x) < box.left - 1e-9 || Math.min(a.x, b.x) > box.right + 1e-9 || Math.max(a.z, b.z) < box.top - 1e-9 || Math.min(a.z, b.z) > box.bottom + 1e-9) return false;
  for (let i = 0; i < polygon.length; i++) if (segmentsIntersect(a, b, polygon[i], polygon[(i + 1) % polygon.length])) return true;
  return false;
}
function segmentHitsRectangle(a: Point, b: Point, left: number, right: number, top: number, bottom: number) {
  return !!rectangleInterval(a, b, left, right, top, bottom);
}
function segmentHitsPlacement(a: Point, b: Point, placement: Placement, margin = 0) {
  const { x, z, turn } = placement, halfWidth = placement.halfWidth + margin, halfDepth = placement.halfDepth + margin;
  if (!turn) return segmentHitsRectangle(a, b, x - halfWidth, x + halfWidth, z - halfDepth, z + halfDepth);
  const local = (p: Point) => ({ x: (p.x - x) * turn.cos - (p.z - z) * turn.sin, z: (p.x - x) * turn.sin + (p.z - z) * turn.cos });
  return segmentHitsRectangle(local(a), local(b), -halfWidth, halfWidth, -halfDepth, halfDepth);
}
/** True when some edge of the polygon comes within `reach` of the line from a to b. */
function segmentNearPolygon(a: Point, b: Point, polygon: readonly Point[], reach: number) {
  const box = polygonBox(polygon);
  if (!segmentHitsRectangle(a, b, box.left - reach, box.right + reach, box.top - reach, box.bottom + reach)) return false;
  for (let i = 0; i < polygon.length; i++) {
    const c = polygon[i], d = polygon[(i + 1) % polygon.length];
    if (segmentsIntersect(a, b, c, d) || distance(c, projectSegment(c, a, b)) < reach || distance(d, projectSegment(d, a, b)) < reach ||
      distance(a, projectSegment(a, c, d)) < reach || distance(b, projectSegment(b, c, d)) < reach) return true;
  }
  return false;
}
/** True when a body of `radius` going straight from a to b keeps clear of every blocking shape, ravine, Terrain and footprint: the line has the body's width. */
function segmentClearOfBody(a: Point, b: Point, radius: number, map: MapDefinition, placements: readonly Placement[]) {
  for (const placement of placements) if (segmentHitsPlacement(a, b, placement, radius)) return false;
  for (const polygon of map.ravines) if (segmentNearPolygon(a, b, polygon, radius)) return false;
  if (someBlockerInBox(map, Math.min(a.x, b.x) - radius, Math.max(a.x, b.x) + radius, Math.min(a.z, b.z) - radius, Math.max(a.z, b.z) + radius, polygon => segmentNearPolygon(a, b, polygon, radius))) return false;
  if (!map.terrain) return true;
  const samples = Math.max(1, Math.ceil(distance(a, b) / (CELL_SIZE / 2)));
  for (let i = 0; i <= samples; i++) if (terrainBlocksWithin(map, a.x + (b.x - a.x) * i / samples, a.z + (b.z - a.z) * i / samples, radius)) return false;
  return true;
}
/** `segmentWalkable` for a body of a width, when one is given. */
const segmentOpenFor = (a: Point, b: Point, map: MapDefinition, grid: NavGrid, body: number | undefined) =>
  segmentWalkable(a, b, map, grid) && (body === undefined || segmentClearOfBody(a, b, body, map, grid.routePlacements ?? grid.placements));
function geometrySegmentWalkable(a: Point, b: Point, map: MapDefinition, placements: readonly Placement[]) {
  if (!walkableWithPlacements(a, map, placements) || !walkableWithPlacements(b, map, placements)) return false;
  if (lineCoveredByPlayableGeometry(a, b, map)) {
    for (const polygon of map.ravines) if (segmentHitsPolygon(a, b, polygon)) return false;
    if (someBlockerInBox(map, Math.min(a.x, b.x), Math.max(a.x, b.x), Math.min(a.z, b.z), Math.max(a.z, b.z), polygon => segmentHitsPolygon(a, b, polygon))) return false;
    for (const placement of placements) {
      if (segmentHitsPlacement(a, b, placement)) return false;
    }
    if (!map.terrain) return true;
    // Terrain is rasterised, so it is sampled along the line (the playable geometry above is exact).
    // Half a Terrain cell apart cannot step over a blocking cell; the clearance reach overlaps neighbours.
    const samples = Math.max(1, Math.ceil(distance(a, b) / Math.max(CELL_SIZE / 2, map.terrain.cell / 2)));
    for (let i = 0; i <= samples; i++) {
      const t = i / samples;
      if (terrainBlocksWithin(map, a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, TERRAIN_CLEARANCE / 2)) return false;
    }
    return true;
  }
  const minX = Math.min(a.x, b.x), maxX = Math.max(a.x, b.x), minZ = Math.min(a.z, b.z), maxZ = Math.max(a.z, b.z);
  const relevant = placements.filter(({ x, z, halfWidth, halfDepth, turn }) => {
    const reachX = turn ? turn.reachX : halfWidth, reachZ = turn ? turn.reachZ : halfDepth;
    return x + reachX >= minX && x - reachX <= maxX && z + reachZ >= minZ && z - reachZ <= maxZ;
  });
  const count = Math.max(1, Math.ceil(distance(a, b) / (CELL_SIZE / 2)));
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    const point = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
    if (!walkableGeometry(point, map) || occupies(point, relevant) || map.terrain && !terrainClear(point, map, TERRAIN_CLEARANCE / 2)) return false;
  }
  return true;
}
// A search finishes before the next starts and every array is stamped with the search generation, so
// grids with the same cell count (a Structure change rebuilds the grid) can share one set of arrays.
const sharedScratch = new Map<number, SearchScratch>();
function scratchFor(count: number): SearchScratch {
  let scratch = sharedScratch.get(count);
  if (!scratch) {
    scratch = {
      costs: new Float64Array(count), costStamp: new Uint32Array(count), previous: new Int32Array(count), closedStamp: new Uint32Array(count),
      heapNodes: new Int32Array(count), heapPriorities: new Float64Array(count), heapHeuristics: new Float64Array(count),
      heapPositions: new Int32Array(count), heapStamp: new Uint32Array(count), searchGeneration: 0,
    };
    sharedScratch.set(count, scratch);
  }
  return scratch;
}
const NEIGHBOR_DX = Int32Array.from(NEIGHBORS, neighbor => neighbor.dx), NEIGHBOR_DZ = Int32Array.from(NEIGHBORS, neighbor => neighbor.dz);
const NEIGHBOR_COST = Float64Array.from(NEIGHBORS, neighbor => neighbor.cost * CELL_SIZE);
function findCells(start: number, goal: number, grid: NavGrid) {
  const count = grid.walkable.length;
  const scratch = grid.search ?? (grid.search = scratchFor(count));
  let generation = (scratch.searchGeneration + 1) >>> 0;
  if (!generation) { scratch.costStamp.fill(0); scratch.closedStamp.fill(0); scratch.heapStamp.fill(0); generation = 1; }
  scratch.searchGeneration = generation;
  // Hot loop (it runs per route): everything is read through locals and nothing is a closure. The open set is ordered by
  // (priority, heuristic, node), which leaves no ties, so which node comes next does not depend on how the heap is laid out.
  const { costs, costStamp, previous, closedStamp, heapNodes, heapPriorities, heapHeuristics, heapPositions, heapStamp } = scratch;
  const { walkable, component, columns, rows } = grid, startComponent = component[start];
  const goalX = goal % columns, goalZ = (goal - goalX) / columns, startX = start % columns;
  costs[start] = 0; costStamp[start] = generation;
  {
    const dx = Math.abs(startX - goalX), dz = Math.abs((start - startX) / columns - goalZ), diagonal = dx < dz ? dx : dz;
    const h = ((dx > dz ? dx : dz) - diagonal + diagonal * DIAGONAL) * CELL_SIZE;
    heapNodes[0] = start; heapPriorities[0] = h * HEURISTIC_WEIGHT; heapHeuristics[0] = h; heapStamp[start] = generation; heapPositions[start] = 0;
  }
  let heapSize = 1, reached = false;
  while (heapSize) {
    const current = heapNodes[0];
    if (--heapSize > 0) {
      const last = heapNodes[heapSize], lastPriority = heapPriorities[heapSize], lastHeuristic = heapHeuristics[heapSize];
      let index = 0;
      for (let child = 1; child < heapSize; child = index * 2 + 1) {
        let priority = heapPriorities[child];
        if (child + 1 < heapSize) {
          const other = heapPriorities[child + 1];
          if (other < priority || other === priority && (heapHeuristics[child + 1] < heapHeuristics[child] || heapHeuristics[child + 1] === heapHeuristics[child] && heapNodes[child + 1] < heapNodes[child])) { child++; priority = other; }
        }
        if (lastPriority < priority || lastPriority === priority && (lastHeuristic < heapHeuristics[child] || lastHeuristic === heapHeuristics[child] && last < heapNodes[child])) break;
        const node = heapNodes[child];
        heapNodes[index] = node; heapPriorities[index] = priority; heapHeuristics[index] = heapHeuristics[child]; heapPositions[node] = index; index = child;
      }
      heapNodes[index] = last; heapPriorities[index] = lastPriority; heapHeuristics[index] = lastHeuristic; heapPositions[last] = index;
    }
    if (closedStamp[current] === generation) continue;
    closedStamp[current] = generation;
    if (current === goal) { reached = true; break; }
    const currentCost = costs[current], x = current % columns, z = (current - x) / columns;
    for (let n = 0; n < 8; n++) {
      const dx = NEIGHBOR_DX[n], dz = NEIGHBOR_DZ[n], nx = x + dx, nz = z + dz;
      if (nx < 0 || nx >= columns || nz < 0 || nz >= rows) continue;
      const next = nz * columns + nx;
      if (!walkable[next] || component[next] !== startComponent || closedStamp[next] === generation) continue;
      if (dx && dz && (!walkable[z * columns + nx] || !walkable[nz * columns + x])) continue;
      const cost = currentCost + NEIGHBOR_COST[n];
      if (costStamp[next] === generation && cost >= costs[next]) continue;
      costs[next] = cost; costStamp[next] = generation; previous[next] = current;
      const gx = nx > goalX ? nx - goalX : goalX - nx, gz = nz > goalZ ? nz - goalZ : goalZ - nz, diagonal = gx < gz ? gx : gz;
      const h = ((gx > gz ? gx : gz) - diagonal + diagonal * DIAGONAL) * CELL_SIZE, priority = cost + h * HEURISTIC_WEIGHT;
      let index: number;
      if (heapStamp[next] !== generation) { index = heapSize++; heapStamp[next] = generation; } else index = heapPositions[next];
      while (index > 0) {
        const parent = (index - 1) >> 1, above = heapPriorities[parent];
        if (above < priority || above === priority && (heapHeuristics[parent] < h || heapHeuristics[parent] === h && heapNodes[parent] < next)) break;
        const node = heapNodes[parent];
        heapNodes[index] = node; heapPriorities[index] = above; heapHeuristics[index] = heapHeuristics[parent]; heapPositions[node] = index; index = parent;
      }
      heapNodes[index] = next; heapPriorities[index] = priority; heapHeuristics[index] = h; heapPositions[next] = index;
    }
  }
  if (!reached) {
    let nearest = start, nearestDistance = Infinity;
    const goalPoint = cellPoint(grid, goal);
    for (let index = 0; index < count; index++) if (scratch.closedStamp[index] === generation) {
      const point = cellPoint(grid, index), dx = point.x - goalPoint.x, dz = point.z - goalPoint.z, squared = dx * dx + dz * dz;
      if (squared < nearestDistance || squared === nearestDistance && index < nearest) { nearest = index; nearestDistance = squared; }
    }
    goal = nearest;
  }
  const path: number[] = [];
  for (let index = goal; index !== start && index >= 0; index = previous[index]) path.push(index);
  path.reverse();
  return path;
}
function cellsBetween(start: number, goal: number, grid: NavGrid) {
  const key = start * grid.walkable.length + goal, cached = grid.cellPaths.get(key);
  if (cached) return cached;
  const path = findCells(start, goal, grid);
  if (grid.cellPaths.size >= PATH_CACHE_LIMIT) grid.cellPaths.clear();
  grid.cellPaths.set(key, path);
  return path;
}
function smooth(start: Point, points: Point[], map: MapDefinition, grid: NavGrid, body?: number) {
  if (points.length < 2) return points;
  const result: Point[] = [];
  if (body !== undefined) {
    // No turn is left out that the body needs, the first one too.
    for (let i = 0, from = start; i < points.length;) {
      let next = points.length - 1;
      while (next > i && !segmentOpenFor(from, points[next], map, grid, body)) next--;
      result.push(from = points[next]); i = next + 1;
    }
    return result;
  }
  let at = 0;
  while (at < points.length - 1) {
    let next = points.length - 1;
    while (next > at + 1 && !segmentWalkable(at === 0 ? start : points[at], points[next], map, grid)) next--;
    result.push(points[next]); at = next;
  }
  return result;
}
function routeOnGrid(a: Point, destination: Point, map: MapDefinition, grid: NavGrid, body?: number): Point[] {
  const startPoint = projectStartingPoint(a, map, grid);
  const start = nearestWalkableCell(startPoint, grid), component = grid.component[start];
  const target = projectOnComponent(destination, map, grid, component);
  const solid = grid.routePlacements ?? grid.placements;
  // Sent to where it could never stand, a body walks the ordinary way there.
  if (body !== undefined && !segmentClearOfBody(target, target, body, map, solid)) body = undefined;
  if (geometrySegmentWalkable(startPoint, target, map, solid) && (body === undefined || segmentClearOfBody(startPoint, target, body, map, solid))) return [target];
  const goal = nearestWalkableCell(target, grid, component), cellPath = cellsBetween(start, goal, grid);
  const points = cellPath.map(index => cellPoint(grid, index));
  const end = points.at(-1) ?? cellPoint(grid, start);
  if (geometrySegmentWalkable(end, target, map, solid)) points.push(target);
  const turns = points.length ? points : [cellPoint(grid, start)], way = smooth(startPoint, turns, map, grid);
  // The ordinary way, when the body fits all along it; else one with no turn left out that the body needs.
  if (body === undefined || way.every((p, i) => segmentClearOfBody(i ? way[i - 1] : startPoint, p, body, map, solid))) return way;
  return smooth(startPoint, turns, map, grid, body);
}
/**
 * The way from a to the destination, as turns. A route is a line with no width, so a body can be caught on a thin thing beside it; with
 * `body` (a radius) no straight stretch of it passes nearer than that to anything solid, where the grid's cells allow (Kingdom's workers).
 */
export function route(a: Point, destination: Point, map: MapDefinition, structures: readonly Structure[], units: readonly Unit[], body?: number): Point[] {
  return routeOnGrid(a, destination, map, runtimeGrid(map, structures, units), body);
}
/** True when the straight way from a to b is open, by the test the routes themselves are smoothed with. */
export function clearWay(a: Point, b: Point, map: MapDefinition, structures: readonly Structure[], units: readonly Unit[]) {
  return segmentWalkable(a, b, map, runtimeGrid(map, structures, units));
}
/** Stable across server and prediction processes; unlike cache keys it is safe to store in match state. */
export function navigationSignature(map: MapDefinition, structures: readonly Structure[], units: readonly Unit[]) {
  const active = activeNavigation.get(structures);
  if (active?.map === map && active.units === units) return active.grid.signature;
  return stableSignature(`${mapGeometryKey(map)}|${livePlacementData(structures, units).signature}`);
}
const transientRoutes = new WeakMap<Point, { target: Point; points: Point[]; signature: string }>();
function isUnitPoint(a: Point): a is Unit { return 'id' in a && 'kind' in a; }
export function clearRoute(a: Point) {
  if (isUnitPoint(a)) a.navigationRoute = undefined;
  else transientRoutes.delete(a);
}
/**
 * Where a body wider than the route's planning clearance aims for a turn of its route (#151 joined with #142): routes keep only
 * PLAN_CLEARANCE from blocking shapes, so a turn can hug a corner closer than a siege engine's body may come, and the engine
 * would press against the corner for good. The caller moves each turn to ground the whole body fits on.
 */
export type RouteTurnFit = (turn: Point) => Point;
function moveOnGrid(a: Point, destination: Point, amount: number, map: MapDefinition, grid: NavGrid, steering: Point = { x: 0, z: 0 }, steeringGain = 0, fit?: RouteTurnFit, body?: number) {
  if (!walkableOnGrid(a, map, grid)) Object.assign(a, projectStartingPoint(a, map, grid));
  if (distance(a, destination) < 0.05) return;
  let cached = isUnitPoint(a) ? a.navigationRoute : transientRoutes.get(a);
  // A way walked to its end is looked for again when the destination has moved at all (#224).
  if (!cached || cached.signature !== grid.signature || distance(cached.target, destination) > 1.5 || cached.points.length === 1 && distance(a, cached.points[0]) < 0.05 && distance(cached.target, destination) >= 0.05) {
    const points = routeOnGrid(a, destination, map, grid, body);
    cached = { target: copyPoint(destination), points: points.map((p, index) => fit && index < points.length - 1 ? copyPoint(fit(p)) : copyPoint(p)), signature: grid.signature };
    if (isUnitPoint(a)) a.navigationRoute = cached;
    else transientRoutes.set(a, cached);
  }
  // A body with a width cuts no corner it does not fit past: it walks up to the turn first.
  while (cached.points.length > 1 && distance(a, cached.points[0]) < 1 && (body === undefined || distance(a, cached.points[0]) < 0.1 || segmentOpenFor(a, cached.points[1], map, grid, body))) cached.points.shift();
  const target = cached.points[0] ?? projectStartingPoint(destination, map, grid);
  const origin = { x: a.x, z: a.z };
  const dx = target.x - a.x, dz = target.z - a.z, length = Math.hypot(dx, dz);
  if (steeringGain > 0 && length > 1e-6 && amount > 0) {
    const fx = dx / length, fz = dz / length, along = steering.x * fx + steering.z * fz;
    let sx = steering.x - along * fx, sz = steering.z - along * fz;
    const magnitude = Math.hypot(sx, sz);
    if (magnitude > 1) { sx /= magnitude; sz /= magnitude; }
    let vx = fx + sx * steeringGain, vz = fz + sz * steeringGain;
    const speed = Math.hypot(vx, vz) || 1;
    vx /= speed; vz /= speed;
    const step = Math.min(amount, length), candidate = { x: a.x + vx * step, z: a.z + vz * step };
    if (segmentWalkable(a, candidate, map, grid)) { a.x = candidate.x; a.z = candidate.z; }
    else moveToward(a, target, amount);
  } else moveToward(a, target, amount);
  if (!walkableOnGrid(a, map, grid)) {
    // The step ended on blocked ground (a rock corner, a cliff edge, a Structure corner). Do not snap to the nearest open
    // cell, which can be a cell or two away: take the longest part of the step that is open, or slide along one axis,
    // or stay where the unit was (#118: no jump larger than a unit can walk in a tick).
    const end = { x: a.x, z: a.z };
    let placed = false;
    for (const fraction of [0.75, 0.5, 0.25]) {
      const candidate = { x: origin.x + (end.x - origin.x) * fraction, z: origin.z + (end.z - origin.z) * fraction };
      if (Math.hypot(candidate.x - origin.x, candidate.z - origin.z) > amount * 0.1 && walkableOnGrid(candidate, map, grid)) { a.x = candidate.x; a.z = candidate.z; placed = true; break; }
    }
    if (!placed) for (const candidate of [{ x: end.x, z: origin.z }, { x: origin.x, z: end.z }]) {
      if (Math.hypot(candidate.x - origin.x, candidate.z - origin.z) > amount * 0.1 && walkableOnGrid(candidate, map, grid)) { a.x = candidate.x; a.z = candidate.z; placed = true; break; }
    }
    if (!placed && length > 1e-6) {
      // The way straight ahead is shut (a unit pressed against a corner): slide along the obstacle, taking the open turn of the step that ends nearest the target.
      const heading = Math.atan2(dx, dz), reach = Math.min(amount, 1.5);
      let best: Point | undefined, bestGap = Infinity;
      for (const turn of [0.35, -0.35, 0.7, -0.7, 1.05, -1.05, 1.4, -1.4]) for (const scale of [1, 0.5]) {
        const candidate = { x: origin.x + Math.sin(heading + turn) * reach * scale, z: origin.z + Math.cos(heading + turn) * reach * scale };
        if (!walkableOnGrid(candidate, map, grid) || !segmentWalkable(origin, candidate, map, grid)) continue;
        const gap = Math.hypot(candidate.x - target.x, candidate.z - target.z);
        if (gap < bestGap) { best = candidate; bestGap = gap; }
      }
      if (best) { a.x = best.x; a.z = best.z; placed = true; }
    }
    if (!placed) {
      // Nothing of the step is open (a unit pressed against a corner): glide towards the open cell nearest where the step ended, by at most one step, so it works free without a jump.
      a.x = origin.x; a.z = origin.z;
      const open = projectStartingPoint(end, map, grid), gap = Math.hypot(open.x - origin.x, open.z - origin.z);
      if (gap > 1e-6) {
        const glide = { x: origin.x + (open.x - origin.x) * Math.min(1, amount / gap), z: origin.z + (open.z - origin.z) * Math.min(1, amount / gap) };
        if (walkableOnGrid(glide, map, grid)) { a.x = glide.x; a.z = glide.z; }
      }
    }
    if (!walkableOnGrid(a, map, grid)) Object.assign(a, projectStartingPoint(a, map, grid));
  }
}
export function moveOnMap(a: Point, destination: Point, amount: number, map: MapDefinition, structures: readonly Structure[], units: readonly Unit[], fit?: RouteTurnFit, body?: number) {
  moveOnGrid(a, destination, amount, map, runtimeGrid(map, structures, units), undefined, 0, fit, body);
}
export function moveOnMapSteered(a: Point, destination: Point, amount: number, map: MapDefinition, structures: readonly Structure[], units: readonly Unit[], steering: Point, steeringGain: number, fit?: RouteTurnFit, body?: number) {
  moveOnGrid(a, destination, amount, map, runtimeGrid(map, structures, units), steering, steeringGain, fit, body);
}
export function moveOnMapStatic(a: Point, destination: Point, amount: number, map: MapDefinition) {
  moveOnGrid(a, destination, amount, map, staticGrid(map));
}
/** Ground only, no Structures or units: true when p is on the Map's walkable ground (the query the export's `walkableGround` answers). Needs no grid, so it is cheap to call from a soak. */
export function walkableGround(p: Point, map: MapDefinition) { return walkableGeometry(p, map); }
