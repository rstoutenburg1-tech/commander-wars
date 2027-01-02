import { connectedOnMap, deepFreeze, walkableGround, type Point } from '../core';
import { unitDefinition } from '../units';
import { STRUCTURES } from '../structures';
import { checkFortifications, checkTradingPost, checkWater, MIN_CROSSING_WIDTH } from './map-validation';
import { cloneMap, MAPS, type MapDefinition, type MapTerritory } from './maps';
import { terrainGrid, terrainKindAt, type MapTerrain } from './terrain';

/**
 * Importing an authored Map (ADR 0012, #163): a file written from an Unreal level is read, its Terrain kinds and walk grid
 * are derived from the height and water rasters (terrain.ts), and it is checked. Refusals stop the import; warnings are
 * the checks a coded Map refuses but an authored one only reports. There is no symmetry or fairness check.
 */
export const AUTHORED_MAP_FORMAT_VERSION = 2;

/** A Terrain cell, by column and row on the Map's Terrain grid (the cell at column c, row r covers x = -half + c * cell). */
export interface MapCell { column: number; row: number }
/** One line of the import's list: what and where it is, in words, and the Terrain cells it concerns. */
export interface ImportProblem { message: string; cells: MapCell[] }
export interface ImportResult {
  ok: boolean;
  name?: string;
  /** The Map with its defaults filled in; set only when the file is usable. */
  map?: MapDefinition;
  refusals: ImportProblem[];
  warnings: ImportProblem[];
}

const fmt = (p: Point) => `(${+p.x.toFixed(2)}, ${+p.z.toFixed(2)})`;
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isPoint = (value: unknown): value is Point => typeof value === 'object' && value !== null && isNumber((value as Point).x) && isNumber((value as Point).z);
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const refuse = (message: string): ImportResult => ({ ok: false, refusals: [{ message, cells: [] }], warnings: [] });

/** Largest list of cells printed for one problem. */
export const CELL_LIST_LIMIT = 24;
export function formatProblem(problem: ImportProblem): string {
  if (problem.cells.length === 0) return problem.message;
  const shown = problem.cells.slice(0, CELL_LIST_LIMIT).map(cell => `(${cell.column}, ${cell.row})`).join(' ');
  const more = problem.cells.length > CELL_LIST_LIMIT ? ` and ${problem.cells.length - CELL_LIST_LIMIT} more` : '';
  return `${problem.message}; Terrain cells ${shown}${more}`;
}

function cellOf(map: MapDefinition, p: Point): MapCell | undefined {
  const grid = terrainGrid(map);
  if (!grid) return undefined;
  const column = Math.floor((p.x - grid.min) / grid.cell), row = Math.floor((p.z - grid.min) / grid.cell);
  return column < 0 || row < 0 || column >= grid.columns || row >= grid.rows ? undefined : { column, row };
}
/** The Terrain cells under a rectangle (centre and half sizes) that block movement, plus the cell holding its centre. */
function blockedCellsUnder(map: MapDefinition, p: Point, halfWidth: number, halfDepth: number): MapCell[] {
  const grid = terrainGrid(map);
  if (!grid) return [];
  const out: MapCell[] = [], centre = cellOf(map, p);
  const c0 = Math.max(0, Math.floor((p.x - halfWidth - grid.min) / grid.cell)), c1 = Math.min(grid.columns - 1, Math.floor((p.x + halfWidth - grid.min) / grid.cell));
  const r0 = Math.max(0, Math.floor((p.z - halfDepth - grid.min) / grid.cell)), r1 = Math.min(grid.rows - 1, Math.floor((p.z + halfDepth - grid.min) / grid.cell));
  for (let row = r0; row <= r1; row++) for (let column = c0; column <= c1; column++) {
    const kind = grid.kinds[row * grid.columns + column];
    if (kind === 1 || kind === 2 || centre && centre.column === column && centre.row === row) out.push({ column, row });
  }
  return out;
}

const KIND_TEXT: Record<string, string> = { cliff: 'a cliff (too steep)', deepWater: 'deep water' };

