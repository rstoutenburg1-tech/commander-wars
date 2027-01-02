import { BALANCES } from '../balance';
import { bodyFits, connectedOnMap, distance, walkable, type Point } from '../core';
import { statsFor } from '../units';
import { fenceToward, merchantFence } from './merchant-fence';
import type { MapDefinition } from './maps';
import { checkYard } from './yard-check';
import { obstaclePolygon } from './obstacles';
import { terrainBlocksAt, terrainGrid, terrainKindAt, TERRAIN_KINDS } from './terrain';
import { GATE_BODY_HALF_WIDTH, GATE_WALL_THICKNESS, MIN_GATE_OPENING } from './gate-walls';

const KIND_TEXT = { cliff: 'a cliff', deepWater: 'deep water' } as const;
/** A wall line is sampled this often, and probed this far to either side, to find where it cuts walkable ground. */
const LINE_STEP = 1, LINE_PROBE = 1, GATE_PLANE_TOLERANCE = 1.5;
/** A gate wall is sampled this often along its line; its inner end may stand this far (m) from the Gate's body; its outer end must have rock this far (m) all round (the wall's half thickness and 0.5 m). */
const WALL_STEP = 0.5, GAP_TOLERANCE = 0.25, ROCK_REACH = GATE_WALL_THICKNESS / 2 + 0.5;
const fmt = (p: Point) => `(${+p.x.toFixed(2)}, ${+p.z.toFixed(2)})`;

/**
 * Checks that a Map can be played. Pure: returns a list of readable problems, empty when the Map is
 * playable. Run at registration only (registerMap); it builds the Map's navigation grid, so do not
 * call it per World or per tick. The built-in default Map is checked by a test, not at import.
 */
export function validateMap(map: MapDefinition): string[] {
  const problems: string[] = [];
  const blocked = (what: string, p: Point) => {
    if (!terrainBlocksAt(map, p.x, p.z)) return;
    const kind = terrainKindAt(map, p.x, p.z) as keyof typeof KIND_TEXT;
    problems.push(`${what} at ${fmt(p)} is on ${KIND_TEXT[kind]}`);
  };
  for (const gate of map.gates) blocked(`Gate of Territory ${gate.territory}`, gate);
  for (const t of map.territories) {
    const who = `of Territory ${t.site}`;
    blocked(`Base centre ${who}`, t.base);
    blocked(`Hero spawn ${who}`, t.heroSpawn);
    blocked(`Troop spawn ${who}`, t.troopSpawn);
    blocked(`Regiment anchor ${who}`, t.regimentAnchor);
    t.startingTroops.forEach((p, i) => blocked(`Starting troop ${i} ${who}`, p));
    t.productionSpawns.forEach((p, i) => blocked(`Production spawn ${i} ${who}`, p));
    t.structures.forEach((site, i) => {
      blocked(`Structure Site ${i} ${who}`, site);
      site.barracksSpawns?.forEach((p, j) => blocked(`Barracks spawn ${j} of Structure Site ${i} ${who}`, p));
    });
  }
  checkFortifications(map, problems);
  if (map.kingdomFenceOpenings || map.kingdomYard) for (const { message } of checkTradingPost(map)) problems.push(message);
  if (problems.length) return problems;

  const bare = map.terrain ? { ...map, terrain: undefined } : undefined;
  const anchors = [...map.territories.map(t => ({ name: `Territory ${t.site} base`, at: t.base as Point })), { name: 'the arena', at: map.arena as Point }];
  for (let i = 0; i < anchors.length; i++) for (let j = i + 1; j < anchors.length; j++) {
    const a = anchors[i], b = anchors[j];
    if (connectedOnMap(a.at, b.at, map)) continue;
    // Report the first-listed base as the one that cannot reach; bases are listed before the arena.
    const cause = bare && connectedOnMap(a.at, b.at, bare) ? 'blocked by Terrain' : 'no walkable ground connects them';
    const from = b.name === 'the arena' ? a : b, to = b.name === 'the arena' ? b : a;
    problems.push(`${from.name[0].toUpperCase()}${from.name.slice(1)} cannot reach ${to.name}: ${cause}`);
  }
  checkWater(map, problems);
  return problems;
}

