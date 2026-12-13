import type { StructureId } from '../structures';
import type { MapTerrain } from './terrain';
import { validateMap } from './map-validation';
import { cloneDefinition, deepFreeze, type Point } from '../core';

export interface MapLane { territory: number; from: Point; to: Point; width: number }
export interface MapStructureSite extends Point { structure: StructureId; startingLevel?: number; barracksSpawns?: Point[] }
export interface MapTerritory {
  site: number;
  base: Point & { half: number };
  regimentAnchor: Point;
  heroSpawn: Point;
  troopSpawn: Point;
  startingTroops: Point[];
  productionSpawns: Point[];
  debugSpawns: Point[];
  rally: Point;
  retreat: Point;
  facingDegrees: number;
  wallSides: { x: -1 | 1; z: -1 | 1 };
  flagPositions: Point[];
  structures: MapStructureSite[];
}
export interface MapGate extends Point { territory: number; facingDegrees: number }
export type Biome = 'temperate' | 'highland' | 'arid' | 'snow';
export type TimeOfDay = 'dawn' | 'day' | 'dusk' | 'night';
export type Weather = 'clear' | 'fog' | 'rain' | 'snow';
/** Presentation-only data for clients (lighting, sky, foliage, weather). The simulation never reads it. */
export interface Atmosphere { biome: Biome; timeOfDay: TimeOfDay; weather: Weather }
export const DEFAULT_ATMOSPHERE: Readonly<Atmosphere> = Object.freeze({ biome: 'temperate', timeOfDay: 'day', weather: 'clear' });

export interface MapDefinition {
  /** Optional; see mapAtmosphere for the default. */
  atmosphere?: Atmosphere;
  /** Optional Terrain: height field plus cliffs, deep water, fords and bridges. See MapTerrain. */
  terrain?: MapTerrain;
  size: { half: number };
  arena: Point & { half: number };
  lanes: MapLane[];
  gates: MapGate[];
  territories: MapTerritory[];
  merchant: Point & { radius: number };
  boss: Point & { radius: number };
  labels: { merchant: Point; boss: Point; villages: Point[] };
  dressing: Point[];
  /** Ravines cut through otherwise walkable land. */
  ravines: Point[][];
  /** Explicit blocked map features. */
  obstacles: Point[][];
  minimap: {
    arena: { x: number; z: number; width: number; height: number };
    territoryRects: { territory: number; xOffset: number; zOffset: number; width: number; height: number }[];
    lanes: { from: Point; to: Point }[];
    laneWidth: number;
    capturedTerritoryHalf: number;
  };
  cartoon: { nearLaneMargin: number; tuftLaneMargin: number };
}

