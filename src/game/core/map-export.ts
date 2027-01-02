import { classicObstacles, mapAtmosphere, mapBlockers, mapWithObstacles, MAPS, terrainGrid, TERRAIN_KINDS, type Atmosphere, type MapDefinition, type ObstacleFile } from '../maps';
import { NAVIGATION_CELL_SIZE, walkTest } from './navigation';

/** Coded Maps are exported at version 1 (unchanged bytes). An authored Map's file is version 2 and carries `source: "authored"` (ADR 0012). */
export const MAP_EXPORT_FORMAT_VERSION = 1;
export const AUTHORED_MAP_EXPORT_FORMAT_VERSION = 2;

export interface MapExportGrid {
  /** World coordinate of the grid's minimum corner on both axes (x and z). */
  origin: { x: number; z: number };
  /** World extent of the grid: it covers [origin, origin + extent] on both axes. */
  extent: number;
  /** Terrain kind and height grid: cell edge and cell counts. Heights have (columns + 1) x (rows + 1) corner samples. */
  terrainCell: number;
  terrainColumns: number;
  terrainRows: number;
  /** Walkability grid: the pathfinding grid's own cell edge and cell counts. */
  walkCell: number;
  walkColumns: number;
  walkRows: number;
}
export interface MapExport {
  formatVersion: number;
  /** Present, as "authored", only on an authored Map's file. */
  source?: 'authored';
  name: string;
  map: unknown;
  atmosphere: Atmosphere;
  terrain: {
    grid: MapExportGrid;
    kindCodes: readonly string[];
    heights: { mode: 'flat' | 'samples'; columns: number; rows: number; values: number[] };
    kinds: string[];
    walkableGround: string[];
    walkableAtStart: string[];
    /**
     * The solid ground as shapes, for a check that has to measure finer than the walk grid's cells (commander-wars-unreal #226). With the Terrain
     * `kinds` it answers `walkableGround`: ground is blocked outside every square and lane, or inside any polygon. The obstacles file is not in it.
     */
    solid: {
      squares: { x: number; z: number; half: number }[];
      lanes: { from: { x: number; z: number }; to: { x: number; z: number }; width: number }[];
      polygons: { x: number; z: number }[][];
    };
  };
}

function solidShapes(map: MapDefinition): MapExport['terrain']['solid'] {
  // An authored Map has no arena, base or lane: its whole square is playable (ADR 0012).
  const authored = map.source === 'authored';
  const squares = authored ? [{ x: 0, z: 0, half: map.size.half }] : [map.arena, ...map.territories.map(territory => territory.base)];
  return {
    squares: squares.map(({ x, z, half }) => ({ x, z, half })),
    lanes: authored ? [] : map.lanes.map(({ from, to, width }) => ({ from: { x: from.x, z: from.z }, to: { x: to.x, z: to.z }, width })),
    polygons: [...map.ravines, ...mapBlockers(map)].map(polygon => polygon.map(({ x, z }) => ({ x, z }))),
  };
}

function walkRows(map: MapDefinition, columns: number, test: (p: { x: number; z: number }) => boolean) {
  const min = -map.size.half, rows: string[] = [];
  for (let r = 0; r < columns; r++) {
    let row = '';
    for (let c = 0; c < columns; c++) row += test({ x: min + (c + 0.5) * NAVIGATION_CELL_SIZE, z: min + (r + 0.5) * NAVIGATION_CELL_SIZE }) ? '1' : '0';
    rows.push(row);
  }
  return rows;
}

/**
 * Pure, JSON-compatible export of a registered Map for clients that cannot import the TypeScript registry. See docs/map-export-format.md.
 * `obstacles` (a checked obstacle file for this Map) is baked into `walkableGround` (every obstacle) and `walkableAtStart` (those solid at Keep Tier 1); the `map` field stays as registered.
 */
export function exportMap(name: string, obstacles?: ObstacleFile): MapExport {
  const registered = MAPS[name];
  if (!registered || !Object.hasOwn(MAPS, name)) throw new Error(`Unknown Map: ${name}`);
  // The walk grids are those of a classic match: without the fence of Kingdom's trading post.
  const solid = classicObstacles(obstacles), map = mapWithObstacles(registered, solid), startMap = mapWithObstacles(registered, solid, () => 1);
  const half = map.size.half, terrain = terrainGrid(map);
  const walkColumns = Math.ceil(half * 2 / NAVIGATION_CELL_SIZE);
  const terrainCell = terrain ? terrain.cell : NAVIGATION_CELL_SIZE;
  const terrainColumns = terrain ? terrain.columns : walkColumns, terrainRows = terrain ? terrain.rows : walkColumns;
  const kinds: string[] = [];
  for (let r = 0; r < terrainRows; r++) {
    let row = '';
    for (let c = 0; c < terrainColumns; c++) row += terrain ? String(terrain.kinds[r * terrainColumns + c]) : '0';
    kinds.push(row);
  }
  const heights = map.terrain?.heights;
  return {
    formatVersion: registered.source === 'authored' ? AUTHORED_MAP_EXPORT_FORMAT_VERSION : MAP_EXPORT_FORMAT_VERSION,
    ...(registered.source === 'authored' ? { source: 'authored' as const } : {}),
    name,
    map: JSON.parse(JSON.stringify(registered)),
    atmosphere: mapAtmosphere(map),
    terrain: {
      grid: { origin: { x: -half, z: -half }, extent: half * 2, terrainCell, terrainColumns, terrainRows, walkCell: NAVIGATION_CELL_SIZE, walkColumns, walkRows: walkColumns },
      kindCodes: [...TERRAIN_KINDS],
      heights: heights
        ? { mode: 'samples', columns: terrainColumns + 1, rows: terrainRows + 1, values: heights.map(value => value + 0) }
        : { mode: 'flat', columns: terrainColumns + 1, rows: terrainRows + 1, values: [] },
      kinds,
      walkableGround: walkRows(map, walkColumns, walkTest(map, false)),
      walkableAtStart: walkRows(startMap, walkColumns, walkTest(startMap, true)),
      solid: solidShapes(registered),
    },
  };
}