/** How far (m) from the rim of the safe area the point of a fence opening may lie: it is put there by hand. */
export const FENCE_OPENING_SLACK = 2;
/**
 * Kingdom's trading post (docs/trading-post-fence.md), by the default Balance: the openings a Map gives for its fence lie on the rim and
 * do not overlap, and with the fence up a Caravan comes from every start to a place beside the post. An opening too narrow for a Caravan
 * because of the ground in it counts as shut. A Map with a yard has that checked instead (`checkYard`). Reads the Map's own ground, not an obstacles file. `at`: the places a problem is about.
 */
export function checkTradingPost(map: MapDefinition): { message: string; at: Point[] }[] {
  if (map.kingdomYard) return checkYard(map, map.kingdomYard);
  const { safeRadius, fence, beside } = BALANCES.default.kingdom.trade, body = statsFor(BALANCES.default, 'caravan').radius;
  const { x, z } = map.kingdomMerchant ?? map.merchant, post = { x, z, radius: safeRadius }, given = map.kingdomFenceOpenings;
  const problems: { message: string; at: Point[] }[] = [];
  const out = (p: Point, away: number): Point => { const d = distance(p, post) || 1; return { x: x + (p.x - x) * away / d, z: z + (p.z - z) * away / d }; };
  if (given) {
    if (!given.length) problems.push({ message: 'kingdomFenceOpenings is empty: the fence of the Kingdom trading post needs at least one opening (leave the field out for one toward each start)', at: [post] });
    given.forEach((p, i) => {
      if (Math.abs(distance(p, post) - safeRadius) > FENCE_OPENING_SLACK) problems.push({ message: `Fence opening ${i} at ${fmt(p)} is ${+distance(p, post).toFixed(1)} m from the Kingdom trading post at ${fmt(post)}, not on the rim of its safe area (${safeRadius} m, give or take ${FENCE_OPENING_SLACK} m)`, at: [p] });
      given.slice(i + 1).forEach((q, k) => {
        const gap = distance(out(p, safeRadius), out(q, safeRadius));
        if (gap < fence.opening - 1e-6) problems.push({ message: `Fence openings ${i} at ${fmt(p)} and ${i + 1 + k} at ${fmt(q)} overlap: their middles are ${+gap.toFixed(1)} m apart and each is ${fence.opening} m wide`, at: [p, q] });
      });
    });
    if (problems.length) return problems;
  }
  // The ground of a Kingdom match: no Gates, gate walls or Structure Sites, but the fence.
  const bare: MapDefinition = { ...map, fortifications: undefined, gates: [], territories: map.territories.map(t => ({ ...t, structures: [] })) };
  const fits = (p: Point, on: MapDefinition) => bodyFits(p, body, on, [], []);
  const open = fenceToward(map, map.territories.map(t => t.base)).filter(p => [-body, 0, body].every(step => fits(out(p, safeRadius + step), bare)));
  const fenced: MapDefinition = { ...bare, obstacles: [...map.obstacles, ...open.length ? merchantFence(post, open, fence).map(obstaclePolygon) : []] };
  const places = Array.from({ length: 24 }, (_, i) => ({ x: x + Math.cos(i * Math.PI / 12) * beside, z: z + Math.sin(i * Math.PI / 12) * beside })).filter(p => fits(p, fenced));
  for (const t of map.territories) if (!open.length || !places.some(p => connectedOnMap(t.base, p, fenced)))
    problems.push({ message: `A Caravan from the base of Territory ${t.site} at ${fmt(t.base)} cannot reach the Kingdom trading post at ${fmt(post)} through an opening of its fence`, at: [t.base, post] });
  return problems;
}