const defaultMap: MapDefinition = {
  atmosphere: { biome: 'temperate', timeOfDay: 'dusk', weather: 'fog' },
  size: { half: 125 },
  arena: { x: 0, z: 0, half: 50 },
  lanes: [
    { territory: 0, from: { x: -96, z: 96 }, to: { x: 0, z: 0 }, width: 24 },
    { territory: 1, from: { x: -96, z: -96 }, to: { x: 0, z: 0 }, width: 24 },
    { territory: 2, from: { x: 96, z: -96 }, to: { x: 0, z: 0 }, width: 24 },
    { territory: 3, from: { x: 96, z: 96 }, to: { x: 0, z: 0 }, width: 24 },
  ],
  gates: [
    { territory: 0, x: -61.44, z: 61.44, facingDegrees: -45 },
    { territory: 1, x: -61.44, z: -61.44, facingDegrees: -135 },
    { territory: 2, x: 61.44, z: -61.44, facingDegrees: 135 },
    { territory: 3, x: 61.44, z: 61.44, facingDegrees: 45 },
  ],
  territories: [
    { site: 0, base: { x: -96, z: 96, half: 26 }, regimentAnchor: { x: -78.72, z: 78.72 }, heroSpawn: { x: -88.32, z: 88.32 }, troopSpawn: { x: -78.72, z: 78.72 },
      startingTroops: [{ x: -81.22, z: 78.72 }, { x: -79.52, z: 78.72 }, { x: -77.82, z: 78.72 }, { x: -76.12, z: 78.72 }, { x: -81.22, z: 80.42 }, { x: -79.52, z: 80.42 }, { x: -77.82, z: 80.42 }, { x: -76.12, z: 80.42 }],
      productionSpawns: [{ x: -82.32, z: 78.72 }, { x: -80.52, z: 78.72 }, { x: -78.72, z: 78.72 }, { x: -76.92, z: 78.72 }, { x: -75.12, z: 78.72 }, { x: -82.32, z: 80.52 }, { x: -80.52, z: 80.52 }, { x: -78.72, z: 80.52 }, { x: -76.92, z: 80.52 }, { x: -75.12, z: 80.52 }],
      debugSpawns: [{ x: -78.72, z: 78.72 }, { x: -76.72, z: 78.72 }, { x: -74.72, z: 78.72 }, { x: -72.72, z: 78.72 }],
      rally: { x: -76.8, z: 76.8 }, retreat: { x: -81.6, z: 81.6 }, facingDegrees: 135, wallSides: { x: -1, z: 1 }, flagPositions: [{ x: -115, z: 117 }, { x: -77, z: 117 }],
      structures: [
        { structure: 'barracks', x: -81, z: 96, barracksSpawns: [{ x: -81, z: 102 }, { x: -79.2, z: 102 }, { x: -77.4, z: 102 }, { x: -75.6, z: 102 }] },
        { structure: 'crafting', x: -96, z: 81 }, { structure: 'goldmine', x: -109, z: 108 }, { structure: 'forest', x: -110, z: 83 }, { structure: 'quarry', x: -83, z: 110 },
      ] },
    { site: 1, base: { x: -96, z: -96, half: 26 }, regimentAnchor: { x: -78.72, z: -78.72 }, heroSpawn: { x: -88.32, z: -88.32 }, troopSpawn: { x: -78.72, z: -78.72 },
      startingTroops: [{ x: -81.22, z: -78.72 }, { x: -79.52, z: -78.72 }, { x: -77.82, z: -78.72 }, { x: -76.12, z: -78.72 }, { x: -81.22, z: -77.02 }, { x: -79.52, z: -77.02 }, { x: -77.82, z: -77.02 }, { x: -76.12, z: -77.02 }],
      productionSpawns: [{ x: -82.32, z: -78.72 }, { x: -80.52, z: -78.72 }, { x: -78.72, z: -78.72 }, { x: -76.92, z: -78.72 }, { x: -75.12, z: -78.72 }, { x: -82.32, z: -76.92 }, { x: -80.52, z: -76.92 }, { x: -78.72, z: -76.92 }, { x: -76.92, z: -76.92 }, { x: -75.12, z: -76.92 }],
      debugSpawns: [{ x: -78.72, z: -78.72 }, { x: -76.72, z: -78.72 }, { x: -74.72, z: -78.72 }, { x: -72.72, z: -78.72 }],
      rally: { x: -76.8, z: -76.8 }, retreat: { x: -81.6, z: -81.6 }, facingDegrees: 45, wallSides: { x: -1, z: -1 }, flagPositions: [{ x: -115, z: -117 }, { x: -77, z: -117 }],
      structures: [
        { structure: 'barracks', x: -81, z: -96, barracksSpawns: [{ x: -81, z: -90 }, { x: -79.2, z: -90 }, { x: -77.4, z: -90 }, { x: -75.6, z: -90 }] },
        { structure: 'crafting', x: -96, z: -81 }, { structure: 'goldmine', x: -109, z: -108 }, { structure: 'forest', x: -110, z: -83 }, { structure: 'quarry', x: -83, z: -110 },
      ] },
    { site: 2, base: { x: 96, z: -96, half: 26 }, regimentAnchor: { x: 78.72, z: -78.72 }, heroSpawn: { x: 88.32, z: -88.32 }, troopSpawn: { x: 78.72, z: -78.72 },
      startingTroops: [{ x: 76.22, z: -78.72 }, { x: 77.92, z: -78.72 }, { x: 79.62, z: -78.72 }, { x: 81.32, z: -78.72 }, { x: 76.22, z: -77.02 }, { x: 77.92, z: -77.02 }, { x: 79.62, z: -77.02 }, { x: 81.32, z: -77.02 }],
      productionSpawns: [{ x: 75.12, z: -78.72 }, { x: 76.92, z: -78.72 }, { x: 78.72, z: -78.72 }, { x: 80.52, z: -78.72 }, { x: 82.32, z: -78.72 }, { x: 75.12, z: -76.92 }, { x: 76.92, z: -76.92 }, { x: 78.72, z: -76.92 }, { x: 80.52, z: -76.92 }, { x: 82.32, z: -76.92 }],
      debugSpawns: [{ x: 78.72, z: -78.72 }, { x: 80.72, z: -78.72 }, { x: 82.72, z: -78.72 }, { x: 84.72, z: -78.72 }],
      rally: { x: 76.8, z: -76.8 }, retreat: { x: 81.6, z: -81.6 }, facingDegrees: -45, wallSides: { x: 1, z: -1 }, flagPositions: [{ x: 77, z: -117 }, { x: 115, z: -117 }],
      structures: [
        { structure: 'barracks', x: 81, z: -96, barracksSpawns: [{ x: 81, z: -90 }, { x: 82.8, z: -90 }, { x: 84.6, z: -90 }, { x: 86.4, z: -90 }] },
        { structure: 'crafting', x: 96, z: -81 }, { structure: 'goldmine', x: 109, z: -108 }, { structure: 'forest', x: 110, z: -83 }, { structure: 'quarry', x: 83, z: -110 },
      ] },
    { site: 3, base: { x: 96, z: 96, half: 26 }, regimentAnchor: { x: 78.72, z: 78.72 }, heroSpawn: { x: 88.32, z: 88.32 }, troopSpawn: { x: 78.72, z: 78.72 },
      startingTroops: [{ x: 76.22, z: 78.72 }, { x: 77.92, z: 78.72 }, { x: 79.62, z: 78.72 }, { x: 81.32, z: 78.72 }, { x: 76.22, z: 80.42 }, { x: 77.92, z: 80.42 }, { x: 79.62, z: 80.42 }, { x: 81.32, z: 80.42 }],
      productionSpawns: [{ x: 75.12, z: 78.72 }, { x: 76.92, z: 78.72 }, { x: 78.72, z: 78.72 }, { x: 80.52, z: 78.72 }, { x: 82.32, z: 78.72 }, { x: 75.12, z: 80.52 }, { x: 76.92, z: 80.52 }, { x: 78.72, z: 80.52 }, { x: 80.52, z: 80.52 }, { x: 82.32, z: 80.52 }],
      debugSpawns: [{ x: 78.72, z: 78.72 }, { x: 80.72, z: 78.72 }, { x: 82.72, z: 78.72 }, { x: 84.72, z: 78.72 }],
      rally: { x: 76.8, z: 76.8 }, retreat: { x: 81.6, z: 81.6 }, facingDegrees: -135, wallSides: { x: 1, z: 1 }, flagPositions: [{ x: 77, z: 117 }, { x: 115, z: 117 }],
      structures: [
        { structure: 'barracks', x: 81, z: 96, barracksSpawns: [{ x: 81, z: 102 }, { x: 82.8, z: 102 }, { x: 84.6, z: 102 }, { x: 86.4, z: 102 }] },
        { structure: 'crafting', x: 96, z: 81 }, { structure: 'goldmine', x: 109, z: 108 }, { structure: 'forest', x: 110, z: 83 }, { structure: 'quarry', x: 83, z: 110 },
      ] },
  ],
  merchant: { x: -34, z: -12, radius: 10 },
  boss: { x: 0, z: 0, radius: 20 },
  labels: { merchant: { x: -34, z: -5.2 }, boss: { x: 0, z: 23 }, villages: [{ x: -96, z: 107 }, { x: -96, z: -85 }, { x: 96, z: -85 }, { x: 96, z: 107 }] },
  dressing: [
    { x: -112, z: 112 }, { x: -112, z: -112 }, { x: 112, z: -112 }, { x: 112, z: 112 },
    { x: -55, z: 55 }, { x: -55, z: -55 }, { x: 55, z: -55 }, { x: 55, z: 55 },
    { x: -42, z: 35 }, { x: 42, z: 35 }, { x: -42, z: -35 }, { x: 42, z: -35 },
  ],
  ravines: [], obstacles: [],
  minimap: {
    arena: { x: -50, z: -50, width: 50, height: 50 },
    territoryRects: [
      { territory: 0, xOffset: -26, zOffset: -26, width: 26, height: 26 },
      { territory: 1, xOffset: -26, zOffset: -26, width: 26, height: 26 },
      { territory: 2, xOffset: -26, zOffset: -26, width: 26, height: 26 },
      { territory: 3, xOffset: -26, zOffset: -26, width: 26, height: 26 },
    ],
    lanes: [{ from: { x: 20, z: 20 }, to: { x: 140, z: 140 } }, { from: { x: 140, z: 20 }, to: { x: 20, z: 140 } }],
    laneWidth: 7, capturedTerritoryHalf: 15,
  },
  cartoon: { nearLaneMargin: 17 / Math.SQRT2, tuftLaneMargin: 7 / Math.SQRT2 },
};

