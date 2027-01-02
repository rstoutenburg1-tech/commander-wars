import type { StructureId } from '../structures';
import { gateOpeningHalf } from './gate-walls';
import type { MapTerrain } from './terrain';
import { validateMap } from './map-validation';
import { buildDefaultTerrain } from './default-terrain';
import { buildDefaultFortifications } from './default-fortifications';
import type { MerchantGround, MerchantYard } from './merchant-yard';
import { cloneDefinition, deepFreeze, type Gate, type Point } from '../core';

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
export interface MapGate extends Point {
  territory: number; facingDegrees: number;
  /** Authored Maps (ADR 0012): the full width in metres of this Gate's gate line. A coded Map leaves it out and the lane's width is used. */
  lineWidth?: number;
}
/** The full width of a gate line when a Gate does not say (an authored Map's Gate marker default). */
export const DEFAULT_GATE_LINE_WIDTH = 60;
export type Biome = 'temperate' | 'highland' | 'arid' | 'snow';
export type TimeOfDay = 'dawn' | 'day' | 'dusk' | 'night';
export type Weather = 'clear' | 'fog' | 'rain' | 'snow';
/** Presentation-only data for clients (lighting, sky, foliage, weather). The simulation never reads it. */
export interface Atmosphere { biome: Biome; timeOfDay: TimeOfDay; weather: Weather }
export const DEFAULT_ATMOSPHERE: Readonly<Atmosphere> = Object.freeze({ biome: 'temperate', timeOfDay: 'day', weather: 'clear' });

/**
 * Fortification lines of one Territory. Clients draw walls and towers from it, and the rules block the ground they stand
 * on (ADR 0004; see gate-walls.ts).
 * Points are on the ground, in metres.
 * - baseWall: an open polyline along the base square's edge that leaves the lane's mouth open (the gap between
 *   its two ends is the lane's full width where the lane crosses the square's edge). The wall stands on the line and
 *   BASE_WALL_THICKNESS outward of it, away from the base.
 * - baseTowers: the wall's corners and the two ends of the gap; each blocks BASE_TOWER_RADIUS round its point.
 * - gateWall: two polylines, one each side of the Gate, each from an end of the Gate's 10 m body across the lane
 *   to the foot of its bluff; the last point lies inside the cliff shape. The ground within 1 m of each line (a 2 m
 *   wall) is blocked, whether the Gate is closed, open or destroyed; the gap between the two first points is the
 *   Gate's opening, the only way through the gate line.
 * validateMap rejects a gate wall that leaves a walkable gap to the Gate
 * or to rock, or an opening narrower than MIN_GATE_OPENING.
 */
export interface MapFortification { territory: number; baseWall: Point[]; baseTowers: Point[]; gateWall: Point[][] }