/** Where a fortification line cuts walkable ground (walkable on both sides of it), or undefined. The Gate's own plane is exempt. */
function crossing(map: MapDefinition, line: readonly Point[], territory: number): Point | undefined {
  const gate = map.gates.find(entry => entry.territory === territory), facing = (gate?.facingDegrees ?? 0) * Math.PI / 180;
  const ground = (p: Point) => walkable(p, map, [], []);
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i], b = line[i + 1], length = Math.hypot(b.x - a.x, b.z - a.z);
    if (length === 0) continue;
    const nx = -(b.z - a.z) / length, nz = (b.x - a.x) / length, steps = Math.ceil(length / LINE_STEP);
    for (let k = 0; k <= steps; k++) {
      const t = k / steps, p = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
      if (gate && Math.abs((p.x - gate.x) * Math.sin(facing) + (p.z - gate.z) * Math.cos(facing)) <= GATE_PLANE_TOLERANCE) continue;
      if (ground({ x: p.x + nx * LINE_PROBE, z: p.z + nz * LINE_PROBE }) && ground({ x: p.x - nx * LINE_PROBE, z: p.z - nz * LINE_PROBE })) return p;
    }
  }
  return undefined;
}

export function checkFortifications(map: MapDefinition, problems: string[]) {
  for (const f of map.fortifications ?? []) {
    const who = `of Territory ${f.territory}`;
    const lines: [string, Point[]][] = [[`Base wall ${who}`, f.baseWall]];
    for (const [what, line] of lines) {
      const at = crossing(map, line, f.territory);
      if (at) problems.push(`${what} crosses walkable ground at ${fmt(at)}`);
    }
    checkGateWalls(map, f, problems);
  }
}

/** A gate wall must be solid from the Gate's body to rock, and the opening between the two must let a regiment through. */
function checkGateWalls(map: MapDefinition, f: NonNullable<MapDefinition['fortifications']>[number], problems: string[]) {
  const who = `of Territory ${f.territory}`, gate = map.gates.find(entry => entry.territory === f.territory);
  if (f.gateWall.length === 0 || !gate) return;
  if (f.gateWall.length !== 2) problems.push(`Gate ${who} has ${f.gateWall.length} gate wall(s); it needs one on each side`);
  const facing = gate.facingDegrees * Math.PI / 180, usable: Point[][] = [];
  f.gateWall.forEach((line, i) => {
    if (line.length < 2) { problems.push(`Gate wall ${i} ${who} needs at least two points`); return; }
    const start = line[0], end = line[line.length - 1];
    if (Math.abs((start.x - gate.x) * Math.sin(facing) + (start.z - gate.z) * Math.cos(facing)) > GATE_PLANE_TOLERANCE) { problems.push(`Gate wall ${i} ${who} starts at ${fmt(start)}, which is not on the gate line`); return; }
    usable.push(line);
    const toBody = Math.hypot(start.x - gate.x, start.z - gate.z);
    if (toBody > GATE_BODY_HALF_WIDTH + GAP_TOLERANCE) problems.push(`Gate wall ${i} ${who} starts ${+toBody.toFixed(2)} m from the Gate's centre, leaving a walkable gap of ${+(toBody - GATE_BODY_HALF_WIDTH).toFixed(2)} m between the wall and the Gate's body`);
    if (terrainKindAt(map, end.x, end.z) !== 'cliff') problems.push(`Gate wall ${i} ${who} ends at ${fmt(end)}, which is not on a cliff`);
    else for (let k = 0; k < 8; k++) {
      const angle = k * Math.PI / 4, probe = { x: end.x + Math.cos(angle) * ROCK_REACH, z: end.z + Math.sin(angle) * ROCK_REACH };
      if (!terrainBlocksAt(map, probe.x, probe.z)) { problems.push(`Gate wall ${i} ${who} ends at ${fmt(end)}, less than ${ROCK_REACH} m inside rock: a walkable gap at its end (${fmt(probe)})`); break; }
    }
    for (let j = 0; j + 1 < line.length; j++) {
      const a = line[j], b = line[j + 1], length = Math.hypot(b.x - a.x, b.z - a.z), steps = Math.ceil(length / WALL_STEP);
      let gap: Point | undefined;
      for (let k = j === 0 ? 1 : 0; k <= steps && !gap; k++) {
        const t = k / steps, p = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
        if (walkable(p, map, [], [])) gap = p;
      }
      if (gap) { problems.push(`Gate wall ${i} ${who} has a walkable gap at ${fmt(gap)}`); break; }
    }
  });
  if (usable.length === 2) {
    const opening = Math.hypot(usable[0][0].x - usable[1][0].x, usable[0][0].z - usable[1][0].z);
    if (opening < MIN_GATE_OPENING - 1e-6) problems.push(`Gate ${who} has an opening ${+opening.toFixed(2)} m wide, narrower than the ${MIN_GATE_OPENING} m a regiment needs to pass`);
  }
}