/** Registry entries are runtime-frozen; this public shape matches BALANCES. */
export const MAPS: Record<string, MapDefinition> = { default: deepFreeze(defaultMap) };

export function registerMap(name: string, map: MapDefinition): () => void {
  if (!name.trim() || name === 'default' || Object.hasOwn(MAPS, name)) throw new Error(`Map name is unavailable: ${name}`);
  const entry = deepFreeze(cloneDefinition(map));
  const problems = validateMap(entry);
  if (problems.length) throw new Error(`Map ${name} is not playable:\n- ${problems.join('\n- ')}`);
  MAPS[name] = entry;
  return () => { if (MAPS[name] === entry) delete MAPS[name]; };
}

export function mapAtmosphere(map: MapDefinition): Atmosphere { return { ...DEFAULT_ATMOSPHERE, ...map.atmosphere }; }

export function cloneMap(map: MapDefinition): MapDefinition { return cloneDefinition(map); }

export function mapTerritory(map: MapDefinition, site: number): MapTerritory {
  const territory = map.territories.find(entry => entry.site === site);
  if (!territory) throw new Error(`Map has no territory ${site}`);
  return territory;
}

export function mapGate(map: MapDefinition, site: number): MapGate {
  const gate = map.gates.find(entry => entry.territory === site);
  if (!gate) throw new Error(`Map has no gate for territory ${site}`);
  return gate;
}

export function mapLane(map: MapDefinition, site: number): MapLane {
  const lane = map.lanes.find(entry => entry.territory === site);
  if (!lane) throw new Error(`Map has no lane for territory ${site}`);
  return lane;
}