/** Checks a usable authored Map. Pure: the Map is not registered. */
export function checkAuthoredMap(map: MapDefinition): { refusals: ImportProblem[]; warnings: ImportProblem[] } {
  const refusals: ImportProblem[] = [], warnings: ImportProblem[] = [];
  const onGround = (what: string, p: Point, halfWidth = 0, halfDepth = 0) => {
    if (walkableGround(p, map)) return true;
    const kind = terrainKindAt(map, p.x, p.z);
    const why = Math.abs(p.x) > map.size.half || Math.abs(p.z) > map.size.half ? 'outside the Map' : KIND_TEXT[kind] ?? 'blocked ground (an obstacle, a ravine or a wall)';
    refusals.push({ message: `${what} at ${fmt(p)} is on ${why}`, cells: blockedCellsUnder(map, p, halfWidth, halfDepth) });
    return false;
  };
  const gateOk = new Set<number>();
  for (const gate of map.gates) if (onGround(`Gate of Territory ${gate.territory}`, gate)) gateOk.add(gate.territory);
  const keepOk = new Map<number, boolean>();
  for (const t of map.territories) {
    const who = `of Territory ${t.site}`;
    const keep = unitDefinition('base').footprint;
    keepOk.set(t.site, onGround(`Keep ${who}`, t.base, keep?.halfWidth ?? 0, keep?.halfDepth ?? 0));
    t.structures.forEach((site, i) => {
      const footprint = STRUCTURES[site.structure].footprint;
      onGround(`Structure Site ${i} (${site.structure}) ${who}`, site, footprint.halfWidth, footprint.halfDepth);
      site.barracksSpawns?.forEach((p, j) => onGround(`Barracks spawn ${j} of Structure Site ${i} ${who}`, p));
    });
    onGround(`Hero spawn ${who}`, t.heroSpawn); onGround(`Troop spawn ${who}`, t.troopSpawn); onGround(`Regiment anchor ${who}`, t.regimentAnchor);
    onGround(`Muster point ${who}`, t.rally); onGround(`Retreat point ${who}`, t.retreat);
    t.startingTroops.forEach((p, i) => onGround(`Starting troop ${i} ${who}`, p));
    t.productionSpawns.forEach((p, i) => onGround(`Production spawn ${i} ${who}`, p));
  }
  const bossOk = onGround('Boss', map.boss);
  onGround('Merchant', map.merchant);
  if (map.kingdomMerchant) onGround('Kingdom merchant', map.kingdomMerchant);
  if (refusals.length) return { refusals, warnings };

  // Reachability. Gates count as open (the static grid holds no Gate); walls, towers and obstacles block.
  const cellList = (...points: Point[]) => points.map(p => cellOf(map, p)).filter((cell): cell is MapCell => !!cell);
  const bases = map.territories.filter(t => keepOk.get(t.site));
  for (let i = 0; i < bases.length; i++) for (let j = i + 1; j < bases.length; j++) {
    const a = bases[i], b = bases[j];
    if (!connectedOnMap(a.base, b.base, map)) refusals.push({ message: `The base of Territory ${a.site} at ${fmt(a.base)} cannot reach the base of Territory ${b.site} at ${fmt(b.base)}: no walkable ground connects them`, cells: cellList(a.base, b.base) });
  }
  if (bossOk) for (const t of bases) {
    if (!connectedOnMap(t.base, map.boss, map)) refusals.push({ message: `The base of Territory ${t.site} at ${fmt(t.base)} cannot reach the Map centre (the boss) at ${fmt(map.boss)}: no walkable ground connects them`, cells: cellList(t.base, map.boss) });
  }
  const own = (t: MapDefinition['territories'][number]): [string, Point][] => [['Hero spawn', t.heroSpawn], ['Troop spawn', t.troopSpawn], ['Muster point', t.rally], ['Retreat point', t.retreat], ['Regiment anchor', t.regimentAnchor],
    ...t.startingTroops.map((p, i): [string, Point] => [`Starting troop ${i}`, p]), ...t.productionSpawns.map((p, i): [string, Point] => [`Production spawn ${i}`, p]),
    ...t.structures.flatMap((site, i): [string, Point][] => [[`Structure Site ${i} (${site.structure})`, site], ...(site.barracksSpawns ?? []).map((p, j): [string, Point] => [`Barracks spawn ${j} of Structure Site ${i}`, p])])];
  for (const t of bases) for (const [what, p] of own(t)) {
    if (!connectedOnMap(p, t.base, map)) refusals.push({ message: `${what} of Territory ${t.site} at ${fmt(p)} cannot reach its own Keep at ${fmt(t.base)}: no walkable ground connects them`, cells: cellList(p, t.base) });
  }
  // A Map that says nothing of Kingdom's trading post is as it was: nothing to check.
  if (map.kingdomMerchant || map.kingdomFenceOpenings || map.kingdomYard) for (const { message, at } of checkTradingPost(map)) refusals.push({ message, cells: cellList(...at) });

  // Warnings: what a coded Map refuses.
  const lines: string[] = [];
  checkFortifications(map, lines);
  checkWater(map, lines);
  for (const line of lines) warnings.push({ message: line, cells: [] });
  for (const kind of ['fords', 'bridges'] as const) (map.terrain?.[kind] ?? []).forEach((shape, i) => {
    if ('path' in shape && shape.width < MIN_CROSSING_WIDTH) warnings.push({ message: `The ${kind === 'fords' ? 'ford' : 'bridge'} ${i} at ${fmt(shape.path[0])} is ${shape.width} m wide, narrower than the ${MIN_CROSSING_WIDTH} m a regiment column needs`, cells: [] });
  });
  return { refusals, warnings };
}

