import { BALANCES } from '../balance';
import type { Point } from '../core';
import type { MapDefinition } from './maps';

/**
 * A region of a Map's Terrain: either a polygon (closed, at least 3 points) or a polyline with a
 * width (a river, a ford or a bridge deck). Shapes rasterise deterministically onto the Terrain
 * grid by cell centre.
 */
export type TerrainShape = { polygon: Point[] } | { path: Point[]; width: number };

/**
 * Terrain is plain JSON-compatible data (ADR 0002). It covers the Map's square, [-size.half, size.half]
 * on both axes, in `cell`-sized cells (columns = ceil(2 * half / cell)). The rules read only the four
 * feature lists, and only to block movement; height is data for clients and for export.
 */
/** A point of a river's centreline with the water's full width there, in metres. */
export interface MapRiverPoint extends Point { width: number }
/**
 * Presentation data: one river reach as a centreline in flow order (downstream last) with the width at each point. Clients
 * draw flowing water from it; the rules never read it (the water that blocks movement is `deepWater`).
 */
export interface MapRiver { name: string; points: MapRiverPoint[] }
/**
 * Presentation and validation data: one ford or bridge as a span. `start` is the end nearer a base and `end` the end nearer
 * the centre, the middle of the span's short edges; `width` is across the span. The deck or bed covers the whole span, so a
 * client can draw one continuous bridge model. The rules read only the `fords` and `bridges` shapes, which the span matches.
 */
export interface MapCrossing { kind: 'ford' | 'bridge'; territory: number; start: Point; end: Point; width: number }

/** The limits that turn rasters into blocked ground (ADR 0012). A Map carries its own; a limit it leaves out comes from the default Balance (`tuning.terrain`). */
export interface TerrainLimits { maxSlopeDegrees: number; maxWaterDepth: number }
export function terrainLimits(terrain: MapTerrain): TerrainLimits {
  const { maxSlopeDegrees, maxWaterDepth } = BALANCES.default.tuning.terrain;
  return { maxSlopeDegrees, maxWaterDepth, ...terrain.limits };
}

export interface MapTerrain {
  /** Cell edge length in world units (metres at real scale). */
  cell: number;
  /**
   * Height samples at cell corners, row-major with z as the outer index: (columns + 1) * (columns + 1)
   * numbers; sample (i, j) sits at x = -half + i * cell, z = -half + j * cell. Omitted means flat at 0.
   */
  heights?: number[];
  /**
   * Authored Maps only (ADR 0012): the water surface height in metres at each corner, laid out like `heights`, or null where
   * there is no water. With the heights it decides the cliff and deep water cells; see deriveRasterKinds.
   */
  waterSurface?: (number | null)[];
  /** Authored Maps only: this Map's slope and water-depth limits. */
  limits?: Partial<TerrainLimits>;
  /** Impassable water. */
  deepWater?: TerrainShape[];
  /** Impassable rock. */
  cliffs?: TerrainShape[];
  /** Shallow crossings: walkable even over deep water or cliffs. */
  fords?: TerrainShape[];
  /** Bridges: walkable even over deep water or cliffs. */
  bridges?: TerrainShape[];
  /** Optional river centrelines for clients (additive; see MapRiver). */
  rivers?: MapRiver[];
  /** Optional ford and bridge spans for clients (additive; see MapCrossing). */
  crossings?: MapCrossing[];
}

export type TerrainKind = 'open' | 'cliff' | 'deepWater' | 'ford' | 'bridge';

export interface TerrainGrid {
  cell: number;
  columns: number;
  rows: number;
  /** World coordinate of the grid's minimum corner on both axes. */
  min: number;
  /** One code per cell, row-major: indexes into TERRAIN_KINDS. */
  kinds: Uint8Array;
}

/**
 * Authored Maps: the kind of every cell from its four corners (ADR 0012). Slope is the angle of the plane through the cell
 * (mean rise across it in x and z, combined); the cell is a cliff over the slope limit. Depth is the mean water surface minus
 * the mean ground height, and a cell with a corner that has no water is dry; the cell is deep water over the depth limit.
 * Cliffs win over water. Fords and bridges are painted after this and win over both.
 */
