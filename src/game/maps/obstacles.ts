import { connectedOnMap, type Point } from '../core';
import { STRUCTURES } from '../structures';
import { unitDefinition } from '../units';
import { gateOpeningHalf } from './gate-walls';
import { gateLineWidth, type MapDefinition } from './maps';
import { TRADING_POST_ID } from './merchant-fence';
import { yardKeepouts } from './yard-check';

/** One solid object of the level, in metres on the ground (Map coordinates). */
export type Obstacle = ObstacleShape & ObstacleTier;
type ObstacleShape =
  | { id: string; shape: 'circle'; x: number; z: number; r: number }
  | { id: string; shape: 'box'; x: number; z: number; hx: number; hz: number; yaw?: number };
/**
 * Optional Keep Tier gate (#139). `territory` is the Map's Territory index (the `site` number: `Territory.site` in the
 * World, `gate.site`, `map.territories[i].site`; on the default Map 0 to 3, one per seat). `minTier` (1, 2 or 3): the
 * obstacle is solid only while the Keep Tier of that Territory's current owner is at least this. Absent `minTier`
 * means always solid; `minTier` needs `territory`.
 */
export interface ObstacleTier { territory?: number; minTier?: number }
/** The highest Keep Tier an obstacle can wait for. */
export const MAX_OBSTACLE_MIN_TIER = 3;
/** Whether an obstacle is solid when `tierOf(territory)` is the Keep Tier of that Territory's owner (see territoryKeepTier). */
export function obstacleActive(obstacle: ObstacleTier, tierOf: (territory: number) => number): boolean {
  return obstacle.minTier === undefined || obstacle.territory === undefined || tierOf(obstacle.territory) >= obstacle.minTier;
}
/** `<name>.obstacles.json`: written by the Unreal level build, read by the server and `pnpm map:export`. */
export interface ObstacleFile { version: 1; map: string; obstacles: Obstacle[] }
export const OBSTACLE_FILE_VERSION = 1;
/** A file holds at most this many obstacles; more is refused. */
export const MAX_OBSTACLES = 20000;
/** The clearance asked of spawns and Sites: the widest soldier (the hero) is 1 m in radius. */
export const OBSTACLE_UNIT_RADIUS = 1;
/** How far each side of a Gate's plane the kept-clear passage reaches, in metres. */
export const GATE_PASSAGE_DEPTH = 8;
const CIRCLE_SIDES = 16;

export interface ObstacleProblem { /** Offending obstacle id, absent for a problem with the file as a whole. */ id?: string; message: string }
export interface ObstacleCheck { ok: boolean; problems: ObstacleProblem[]; /** Ids of the offending obstacles, sorted and unique. */ ids: string[] }

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/**
 * Reads a parsed JSON value as an obstacle file for `mapName`. Returns the readable problems when it is not one.
 * Pure: no file access (see server/obstacles.ts for loading).
 */