const POINT_FIELDS = ['base', 'regimentAnchor', 'heroSpawn', 'troopSpawn', 'rally', 'retreat'] as const;
const POINT_LISTS = ['startingTroops', 'productionSpawns', 'debugSpawns', 'flagPositions'] as const;

/** Reads the `map` of an authored file into a full MapDefinition, filling what an authored file may leave out. Returns the refusals when it cannot. */
function readMap(raw: Record<string, unknown>, atmosphere: unknown): { map?: MapDefinition; problems: string[] } {
  const problems: string[] = [];
  const half = (raw.size as { half?: unknown } | undefined)?.half;
  if (!isNumber(half) || half <= 0) problems.push('map.size.half must be a positive number');
  if (!Array.isArray(raw.territories) || raw.territories.length === 0) problems.push('map.territories must list at least one Territory');
  if (!Array.isArray(raw.gates)) problems.push('map.gates must be a list');
  if (!isPoint(raw.boss) || !isNumber((raw.boss as { radius?: unknown }).radius)) problems.push('map.boss needs x, z and radius');
  if (!isPoint(raw.merchant) || !isNumber((raw.merchant as { radius?: unknown }).radius)) problems.push('map.merchant needs x, z and radius');
  if (raw.kingdomMerchant !== undefined && !isPoint(raw.kingdomMerchant)) problems.push('map.kingdomMerchant needs x and z');
  if (raw.kingdomFenceOpenings !== undefined && !(Array.isArray(raw.kingdomFenceOpenings) && raw.kingdomFenceOpenings.every(isPoint))) problems.push('map.kingdomFenceOpenings must be a list of points');
  if (raw.kingdomYard !== undefined) {
    const yard = raw.kingdomYard, list = (value: unknown) => Array.isArray(value) && value.every(isPoint);
    if (!isRecord(yard) || !list(yard.outline) || !list(yard.gates) || !list(yard.path) || !isPoint(yard.sellingSpot)) problems.push('map.kingdomYard needs outline, gates and path as lists of points, and sellingSpot as a point');
    else if (raw.kingdomFenceOpenings !== undefined) problems.push('map.kingdomYard and map.kingdomFenceOpenings cannot stand together: the trading post has a yard with gates or a round fence with openings');
  }
  if (isRecord(raw.merchant) && raw.merchant.yard !== undefined) problems.push('map.merchant has a yard: the yard of the Kingdom trading post is map.kingdomYard');
  const terrain = raw.terrain as Record<string, unknown> | undefined;
  if (!isRecord(terrain)) problems.push('map.terrain is missing: an authored Map is its height and water rasters');
  else {
    if (!isNumber(terrain.cell) || terrain.cell <= 0) problems.push('map.terrain.cell must be a positive number');
    else if (isNumber(half) && half > 0) {
      const expected = (Math.max(1, Math.ceil(half * 2 / terrain.cell)) + 1) ** 2;
      for (const field of ['heights', 'waterSurface'] as const) {
        const raster = terrain[field];
        if (!Array.isArray(raster) || raster.length !== expected) problems.push(`map.terrain.${field} has ${Array.isArray(raster) ? raster.length : 'no'} entries; a Map of half ${half} m and cell ${terrain.cell} m needs ${expected} (one per corner)`);
        else if (!raster.every(value => field === 'waterSurface' ? value === null || isNumber(value) : isNumber(value))) problems.push(`map.terrain.${field} must hold only ${field === 'waterSurface' ? 'numbers and null' : 'numbers'}`);
      }
    }
    for (const field of ['cliffs', 'deepWater']) if (Array.isArray(terrain[field]) && (terrain[field] as unknown[]).length) problems.push(`map.terrain.${field} is not allowed in an authored Map: cliffs and deep water come from the rasters`);
  }
  if (problems.length) return { problems };
  const territories: MapTerritory[] = [];
  (raw.territories as Record<string, unknown>[]).forEach((entry, index) => {
    const site = isRecord(entry) && isNumber(entry.site) ? entry.site : index, who = `Territory ${site}`;
    if (!isRecord(entry)) { problems.push(`${who} is not an object`); return; }
    for (const field of POINT_FIELDS) if (!isPoint(entry[field])) problems.push(`${who} has no ${field === 'base' ? 'Keep point (base)' : field === 'rally' ? 'muster point (rally)' : field === 'retreat' ? 'retreat point' : field}`);
    if (isPoint(entry.base) && !isNumber((entry.base as { half?: unknown }).half)) problems.push(`${who} base needs a half size`);
    for (const field of POINT_LISTS) if (entry[field] !== undefined && !(Array.isArray(entry[field]) && (entry[field] as unknown[]).every(isPoint))) problems.push(`${who} ${field} must be a list of points`);
    const structures = entry.structures ?? [];
    if (!Array.isArray(structures)) problems.push(`${who} structures must be a list`);
    else structures.forEach((site2, i) => {
      if (!isRecord(site2) || !isPoint(site2) || typeof site2.structure !== 'string') problems.push(`${who} Structure Site ${i} needs x, z and a structure kind`);
      else if (!Object.hasOwn(STRUCTURES, site2.structure)) problems.push(`${who} Structure Site ${i} has an unknown kind '${site2.structure}'`);
    });
    const base = entry.base as Point & { half: number };
    territories.push({
      site, base, regimentAnchor: entry.regimentAnchor as Point, heroSpawn: entry.heroSpawn as Point, troopSpawn: entry.troopSpawn as Point,
      startingTroops: (entry.startingTroops ?? []) as Point[], productionSpawns: (entry.productionSpawns ?? []) as Point[], debugSpawns: (entry.debugSpawns ?? []) as Point[],
      rally: entry.rally as Point, retreat: entry.retreat as Point, facingDegrees: isNumber(entry.facingDegrees) ? entry.facingDegrees : 0,
      wallSides: (entry.wallSides ?? { x: base && base.x < 0 ? -1 : 1, z: base && base.z < 0 ? -1 : 1 }) as MapTerritory['wallSides'],
      flagPositions: (entry.flagPositions ?? []) as Point[], structures: structures as MapTerritory['structures'],
    });
  });
  const gates = (raw.gates as Record<string, unknown>[]);
  gates.forEach((gate, i) => {
    if (!isRecord(gate) || !isPoint(gate) || !isNumber(gate.territory)) problems.push(`Gate ${i} needs x, z and a territory`);
    else if (gate.lineWidth !== undefined && (!isNumber(gate.lineWidth) || gate.lineWidth <= 0)) problems.push(`Gate of Territory ${gate.territory} has a lineWidth that is not a positive number`);
  });
  for (const t of territories) if (!gates.some(gate => isRecord(gate) && gate.territory === t.site)) problems.push(`Territory ${t.site} has no Gate`);
  if (problems.length) return { problems };
  const sizeHalf = half as number, size = sizeHalf;
  const t = terrain as Record<string, unknown>;
  const map: MapDefinition = {
    source: 'authored',
    ...(isRecord(atmosphere) ? { atmosphere: atmosphere as unknown as MapDefinition['atmosphere'] } : isRecord(raw.atmosphere) ? { atmosphere: raw.atmosphere as unknown as MapDefinition['atmosphere'] } : {}),
    terrain: {
      cell: t.cell as number, heights: t.heights as number[], waterSurface: t.waterSurface as (number | null)[],
      fords: (t.fords ?? []) as MapTerrain['fords'], bridges: (t.bridges ?? []) as MapTerrain['bridges'],
      ...(Array.isArray(t.rivers) ? { rivers: t.rivers as MapTerrain['rivers'] } : {}), ...(Array.isArray(t.crossings) ? { crossings: t.crossings as MapTerrain['crossings'] } : {}),
      ...(isRecord(t.limits) ? { limits: t.limits as MapTerrain['limits'] } : {}),
    },
    ...(Array.isArray(raw.fortifications) ? { fortifications: raw.fortifications as MapDefinition['fortifications'] } : {}),
    size: { half: size },
    arena: isRecord(raw.arena) && isPoint(raw.arena) && isNumber(raw.arena.half) ? raw.arena as unknown as MapDefinition['arena'] : { x: (raw.boss as Point).x, z: (raw.boss as Point).z, half: (raw.boss as { radius: number }).radius },
    lanes: [],
    gates: gates as unknown as MapDefinition['gates'],
    territories,
    merchant: raw.merchant as MapDefinition['merchant'],
    ...(raw.kingdomMerchant ? { kingdomMerchant: raw.kingdomMerchant as Point } : {}), ...(raw.kingdomFenceOpenings ? { kingdomFenceOpenings: raw.kingdomFenceOpenings as Point[] } : {}), ...(raw.kingdomYard ? { kingdomYard: raw.kingdomYard as unknown as MapDefinition['kingdomYard'] } : {}),
    boss: raw.boss as MapDefinition['boss'],
    labels: isRecord(raw.labels) ? raw.labels as unknown as MapDefinition['labels'] : { merchant: raw.merchant as Point, boss: raw.boss as Point, villages: [] },
    dressing: Array.isArray(raw.dressing) ? raw.dressing as Point[] : [],
    ravines: Array.isArray(raw.ravines) ? raw.ravines as Point[][] : [],
    obstacles: Array.isArray(raw.obstacles) ? raw.obstacles as Point[][] : [],
    minimap: isRecord(raw.minimap) ? raw.minimap as unknown as MapDefinition['minimap'] : {
      arena: { x: -sizeHalf / 5, z: -sizeHalf / 5, width: sizeHalf / 5, height: sizeHalf / 5 }, territoryRects: territories.map(entry => ({ territory: entry.site, xOffset: -entry.base.half, zOffset: -entry.base.half, width: entry.base.half, height: entry.base.half })),
      lanes: [], laneWidth: 7, capturedTerritoryHalf: 15,
    },
    cartoon: isRecord(raw.cartoon) ? raw.cartoon as unknown as MapDefinition['cartoon'] : { nearLaneMargin: 0, tuftLaneMargin: 0 },
  };
  return { map, problems };
}

