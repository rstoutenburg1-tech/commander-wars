import { classicObstacles, mapAtmosphere, mapWithObstacles, MAPS, terrainGrid, TERRAIN_KINDS, type Atmosphere, type MapDefinition, type ObstacleFile } from '../maps';
import { NAVIGATION_CELL_SIZE, walkable, walkableOnMap } from './navigation';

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
  };
}

function walkRows(map: MapDefinition, columns: number, test: (x: number, z: number) => boolean) {
  const min = -map.size.half, rows: string[] = [];
  for (let r = 0; r < columns; r++) {
    let row = '';
    for (let c = 0; c < columns; c++) row += test(min + (c + 0.5) * NAVIGATION_CELL_SIZE, min + (r + 0.5) * NAVIGATION_CELL_SIZE) ? '1' : '0';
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
      walkableGround: walkRows(map, walkColumns, (x, z) => walkable({ x, z }, map, [], [])),
      walkableAtStart: walkRows(startMap, walkColumns, (x, z) => walkableOnMap({ x, z }, startMap)),
    },
  };
}