export interface MapDefinition {
  /** 'authored' for a Map imported from an Unreal level (ADR 0012): it has no lanes and its playable ground is its walkable ground. Absent means coded. */
  source?: 'coded' | 'authored';
  /** Optional fortification lines, one per Territory; the walls and towers block movement. See MapFortification. */
  fortifications?: MapFortification[];
  /** Optional; see mapAtmosphere for the default. */
  atmosphere?: Atmosphere;
  /** Optional Terrain: height field plus cliffs, deep water, fords and bridges. See MapTerrain. */
  terrain?: MapTerrain;
  size: { half: number };
  arena: Point & { half: number };
  lanes: MapLane[];
  gates: MapGate[];
  territories: MapTerritory[];
  merchant: MerchantGround;
  /** Where the merchant stands in a Kingdom match when that is not at `merchant`: a coded Map's boss is not there then. The radius is Balance `kingdom.trade.safeRadius`. */
  kingdomMerchant?: Point;
  /** The middles of the openings in the fence round Kingdom's trading post, on its rim (docs/trading-post-fence.md). Absent means one toward each start. */
  kingdomFenceOpenings?: Point[];
  /** A fenced yard with gates and a Caravan path for Kingdom's trading post, in place of its round safe area and that one's openings. `kingdomMerchant` is where the building stands in it. */
  kingdomYard?: MerchantYard;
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

/**
 * The default Map, in metres: 625 m across, 2.5 times the original. Layout numbers are the original
 * ones scaled by 2.5 about the centre; spacing between soldiers (spawn rows and columns) is not scaled.
 * Its Terrain is built by default-terrain.ts.
 */
const defaultMap: MapDefinition = {
  atmosphere: { biome: 'temperate', timeOfDay: 'dusk', weather: 'fog' },
  terrain: buildDefaultTerrain(),
  fortifications: buildDefaultFortifications(),
  size: { half: 312.5 },
  arena: { x: 0, z: 0, half: 125 },
  lanes: [
    { territory: 0, from: { x: -240, z: 240 }, to: { x: 0, z: 0 }, width: 60 },
    { territory: 1, from: { x: -240, z: -240 }, to: { x: 0, z: 0 }, width: 60 },
    { territory: 2, from: { x: 240, z: -240 }, to: { x: 0, z: 0 }, width: 60 },
    { territory: 3, from: { x: 240, z: 240 }, to: { x: 0, z: 0 }, width: 60 },
  ],
  gates: [
    { territory: 0, x: -153.6, z: 153.6, facingDegrees: -45 },
    { territory: 1, x: -153.6, z: -153.6, facingDegrees: -135 },
    { territory: 2, x: 153.6, z: -153.6, facingDegrees: 135 },
    { territory: 3, x: 153.6, z: 153.6, facingDegrees: 45 },
  ],
  territories: [
    { site: 0, base: { x: -240, z: 240, half: 65 }, regimentAnchor: { x: -196.8, z: 196.8 }, heroSpawn: { x: -220.8, z: 220.8 }, troopSpawn: { x: -196.8, z: 196.8 },
      startingTroops: [{ x: -199.3, z: 196.8 }, { x: -197.6, z: 196.8 }, { x: -195.9, z: 196.8 }, { x: -194.2, z: 196.8 }, { x: -199.3, z: 198.5 }, { x: -197.6, z: 198.5 }, { x: -195.9, z: 198.5 }, { x: -194.2, z: 198.5 }],
      productionSpawns: [{ x: -200.4, z: 196.8 }, { x: -198.6, z: 196.8 }, { x: -196.8, z: 196.8 }, { x: -195, z: 196.8 }, { x: -193.2, z: 196.8 }, { x: -200.4, z: 198.6 }, { x: -198.6, z: 198.6 }, { x: -196.8, z: 198.6 }, { x: -195, z: 198.6 }, { x: -193.2, z: 198.6 }],
      debugSpawns: [{ x: -196.8, z: 196.8 }, { x: -194.8, z: 196.8 }, { x: -192.8, z: 196.8 }, { x: -190.8, z: 196.8 }],
      rally: { x: -192, z: 192 }, retreat: { x: -204, z: 204 }, facingDegrees: 135, wallSides: { x: -1, z: 1 }, flagPositions: [{ x: -287.5, z: 292.5 }, { x: -192.5, z: 292.5 }],
      structures: [
        { structure: 'barracks', x: -202.5, z: 240, barracksSpawns: [{ x: -202.5, z: 255 }, { x: -200.7, z: 255 }, { x: -198.9, z: 255 }, { x: -197.1, z: 255 }] },
        { structure: 'crafting', x: -240, z: 202.5 },
        { structure: 'goldmine', x: -147, z: 228 },
        { structure: 'forest', x: -268, z: 135 },
        { structure: 'quarry', x: -135, z: 268 },
      ] },
    { site: 1, base: { x: -240, z: -240, half: 65 }, regimentAnchor: { x: -196.8, z: -196.8 }, heroSpawn: { x: -220.8, z: -220.8 }, troopSpawn: { x: -196.8, z: -196.8 },
      startingTroops: [{ x: -199.3, z: -196.8 }, { x: -197.6, z: -196.8 }, { x: -195.9, z: -196.8 }, { x: -194.2, z: -196.8 }, { x: -199.3, z: -195.1 }, { x: -197.6, z: -195.1 }, { x: -195.9, z: -195.1 }, { x: -194.2, z: -195.1 }],
      productionSpawns: [{ x: -200.4, z: -196.8 }, { x: -198.6, z: -196.8 }, { x: -196.8, z: -196.8 }, { x: -195, z: -196.8 }, { x: -193.2, z: -196.8 }, { x: -200.4, z: -195 }, { x: -198.6, z: -195 }, { x: -196.8, z: -195 }, { x: -195, z: -195 }, { x: -193.2, z: -195 }],
      debugSpawns: [{ x: -196.8, z: -196.8 }, { x: -194.8, z: -196.8 }, { x: -192.8, z: -196.8 }, { x: -190.8, z: -196.8 }],
      rally: { x: -192, z: -192 }, retreat: { x: -204, z: -204 }, facingDegrees: 45, wallSides: { x: -1, z: -1 }, flagPositions: [{ x: -287.5, z: -292.5 }, { x: -192.5, z: -292.5 }],
      structures: [
        { structure: 'barracks', x: -202.5, z: -240, barracksSpawns: [{ x: -202.5, z: -225 }, { x: -200.7, z: -225 }, { x: -198.9, z: -225 }, { x: -197.1, z: -225 }] },
        { structure: 'crafting', x: -240, z: -202.5 },
        { structure: 'goldmine', x: -147, z: -228 },
        { structure: 'forest', x: -268, z: -135 },
        { structure: 'quarry', x: -135, z: -268 },
      ] },
    { site: 2, base: { x: 240, z: -240, half: 65 }, regimentAnchor: { x: 196.8, z: -196.8 }, heroSpawn: { x: 220.8, z: -220.8 }, troopSpawn: { x: 196.8, z: -196.8 },
      startingTroops: [{ x: 194.3, z: -196.8 }, { x: 196, z: -196.8 }, { x: 197.7, z: -196.8 }, { x: 199.4, z: -196.8 }, { x: 194.3, z: -195.1 }, { x: 196, z: -195.1 }, { x: 197.7, z: -195.1 }, { x: 199.4, z: -195.1 }],
      productionSpawns: [{ x: 193.2, z: -196.8 }, { x: 195, z: -196.8 }, { x: 196.8, z: -196.8 }, { x: 198.6, z: -196.8 }, { x: 200.4, z: -196.8 }, { x: 193.2, z: -195 }, { x: 195, z: -195 }, { x: 196.8, z: -195 }, { x: 198.6, z: -195 }, { x: 200.4, z: -195 }],
      debugSpawns: [{ x: 196.8, z: -196.8 }, { x: 198.8, z: -196.8 }, { x: 200.8, z: -196.8 }, { x: 202.8, z: -196.8 }],
      rally: { x: 192, z: -192 }, retreat: { x: 204, z: -204 }, facingDegrees: -45, wallSides: { x: 1, z: -1 }, flagPositions: [{ x: 192.5, z: -292.5 }, { x: 287.5, z: -292.5 }],
      structures: [
        { structure: 'barracks', x: 202.5, z: -240, barracksSpawns: [{ x: 202.5, z: -225 }, { x: 204.3, z: -225 }, { x: 206.1, z: -225 }, { x: 207.9, z: -225 }] },
        { structure: 'crafting', x: 240, z: -202.5 },
        { structure: 'goldmine', x: 147, z: -228 },
        { structure: 'forest', x: 268, z: -135 },
        { structure: 'quarry', x: 135, z: -268 },
      ] },
    { site: 3, base: { x: 240, z: 240, half: 65 }, regimentAnchor: { x: 196.8, z: 196.8 }, heroSpawn: { x: 220.8, z: 220.8 }, troopSpawn: { x: 196.8, z: 196.8 },
      startingTroops: [{ x: 194.3, z: 196.8 }, { x: 196, z: 196.8 }, { x: 197.7, z: 196.8 }, { x: 199.4, z: 196.8 }, { x: 194.3, z: 198.5 }, { x: 196, z: 198.5 }, { x: 197.7, z: 198.5 }, { x: 199.4, z: 198.5 }],
      productionSpawns: [{ x: 193.2, z: 196.8 }, { x: 195, z: 196.8 }, { x: 196.8, z: 196.8 }, { x: 198.6, z: 196.8 }, { x: 200.4, z: 196.8 }, { x: 193.2, z: 198.6 }, { x: 195, z: 198.6 }, { x: 196.8, z: 198.6 }, { x: 198.6, z: 198.6 }, { x: 200.4, z: 198.6 }],
      debugSpawns: [{ x: 196.8, z: 196.8 }, { x: 198.8, z: 196.8 }, { x: 200.8, z: 196.8 }, { x: 202.8, z: 196.8 }],
      rally: { x: 192, z: 192 }, retreat: { x: 204, z: 204 }, facingDegrees: -135, wallSides: { x: 1, z: 1 }, flagPositions: [{ x: 192.5, z: 292.5 }, { x: 287.5, z: 292.5 }],
      structures: [
        { structure: 'barracks', x: 202.5, z: 240, barracksSpawns: [{ x: 202.5, z: 255 }, { x: 204.3, z: 255 }, { x: 206.1, z: 255 }, { x: 207.9, z: 255 }] },
        { structure: 'crafting', x: 240, z: 202.5 },
        { structure: 'goldmine', x: 147, z: 228 },
        { structure: 'forest', x: 268, z: 135 },
        { structure: 'quarry', x: 135, z: 268 },
      ] },
  ],
  merchant: { x: -85, z: -30, radius: 25 }, kingdomMerchant: { x: 0, z: 0 },
  boss: { x: 0, z: 0, radius: 50 },
  labels: { merchant: { x: -85, z: -13 }, boss: { x: 0, z: 57.5 }, villages: [{ x: -240, z: 267.5 }, { x: -240, z: -212.5 }, { x: 240, z: -212.5 }, { x: 240, z: 267.5 }] },
  dressing: [
    { x: -280, z: 280 }, { x: -280, z: -280 }, { x: 280, z: -280 }, { x: 280, z: 280 },
    { x: -137.5, z: 137.5 }, { x: -137.5, z: -137.5 }, { x: 137.5, z: -137.5 }, { x: 137.5, z: 137.5 },
    { x: -105, z: 87.5 }, { x: 105, z: 87.5 }, { x: -105, z: -87.5 }, { x: 105, z: -87.5 }
  ],
  ravines: [], obstacles: [],
  minimap: {
    // World-unit rectangles are the original ones scaled by 2.5; lane strokes and the captured-Territory frame are canvas pixels.
    arena: { x: -125, z: -125, width: 125, height: 125 },
    territoryRects: [
      { territory: 0, xOffset: -65, zOffset: -65, width: 65, height: 65 },
      { territory: 1, xOffset: -65, zOffset: -65, width: 65, height: 65 },
      { territory: 2, xOffset: -65, zOffset: -65, width: 65, height: 65 },
      { territory: 3, xOffset: -65, zOffset: -65, width: 65, height: 65 },
    ],
    lanes: [{ from: { x: 20, z: 20 }, to: { x: 140, z: 140 } }, { from: { x: 140, z: 20 }, to: { x: 20, z: 140 } }],
    laneWidth: 7, capturedTerritoryHalf: 15,
  },
  cartoon: { nearLaneMargin: 42.5 / Math.SQRT2, tuftLaneMargin: 17.5 / Math.SQRT2 },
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

export function cloneMap(map: MapDefinition): MapDefinition {
  const copy = cloneDefinition(map), heights = copy.terrain?.heights;
  if (heights) {
    // A structured clone's result clones several times slower than an array built by push (V8 keeps it in a
    // slow elements kind), and every World clone carries its Map: rebuild the 63k-sample height array.
    const packed: number[] = [];
    for (let index = 0; index < heights.length; index++) packed.push(heights[index]);
    copy.terrain!.heights = packed;
  }
  return copy;
}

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

/** The full width of the gate line of a Territory's Gate: the Gate's own `lineWidth`, else the lane's width on a coded Map, else the default. Never throws for want of a lane. */
export function gateLineWidth(map: MapDefinition, site: number): number {
  const gate = map.gates.find(entry => entry.territory === site);
  if (gate?.lineWidth !== undefined) return gate.lineWidth;
  return map.lanes.find(entry => entry.territory === site)?.width ?? DEFAULT_GATE_LINE_WIDTH;
}

/**
 * The geometry a Gate of this Map stands with (`Gate` in core). The ground of a gate line is walls and one opening (the gate wall
 * strips, see gate-walls.ts): the walls block the ground, so a closed gate only has to seal the opening. A Map without gate walls
 * has no opening to speak of, and the whole lane is the gate line. The line of sight reaches the whole line. Both reaches that
 * take in the whole line have a 1.5 m margin; the passage `auto` watches has none.
 */
export function gateGeometry(map: MapDefinition, site: number): Pick<Gate, 'x' | 'z' | 'facing' | 'openingHalf' | 'lineHalf' | 'passageHalf'> {
  const gate = mapGate(map, site), half = gateLineWidth(map, site) / 2, opening = gateOpeningHalf(map, site);
  return { x: gate.x, z: gate.z, facing: gate.facingDegrees * Math.PI / 180, openingHalf: opening ?? half + 1.5, lineHalf: half + 1.5, passageHalf: opening ?? half };
}

export function mapLane(map: MapDefinition, site: number): MapLane {
  const lane = map.lanes.find(entry => entry.territory === site);
  if (!lane) throw new Error(`Map has no lane for territory ${site}`);
  return lane;
}