/**
 * Reads an authored Map file (already parsed JSON) and checks it. Does not register the Map.
 * `taken` is called with the name to say whether another Map has it (default: the registry).
 */
export function importAuthoredMap(file: unknown, taken: (name: string) => boolean = name => Object.hasOwn(MAPS, name)): ImportResult {
  try {
    if (!isRecord(file)) return refuse('The file is not a Map file: expected a JSON object');
    if (file.formatVersion !== AUTHORED_MAP_FORMAT_VERSION) {
      return refuse(`Map file format version ${isNumber(file.formatVersion) ? file.formatVersion : JSON.stringify(file.formatVersion ?? null)} is not known: this reader reads version ${AUTHORED_MAP_FORMAT_VERSION} (authored Maps). Publish the Map again with a current exporter`);
    }
    if (file.source !== 'authored') return refuse(`Map file source is ${JSON.stringify(file.source ?? null)}; only an authored Map (source "authored") can be imported`);
    const name = file.name;
    if (typeof name !== 'string' || !/^[\w.-]+$/.test(name) || name.includes('..')) return refuse('The Map needs a name of letters, digits, dots, dashes and underscores');
    if (name === 'default' || taken(name)) return refuse(`Map name '${name}' is taken: an authored Map may not be named default or take the name of another Map`);
    if (!isRecord(file.map)) return refuse('The file has no map');
    const read = readMap(file.map, file.atmosphere);
    if (!read.map || read.problems.length) return { ok: false, name, refusals: read.problems.map(message => ({ message, cells: [] })), warnings: [] };
    const { refusals, warnings } = checkAuthoredMap(read.map);
    return { ok: refusals.length === 0, name, map: refusals.length ? undefined : read.map, refusals, warnings };
  } catch (error) {
    return refuse(`The file could not be read as a Map: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Puts an imported authored Map in the registry beside the coded ones. Returns the function that removes it. */
export function registerAuthoredMap(name: string, map: MapDefinition): () => void {
  if (!name.trim() || name === 'default' || Object.hasOwn(MAPS, name)) throw new Error(`Map name is unavailable: ${name}`);
  const entry = deepFreeze({ ...cloneMap(map), source: 'authored' as const });
  MAPS[name] = entry;
  return () => { if (MAPS[name] === entry) delete MAPS[name]; };
}