export function parseObstacleFile(value: unknown, mapName: string): { file?: ObstacleFile; problems: ObstacleProblem[] } {
  const problems: ObstacleProblem[] = [];
  const bad = (message: string, id?: string) => problems.push({ id, message });
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { problems: [{ message: 'The obstacles file must be a JSON object' }] };
  const raw = value as Record<string, unknown>;
  if (raw.version !== OBSTACLE_FILE_VERSION) bad(`Unsupported obstacles file version ${String(raw.version)} (expected ${OBSTACLE_FILE_VERSION})`);
  if (raw.map !== mapName) bad(`The obstacles file is for Map ${JSON.stringify(raw.map)}, not ${JSON.stringify(mapName)}`);
  if (!Array.isArray(raw.obstacles)) { bad('"obstacles" must be an array'); return { problems }; }
  if (raw.obstacles.length > MAX_OBSTACLES) { bad(`The obstacles file holds ${raw.obstacles.length} obstacles; the limit is ${MAX_OBSTACLES}`); return { problems }; }
  const seen = new Set<string>(), obstacles: Obstacle[] = [];
  raw.obstacles.forEach((entry, index) => {
    const item = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
    const id = typeof item.id === 'string' && item.id ? item.id : undefined, label = id ?? `#${index}`;
    if (!id) { bad(`Obstacle ${label} has no id`); return; }
    if (seen.has(id)) { bad(`Duplicate obstacle id ${id}`, id); return; }
    seen.add(id);
    if (!finite(item.x) || !finite(item.z)) { bad(`Obstacle ${id} needs finite x and z`, id); return; }
    const gate: ObstacleTier = {};
    if (item.territory !== undefined) {
      if (!Number.isInteger(item.territory) || (item.territory as number) < 0) { bad(`Obstacle ${id} has a territory that is not a whole number from 0`, id); return; }
      gate.territory = item.territory as number;
    }
    if (item.minTier !== undefined) {
      if (!Number.isInteger(item.minTier) || (item.minTier as number) < 1 || (item.minTier as number) > MAX_OBSTACLE_MIN_TIER) { bad(`Obstacle ${id} needs a minTier of 1, 2 or 3`, id); return; }
      if (gate.territory === undefined) { bad(`Obstacle ${id} has a minTier but no territory`, id); return; }
      gate.minTier = item.minTier as number;
    }
    if (item.shape === 'circle') {
      if (!finite(item.r) || item.r <= 0) { bad(`Obstacle ${id} needs a radius r above 0`, id); return; }
      obstacles.push({ id, shape: 'circle', x: item.x, z: item.z, r: item.r, ...gate });
    } else if (item.shape === 'box') {
      if (!finite(item.hx) || !finite(item.hz) || item.hx <= 0 || item.hz <= 0) { bad(`Obstacle ${id} needs half extents hx and hz above 0`, id); return; }
      if (item.yaw !== undefined && !finite(item.yaw)) { bad(`Obstacle ${id} has a yaw that is not a number`, id); return; }
      obstacles.push({ id, shape: 'box', x: item.x, z: item.z, hx: item.hx, hz: item.hz, yaw: (item.yaw as number | undefined) ?? 0, ...gate });
    } else bad(`Obstacle ${id} has an unknown shape ${JSON.stringify(item.shape)} (use "circle" or "box")`, id);
  });
  return problems.length ? { problems } : { file: { version: OBSTACLE_FILE_VERSION, map: mapName, obstacles }, problems };
}

/**
 * The ground an obstacle blocks, as a polygon (the form Map `obstacles` take). A circle is a 16-sided polygon that
 * circumscribes it, so the polygon never covers less than the object. A box is rotated by `yaw` radians: its local +x
 * axis points to (cos yaw, sin yaw) in (x, z), its local +z axis to (-sin yaw, cos yaw).
 */
export function obstaclePolygon(obstacle: Obstacle): Point[] {
  if (obstacle.shape === 'circle') {
    const radius = obstacle.r / Math.cos(Math.PI / CIRCLE_SIDES);
    return Array.from({ length: CIRCLE_SIDES }, (_, i) => ({ x: obstacle.x + Math.cos(2 * Math.PI * i / CIRCLE_SIDES) * radius, z: obstacle.z + Math.sin(2 * Math.PI * i / CIRCLE_SIDES) * radius }));
  }
  const yaw = obstacle.yaw ?? 0, c = Math.cos(yaw), s = Math.sin(yaw);
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([ux, uz]) => {
    const lx = ux * obstacle.hx, lz = uz * obstacle.hz;
    return { x: obstacle.x + lx * c - lz * s, z: obstacle.z + lx * s + lz * c };
  });
}

/**
 * A copy of the Map with the obstacles added to its blocked ground. The Map itself is not changed. With `tierOf` only
 * the obstacles active at those Keep Tiers are added; without it every obstacle is (the check, and the export's
 * `walkableGround`).
 */
export function mapWithObstacles(map: MapDefinition, file: ObstacleFile | undefined, tierOf?: (territory: number) => number): MapDefinition {
  if (!file || !file.obstacles.length) return map;
  const active = tierOf ? file.obstacles.filter(obstacle => obstacleActive(obstacle, tierOf)) : file.obstacles;
  return { ...map, obstacles: [...map.obstacles, ...active.map(obstaclePolygon)] };
}

// ---- Validation ----

interface Keepout { what: string; polygon: Point[] }
const rectangle = (x: number, z: number, hx: number, hz: number): Point[] => [{ x: x - hx, z: z - hz }, { x: x + hx, z: z - hz }, { x: x + hx, z: z + hz }, { x: x - hx, z: z + hz }];
const fmt = (p: Point) => `(${+p.x.toFixed(2)}, ${+p.z.toFixed(2)})`;