export function deriveRasterKinds(terrain: MapTerrain, columns: number, rows: number, cell: number): Uint8Array {
  const kinds = new Uint8Array(columns * rows), heights = terrain.heights, water = terrain.waterSurface, limits = terrainLimits(terrain);
  if (!heights) return kinds;
  const stride = columns + 1, tanLimit = Math.tan(limits.maxSlopeDegrees * Math.PI / 180);
  for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
    const i = row * stride + column;
    const h00 = heights[i] ?? 0, h10 = heights[i + 1] ?? 0, h01 = heights[i + stride] ?? 0, h11 = heights[i + stride + 1] ?? 0;
    const rise = Math.hypot((h10 + h11 - h00 - h01) / (2 * cell), (h01 + h11 - h00 - h10) / (2 * cell));
    if (rise > tanLimit) { kinds[row * columns + column] = CLIFF; continue; }
    if (!water) continue;
    const w00 = water[i], w10 = water[i + 1], w01 = water[i + stride], w11 = water[i + stride + 1];
    if (w00 == null || w10 == null || w01 == null || w11 == null) continue;
    if ((w00 + w10 + w01 + w11) / 4 - (h00 + h10 + h01 + h11) / 4 > limits.maxWaterDepth) kinds[row * columns + column] = DEEP_WATER;
  }
  return kinds;
}

export const TERRAIN_KINDS: readonly TerrainKind[] = ['open', 'cliff', 'deepWater', 'ford', 'bridge'];
const OPEN = 0, CLIFF = 1, DEEP_WATER = 2, FORD = 3, BRIDGE = 4;

const rasters = new WeakMap<MapTerrain, { half: number; grid: TerrainGrid }>();

function insidePolygon(x: number, z: number, polygon: readonly Point[]) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}
function distanceToSegment(x: number, z: number, a: Point, b: Point) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t));
}
function shapePoints(shape: TerrainShape): readonly Point[] { return 'polygon' in shape ? shape.polygon : shape.path; }

function paint(grid: TerrainGrid, shapes: readonly TerrainShape[] | undefined, code: number) {
  if (!shapes) return;
  for (const shape of shapes) {
    const points = shapePoints(shape);
    if (points.length === 0) continue;
    const pad = 'path' in shape ? shape.width / 2 : 0;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const { x, z } of points) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); }
    const x0 = Math.max(0, Math.floor((minX - pad - grid.min) / grid.cell)), x1 = Math.min(grid.columns - 1, Math.floor((maxX + pad - grid.min) / grid.cell));
    const z0 = Math.max(0, Math.floor((minZ - pad - grid.min) / grid.cell)), z1 = Math.min(grid.rows - 1, Math.floor((maxZ + pad - grid.min) / grid.cell));
    for (let row = z0; row <= z1; row++) {
      const z = grid.min + (row + 0.5) * grid.cell;
      for (let column = x0; column <= x1; column++) {
        const x = grid.min + (column + 0.5) * grid.cell;
        let hit = false;
        if ('polygon' in shape) hit = shape.polygon.length >= 3 && insidePolygon(x, z, shape.polygon);
        else {
          const half = shape.width / 2;
          if (points.length === 1) hit = Math.hypot(x - points[0].x, z - points[0].z) <= half;
          else for (let i = 0; i + 1 < points.length && !hit; i++) hit = distanceToSegment(x, z, points[i], points[i + 1]) <= half;
        }
        if (!hit) continue;
        const index = row * grid.columns + column;
        // Crossings win over blockers, bridges over fords, cliffs over water: paint order is
        // deep water, cliffs, fords, bridges, and a later code never yields to an earlier one.
        if (code > grid.kinds[index] || grid.kinds[index] === DEEP_WATER && code === CLIFF) grid.kinds[index] = code;
      }
    }
  }
}