/** No water (deep water, ford or bridge) may lie nearer than this to a base wall or an outer Gate, in metres. */
export const WATER_CLEARANCE = 30;
/** A ford or bridge on a lane must be at least this wide to let a regiment column through, in metres. */
export const MIN_CROSSING_WIDTH = 8;
const WATER_CODES = new Set([2, 3, 4]), CROSSING_CODES = new Set([3, 4]);

function distanceToSegment(x: number, z: number, a: Point, b: Point) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t));
}

/**
 * Water rules: nothing wet near a base wall or an outer Gate, every lane that meets deep water crosses it by a ford or
 * bridge wide enough for a regiment column, and no ford or bridge leads nowhere. Reads only the Terrain raster.
 */
export function checkWater(map: MapDefinition, problems: string[]) {
  const grid = terrainGrid(map);
  if (!grid) return;
  const at = (column: number, row: number) => grid.kinds[row * grid.columns + column];
  const centre = (column: number, row: number): Point => ({ x: grid.min + (column + 0.5) * grid.cell, z: grid.min + (row + 0.5) * grid.cell });

  // 1. Clearance from base walls and Gates. A target is a Gate (its position and its gate walls) or a Territory's base wall
  // (the fortification line, or the base square's outline when the Map has none) and its inside.
  const targets: { what: string; territory: number; lines: Point[][]; inside?: { x: number; z: number; half: number } }[] = [];
  for (const gate of map.gates) {
    const walls = map.fortifications?.find(entry => entry.territory === gate.territory)?.gateWall ?? [];
    targets.push({ what: `the Gate of Territory ${gate.territory}`, territory: gate.territory, lines: [[gate, gate], ...walls] });
  }
  for (const t of map.territories) {
    const wall = map.fortifications?.find(entry => entry.territory === t.site)?.baseWall;
    const b = t.base, corners = [{ x: b.x - b.half, z: b.z - b.half }, { x: b.x + b.half, z: b.z - b.half }, { x: b.x + b.half, z: b.z + b.half }, { x: b.x - b.half, z: b.z + b.half }];
    targets.push({ what: `the base wall of Territory ${t.site}`, territory: t.site, lines: wall ? [wall] : [[...corners, corners[0]]], inside: b });
  }
  const reported = new Set<string>();
  for (let row = 0; row < grid.rows; row++) for (let column = 0; column < grid.columns; column++) {
    if (!WATER_CODES.has(at(column, row))) continue;
    const p = centre(column, row);
    for (const target of targets) {
      if (reported.has(target.what)) continue;
      let near = Infinity;
      for (const line of target.lines) for (let i = 0; i + 1 < line.length; i++) near = Math.min(near, distanceToSegment(p.x, p.z, line[i], line[i + 1]));
      const within = target.inside && Math.abs(p.x - target.inside.x) <= target.inside.half && Math.abs(p.z - target.inside.z) <= target.inside.half;
      if (near >= WATER_CLEARANCE && !within) continue;
      reported.add(target.what);
      problems.push(within ? `Water at ${fmt(p)} is inside the base of Territory ${target.territory}; no water may lie within ${WATER_CLEARANCE} m of a base wall or Gate` : `Water at ${fmt(p)} is ${+near.toFixed(1)} m from ${target.what}; no water may lie within ${WATER_CLEARANCE} m of a base wall or Gate`);
    }
  }

  // 2. Every lane section that holds deep water must still let a column through: a ford, a bridge or open ground at least
  // MIN_CROSSING_WIDTH wide. (A pond beside the road is no crossing; a river across it needs a ford or bridge.)
  for (const lane of map.lanes) {
    const dx = lane.to.x - lane.from.x, dz = lane.to.z - lane.from.z, length = Math.hypot(dx, dz);
    if (length === 0) continue;
    const ux = dx / length, uz = dz / length, nx = -uz, nz = ux, step = 0.5;
    for (let along = 0; along <= length; along += 1) {
      let wet = false, run = 0, widest = 0;
      for (let v = -lane.width / 2; v <= lane.width / 2 + 1e-9; v += step) {
        const x = lane.from.x + ux * along + nx * v, z = lane.from.z + uz * along + nz * v;
        const column = Math.floor((x - grid.min) / grid.cell), row = Math.floor((z - grid.min) / grid.cell);
        if (column < 0 || row < 0 || column >= grid.columns || row >= grid.rows) { run = 0; continue; }
        const code = at(column, row);
        if (code === 2) wet = true;
        if (code !== 1 && code !== 2) { run += step; widest = Math.max(widest, run); } else run = 0;
      }
      // One cell of slack: a crossing is rasterised by cell centres, so a stated width may measure up to a cell short.
      if (wet && widest < MIN_CROSSING_WIDTH - grid.cell / 2) {
        const at0 = { x: lane.from.x + ux * along, z: lane.from.z + uz * along };
        problems.push(`Lane of Territory ${lane.territory} meets deep water at ${fmt(at0)} with no ford or bridge ${MIN_CROSSING_WIDTH} m wide on it${widest > 0 ? ` (the widest is ${+widest.toFixed(1)} m)` : ''}`);
        break;
      }
    }
  }

  // 3. A ford or bridge must join two banks of walkable ground, not end in water, rock or nothing.
  const seen = new Uint8Array(grid.kinds.length);
  const neighbours = (column: number, row: number) => {
    const out: [number, number][] = [];
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      const c = column + dc, r = row + dr;
      if ((dc || dr) && c >= 0 && r >= 0 && c < grid.columns && r < grid.rows) out.push([c, r]);
    }
    return out;
  };
  for (let row = 0; row < grid.rows; row++) for (let column = 0; column < grid.columns; column++) {
    if (!CROSSING_CODES.has(at(column, row)) || seen[row * grid.columns + column]) continue;
    const component: [number, number][] = [[column, row]], members = new Set<number>([row * grid.columns + column]);
    seen[row * grid.columns + column] = 1;
    for (let i = 0; i < component.length; i++) for (const [c, r] of neighbours(...component[i])) {
      const index = r * grid.columns + c;
      if (CROSSING_CODES.has(at(c, r)) && !members.has(index)) { members.add(index); seen[index] = 1; component.push([c, r]); }
    }
    if (!component.some(([c, r]) => neighbours(c, r).some(([nc, nr]) => at(nc, nr) === 2))) continue;
    // Landings: walkable ground touching the span, grouped by touching each other. A span between two banks has at least two groups.
    const landing = new Map<number, [number, number]>();
    for (const [c, r] of component) for (const [nc, nr] of neighbours(c, r)) {
      const index = nr * grid.columns + nc;
      if (!members.has(index) && !CROSSING_CODES.has(at(nc, nr)) && walkable(centre(nc, nr), map, [], [])) landing.set(index, [nc, nr]);
    }
    const groups = new Set<number>(), visited = new Set<number>();
    for (const [index, start] of landing) {
      if (visited.has(index)) continue;
      groups.add(index); visited.add(index);
      const queue = [start];
      for (let i = 0; i < queue.length; i++) for (const [c, r] of neighbours(...queue[i])) {
        const next = r * grid.columns + c;
        if (landing.has(next) && !visited.has(next)) { visited.add(next); queue.push([c, r]); }
      }
    }
    if (groups.size < 2) {
      const middle = centre(...component[Math.floor(component.length / 2)]), kind = TERRAIN_KINDS[at(...component[0])];
      problems.push(`The ${kind} at ${fmt(middle)} leads nowhere: ${groups.size === 0 ? 'no walkable ground touches it' : 'walkable ground reaches only one bank'}`);
    }
  }
}