/** Ground that must stay clear: every spawn, rally, retreat and production point, the Gate passages, Structure Sites and the Keep, each grown by the unit radius. */
function keepouts(map: MapDefinition): Keepout[] {
  const out: Keepout[] = [], r = OBSTACLE_UNIT_RADIUS;
  const point = (what: string, p: Point) => out.push({ what, polygon: rectangle(p.x, p.z, r, r) });
  for (const t of map.territories) {
    const who = `of Territory ${t.site}`;
    point(`Hero spawn ${who}`, t.heroSpawn); point(`Troop spawn ${who}`, t.troopSpawn); point(`Regiment anchor ${who}`, t.regimentAnchor);
    point(`Rally point ${who}`, t.rally); point(`Retreat point ${who}`, t.retreat);
    t.startingTroops.forEach((p, i) => point(`Starting troop ${i} ${who}`, p));
    t.productionSpawns.forEach((p, i) => point(`Production spawn ${i} ${who}`, p));
    t.debugSpawns.forEach((p, i) => point(`Debug spawn ${i} ${who}`, p));
    const keep = unitDefinition('base').footprint;
    if (keep) out.push({ what: `The Keep ${who}`, polygon: rectangle(t.base.x, t.base.z, keep.halfWidth + r, keep.halfDepth + r) });
    t.structures.forEach((site, i) => {
      const footprint = STRUCTURES[site.structure].footprint;
      out.push({ what: `Structure Site ${i} (${site.structure}) ${who}`, polygon: rectangle(site.x, site.z, footprint.halfWidth + r, footprint.halfDepth + r) });
      site.barracksSpawns?.forEach((p, j) => point(`Barracks spawn ${j} of Structure Site ${i} ${who}`, p));
    });
  }
  for (const gate of map.gates) {
    const hasLine = gate.lineWidth !== undefined || map.lanes.some(entry => entry.territory === gate.territory), half = (gateOpeningHalf(map, gate.territory) ?? (hasLine ? gateLineWidth(map, gate.territory) / 2 : 5)) + r;
    const facing = gate.facingDegrees * Math.PI / 180, ux = Math.cos(facing), uz = -Math.sin(facing), fx = Math.sin(facing), fz = Math.cos(facing);
    const corner = (a: number, d: number) => ({ x: gate.x + ux * a + fx * d, z: gate.z + uz * a + fz * d });
    out.push({ what: `The Gate passage of Territory ${gate.territory}`, polygon: [corner(-half, -GATE_PASSAGE_DEPTH), corner(half, -GATE_PASSAGE_DEPTH), corner(half, GATE_PASSAGE_DEPTH), corner(-half, GATE_PASSAGE_DEPTH)] });
  }
  return out;
}

/** Convex polygons overlap (touching counts): separating axis test. */
function convexOverlap(a: readonly Point[], b: readonly Point[]) {
  for (const polygon of [a, b]) for (let i = 0; i < polygon.length; i++) {
    const p = polygon[i], q = polygon[(i + 1) % polygon.length], nx = q.z - p.z, nz = p.x - q.x;
    let aMin = Infinity, aMax = -Infinity, bMin = Infinity, bMax = -Infinity;
    for (const v of a) { const d = v.x * nx + v.z * nz; if (d < aMin) aMin = d; if (d > aMax) aMax = d; }
    for (const v of b) { const d = v.x * nx + v.z * nz; if (d < bMin) bMin = d; if (d > bMax) bMax = d; }
    if (aMax < bMin || bMax < aMin) return false;
  }
  return true;
}
const boundsOf = (polygon: readonly Point[]) => {
  let l = Infinity, r = -Infinity, t = Infinity, b = -Infinity;
  for (const { x, z } of polygon) { l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, z); b = Math.max(b, z); }
  return { l, r, t, b };
};

/** The points a spawn must still reach: its Gate and the Map centre. */
function reachChecks(map: MapDefinition) {
  const checks: { what: string; from: Point; to: Point }[] = [];
  for (const t of map.territories) {
    const gate = map.gates.find(entry => entry.territory === t.site);
    for (const [name, from] of [['hero spawn', t.heroSpawn], ['troop spawn', t.troopSpawn]] as const) {
      if (gate) checks.push({ what: `The ${name} of Territory ${t.site} cannot reach its Gate`, from, to: gate });
      checks.push({ what: `The ${name} of Territory ${t.site} cannot reach the Map centre`, from, to: map.arena });
    }
  }
  return checks;
}