/** The Map's Terrain rasterised to one kind per cell, or undefined when the Map has none. Cached per Terrain object. */
export function terrainGrid(map: MapDefinition): TerrainGrid | undefined {
  const terrain = map.terrain;
  if (!terrain) return undefined;
  const cached = rasters.get(terrain);
  if (cached && cached.half === map.size.half) return cached.grid;
  const cell = terrain.cell > 0 ? terrain.cell : 1;
  const columns = Math.max(1, Math.ceil(map.size.half * 2 / cell));
  const grid: TerrainGrid = { cell, columns, rows: columns, min: -map.size.half, kinds: new Uint8Array(columns * columns) };
  if (map.source === 'authored') grid.kinds.set(deriveRasterKinds(terrain, columns, columns, cell));
  else {
    paint(grid, terrain.deepWater, DEEP_WATER);
    paint(grid, terrain.cliffs, CLIFF);
  }
  paint(grid, terrain.fords, FORD);
  paint(grid, terrain.bridges, BRIDGE);
  rasters.set(terrain, { half: map.size.half, grid });
  return grid;
}

/** The Terrain kind of the cell containing (x, z); 'open' outside the grid or on a Map without Terrain. */
export function terrainKindAt(map: MapDefinition, x: number, z: number): TerrainKind {
  const grid = terrainGrid(map);
  if (!grid) return 'open';
  const column = Math.floor((x - grid.min) / grid.cell), row = Math.floor((z - grid.min) / grid.cell);
  if (column < 0 || row < 0 || column >= grid.columns || row >= grid.rows) return 'open';
  return TERRAIN_KINDS[grid.kinds[row * grid.columns + column]];
}

/** True where Terrain stops units: cliff or deep water not covered by a ford or bridge. */
export function terrainBlocksAt(map: MapDefinition, x: number, z: number): boolean {
  const kind = terrainKindAt(map, x, z);
  return kind === 'cliff' || kind === 'deepWater';
}

/** True when any cell within `clearance` of (x, z) (a square reach, read straight from the raster) blocks movement. */
export function terrainBlocksWithin(map: MapDefinition, x: number, z: number, clearance: number): boolean {
  const grid = terrainGrid(map);
  if (!grid) return false;
  const c0 = Math.max(0, Math.floor((x - clearance - grid.min) / grid.cell)), c1 = Math.min(grid.columns - 1, Math.floor((x + clearance - grid.min) / grid.cell));
  const r0 = Math.max(0, Math.floor((z - clearance - grid.min) / grid.cell)), r1 = Math.min(grid.rows - 1, Math.floor((z + clearance - grid.min) / grid.cell));
  for (let row = r0; row <= r1; row++) for (let column = c0; column <= c1; column++) {
    const kind = grid.kinds[row * grid.columns + column];
    if (kind === CLIFF || kind === DEEP_WATER) return true;
  }
  return false;
}

/** Bilinearly interpolated ground height at (x, z); 0 on a Map without Terrain or heights. Clamped at the Map edge. */
export function terrainHeightAt(map: MapDefinition, x: number, z: number): number {
  const terrain = map.terrain;
  if (!terrain?.heights) return 0;
  const grid = terrainGrid(map)!, samples = grid.columns + 1, heights = terrain.heights;
  const fx = Math.max(0, Math.min(grid.columns, (x - grid.min) / grid.cell));
  const fz = Math.max(0, Math.min(grid.rows, (z - grid.min) / grid.cell));
  const i = Math.min(grid.columns - 1, Math.floor(fx)), j = Math.min(grid.rows - 1, Math.floor(fz));
  const tx = fx - i, tz = fz - j;
  const at = (column: number, row: number) => heights[row * samples + column] ?? 0;
  const top = at(i, j) * (1 - tx) + at(i + 1, j) * tx, bottom = at(i, j + 1) * (1 - tx) + at(i + 1, j + 1) * tx;
  return top * (1 - tz) + bottom * tz;
}

const blockingKeys = new WeakMap<MapTerrain, string>();
/**
 * Navigation cache key fragment: everything that affects blocking. Heights are excluded. Cached per
 * Terrain object (like the raster above, a Terrain is replaced, not edited in place): the key is read
 * on every navigation query and a real Map's shapes serialise to several kilobytes.
 */
export function terrainBlockingKey(map: MapDefinition): string {
  const terrain = map.terrain;
  if (!terrain) return '';
  let key = blockingKeys.get(terrain);
  if (key === undefined) { key = JSON.stringify([terrain.cell, terrain.deepWater, terrain.cliffs, terrain.fords, terrain.bridges]) + (map.source === 'authored' ? JSON.stringify([terrain.heights, terrain.waterSurface, terrain.limits]) : ''); blockingKeys.set(terrain, key); }
  return key;
}