/**
 * Whether an obstacle file can be used with a Map. Pure; builds navigation grids, so run it once per match or per
 * file, not per tick. A file is refused (ok false, `ids` naming the offenders) when any obstacle overlaps a Gate
 * passage, a spawn, rally, retreat or production point (each with the unit radius), a Structure Site footprint or the
 * Keep, or when it cuts a spawn off from its Gate or the Map centre (the obstacle that first does so is named).
 */
export function checkObstacles(map: MapDefinition, file: ObstacleFile): ObstacleCheck {
  const problems: ObstacleProblem[] = [];
  const zones = keepouts(map).map(zone => ({ ...zone, box: boundsOf(zone.polygon) }));
  const polygons = file.obstacles.map(obstaclePolygon);
  // The path of a yard is asked about with the merchant's building where a Kingdom match has it.
  const paths = yardKeepouts(map).map(zone => ({ ...zone, box: boundsOf(zone.polygon) })), post = map.kingdomMerchant;
  const clean: number[] = [];
  file.obstacles.forEach((obstacle, index) => {
    const polygon = polygons[index], box = boundsOf(polygon);
    let bad = false;
    if (obstacle.territory !== undefined && !map.territories.some(t => t.site === obstacle.territory)) {
      problems.push({ id: obstacle.id, message: `Obstacle ${obstacle.id} names Territory ${obstacle.territory}, which the Map does not have` });
      bad = true;
    }
    for (const zone of zones) {
      if (box.r < zone.box.l || box.l > zone.box.r || box.b < zone.box.t || box.t > zone.box.b) continue;
      if (!convexOverlap(polygon, zone.polygon)) continue;
      problems.push({ id: obstacle.id, message: `Obstacle ${obstacle.id} at ${fmt(obstacle)} overlaps ${zone.what}` });
      bad = true;
    }
    const placed = post && obstacle.id === TRADING_POST_ID ? { ...obstacle, x: post.x, z: post.z } : obstacle, ground = placed === obstacle ? polygon : obstaclePolygon(placed), around = boundsOf(ground);
    if (paths.some(zone => around.r >= zone.box.l && around.l <= zone.box.r && around.b >= zone.box.t && around.t <= zone.box.b && convexOverlap(ground, zone.polygon))) {
      problems.push({ id: obstacle.id, message: `Obstacle ${obstacle.id} at ${fmt(placed)} stands in the Caravans' path through the yard of the Kingdom trading post` });
      bad = true;
    }
    if (!bad) clean.push(index);
  });

  // Path checks only for pairs that connect without the obstacles, over the obstacles that passed the overlap checks.
  const reach = reachChecks(map).filter(({ from, to }) => connectedOnMap(from, to, map));
  const withSubset = (indexes: readonly number[]) => ({ ...map, obstacles: [...map.obstacles, ...indexes.map(i => polygons[i])] });
  const broken = (indexes: readonly number[]) => { const test = withSubset(indexes); return reach.find(({ from, to }) => !connectedOnMap(from, to, test)); };
  let remaining = clean.slice();
  for (let round = 0; round < 50 && reach.length; round++) {
    const failing = broken(remaining);
    if (!failing) break;
    // The shortest prefix that breaks a connection ends at the obstacle to blame; leave it out and look again.
    let low = 1, high = remaining.length;
    while (low < high) { const mid = (low + high) >> 1; if (broken(remaining.slice(0, mid))) high = mid; else low = mid + 1; }
    const blame = remaining[low - 1], obstacle = file.obstacles[blame], lost = broken(remaining.slice(0, low))!;
    problems.push({ id: obstacle.id, message: `Obstacle ${obstacle.id} at ${fmt(obstacle)} cuts off a route: ${lost.what}` });
    remaining = remaining.filter(index => index !== blame);
  }
  const ids = [...new Set(problems.flatMap(problem => problem.id ? [problem.id] : []))].sort();
  return { ok: problems.length === 0, problems, ids };
}
