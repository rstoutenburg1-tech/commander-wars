import { boxDistance, unitFootprint, type Gate, type GroundBox, type Point, type Unit, type World } from '../core';
import { hasUnitFlag, isStructureUnit } from '../units';

/**
 * Fog of war (ADR 0016): the one place where sight is decided. An alliance sees every point within the vision radius (Balance
 * `kingdom.sight`) of any of its living Units and buildings; walls and hills do not block it. A building is seen when any part of
 * its box is in sight, and an enemy who has just hurt one of the alliance is seen for a little longer. An enemy building once seen
 * is remembered as it was last seen until its spot is seen again. The memory is part of the World, so a replay reproduces it.
 * A classic match has no fog: everything is seen.
 */

/** An enemy building as the alliance last saw it; `unit` carries `remembered` and `seenAt`. */
export interface Memory { unit: Unit; gate?: Gate; tier?: number }
export interface AllianceSight {
  memory: Record<number, Memory>;
  /** Ids of the enemies in sight at the last step. */
  visible: number[];
  /** Attackers, by id, and until when they are seen. */
  revealed: Record<number, number>;
  /** Enemies that were in sight when they ceased to be. */
  died: Record<number, true>;
}
export interface Fog {
  alliances: Record<number, AllianceSight>;
  /** Ids of Units that were taken away without being killed. */
  removed: Record<number, true>;
}

/** Why a Unit is in a seat's picture no longer. */
export type LeftWhy = 'killed' | 'destroyed' | 'removed' | 'hidden';
export interface Left { id: number; why: LeftWhy }

const fogOf = (w: World): Fog => w.fog ??= { alliances: {}, removed: {} };
const sightOf = (w: World, alliance: number) => fogOf(w).alliances[alliance] ??= { memory: {}, visible: [], revealed: {}, died: {} };
export const allianceOf = (w: World, team: number): number | undefined => w.players[team]?.alliance;

/** Everything is seen: a classic match, a match that is over, or an alliance with nobody left in it. */
export function seesAll(w: World, alliance: number | undefined): boolean {
  return !w.kingdom || w.winner !== null || w.players.every(p => p.alliance !== alliance || p.eliminated);
}

/** Side of a cell of the sight grid, in metres. It changes the cost only, never what is seen. */
const CELL = 16;
interface Source { x: number; z: number; r: number }
/** `full`: a source that sees the whole cell; `part`: those that see some of it, kept only while nobody sees the whole. */
interface Grid { half: number; side: number; full: (Source | undefined)[]; part: (Source[] | undefined)[] }

const cellOf = (grid: Grid, v: number) => Math.min(grid.side - 1, Math.max(0, Math.floor((v + grid.half) / CELL)));

function radiusOf(w: World, unit: Unit): number {
  const rules = w.balance.kingdom.sight;
  if (unit.build) return rules.unfinished;
  const radius = rules.radius[unit.kind as keyof typeof rules.radius] ?? 0;
  // Nothing may strike further than it sees.
  return unit.range > 0 ? Math.max(radius, unit.range + rules.rangeMargin) : radius;
}

function buildGrid(w: World, alliance: number): Grid {
  const half = w.map.size.half + CELL, side = Math.ceil(half * 2 / CELL);
  const grid: Grid = { half, side, full: new Array(side * side).fill(undefined), part: new Array(side * side).fill(undefined) };
  const sources: Source[] = [];
  for (const unit of w.units) {
    if (unit.hp <= 0 || allianceOf(w, unit.team) !== alliance) continue;
    const r = radiusOf(w, unit);
    if (r > 0) sources.push({ x: unit.x, z: unit.z, r });
  }
  // The widest first: the cells they fill need no other.
  sources.sort((a, b) => b.r - a.r);
  let unfilled = side * side;
  for (const source of sources) {
    if (!unfilled) break;
    const { x, z, r } = source, rr = r * r;
    for (let i = cellOf(grid, x - r), endI = cellOf(grid, x + r); i <= endI; i++) {
      const x0 = i * CELL - half, near = Math.max(x0 - x, 0, x - x0 - CELL), far = Math.max(Math.abs(x - x0), Math.abs(x - x0 - CELL));
      for (let j = cellOf(grid, z - r), endJ = cellOf(grid, z + r); j <= endJ; j++) {
        const at = i * side + j;
        if (grid.full[at]) continue;
        const z0 = j * CELL - half, dz = Math.max(z0 - z, 0, z - z0 - CELL);
        if (near * near + dz * dz > rr) continue;
        const fz = Math.max(Math.abs(z - z0), Math.abs(z - z0 - CELL));
        if (far * far + fz * fz <= rr) { grid.full[at] = source; grid.part[at] = undefined; unfilled--; } else (grid.part[at] ??= []).push(source);
      }
    }
  }
  return grid;
}

/** One grid for each alliance, made again only when the World has stepped or gained or lost a Unit. */
const grids = new WeakMap<World, { step?: number; time: number; nextId: number; count: number; byAlliance: Map<number, Grid> }>();
function gridOf(w: World, alliance: number): Grid {
  let cache = grids.get(w);
  if (!cache || cache.step !== w.step || cache.time !== w.time || cache.nextId !== w.nextId || cache.count !== w.units.length)
    grids.set(w, cache = { step: w.step, time: w.time, nextId: w.nextId, count: w.units.length, byAlliance: new Map() });
  let grid = cache.byAlliance.get(alliance);
  if (!grid) cache.byAlliance.set(alliance, grid = buildGrid(w, alliance));
  return grid;
}

const within = (s: Source, p: Point) => (s.x - p.x) * (s.x - p.x) + (s.z - p.z) * (s.z - p.z) <= s.r * s.r;
function pointInGrid(grid: Grid, p: Point): boolean {
  const at = cellOf(grid, p.x) * grid.side + cellOf(grid, p.z);
  return !!grid.full[at] || !!grid.part[at]?.some(source => within(source, p));
}
function boxInGrid(grid: Grid, box: GroundBox): boolean {
  if (pointInGrid(grid, box)) return true;
  const sin = Math.abs(Math.sin(box.yaw)), cos = Math.abs(Math.cos(box.yaw));
  const dx = box.halfWidth * cos + box.halfDepth * sin, dz = box.halfWidth * sin + box.halfDepth * cos;
  const sees = (s: Source) => boxDistance(s, box) <= s.r;
  for (let i = cellOf(grid, box.x - dx), endI = cellOf(grid, box.x + dx); i <= endI; i++)
    for (let j = cellOf(grid, box.z - dz), endJ = cellOf(grid, box.z + dz); j <= endJ; j++) {
      const at = i * grid.side + j, full = grid.full[at];
      if (full ? sees(full) : grid.part[at]?.some(sees)) return true;
    }
  return false;
}

function inSight(grid: Grid, unit: Unit): boolean {
  const footprint = isStructureUnit(unit.kind) ? unitFootprint(unit) : undefined;
  return footprint ? boxInGrid(grid, { x: unit.x, z: unit.z, halfWidth: footprint.halfWidth, halfDepth: footprint.halfDepth, yaw: footprint.yaw ?? 0 }) : pointInGrid(grid, unit);
}

/** Whether `seat` sees this ground now. */
export function seesPoint(w: World, seat: number, point: Point): boolean {
  const alliance = allianceOf(w, seat);
  return seesAll(w, alliance) || pointInGrid(gridOf(w, alliance!), point);
}

const canSeeFor = (w: World, alliance: number, unit: Unit) => allianceOf(w, unit.team) === alliance ||
  (w.fog?.alliances[alliance]?.revealed[unit.id] ?? 0) > w.time + 1e-9 || inSight(gridOf(w, alliance), unit);

/** Whether `seat` sees this living Unit now. A remembered building is not seen. */
export function canSee(w: World, seat: number, unit: Unit): boolean {
  const alliance = allianceOf(w, seat);
  return seesAll(w, alliance) || canSeeFor(w, alliance!, unit);
}

/** `attacker` has hurt `victim`: its alliance sees the attacker for Balance `kingdom.sight.attackSeconds` more. */
export function revealAttacker(w: World, attacker: Unit, victim: Unit) {
  if (!w.kingdom || w.fogged) return;
  const alliance = allianceOf(w, victim.team);
  if (alliance === undefined || allianceOf(w, attacker.team) === alliance) return;
  sightOf(w, alliance).revealed[attacker.id] = w.time + w.balance.kingdom.sight.attackSeconds;
}

/** Call for a Unit that goes without having been killed: it then leaves a seat's picture as `removed`. */
export function noteRemoved(w: World, unit: Unit) {
  if (w.kingdom && !w.fogged) fogOf(w).removed[unit.id] = true;
}

/**
 * An enemy Unit as a player who sees it knows it: what stands on the ground and nothing of its owner's plans. Only these fields
 * go to another seat; a new one that a client needs in order to draw an enemy is added here. `target`, `autoTarget` and `garrison`
 * are added by `pictureOf`, when what they name is in the picture.
 */
// `atWork` false leaves out `working`.
function asSeen(u: Unit, atWork = true): Unit {
  const seen: Unit = { id: u.id, team: u.team, kind: u.kind, x: u.x, z: u.z, hp: u.hp, maxHp: u.maxHp, damage: u.damage, meleeDamage: u.meleeDamage,
    speed: u.speed, range: u.range, cooldown: u.cooldown, attackTimer: u.attackTimer, order: u.order === 'hold' ? 'hold' : 'move', goal: { x: u.x, z: u.z },
    facing: u.facing, regiment: u.regiment, travel: u.travel, tactical: false };
  if (u.footprint) seen.footprint = { ...u.footprint };
  if (u.opening !== undefined) seen.opening = u.opening;
  if (u.forced) seen.forced = true;
  // An elite man is marked (ADR 0018).
  if (u.elite) seen.elite = true;
  // A building's level and its upgrade are seen (ADR 0018); the Keep has no `level`, and its Tier goes with the player.
  if (u.level !== undefined) { seen.level = u.level; if (u.upgrade) seen.upgrade = { ...u.upgrade }; }
  // A Powder keg is seen on its carrier.
  if (u.keg) seen.keg = u.keg;
  if (u.build) seen.build = { done: u.build.done, need: u.build.need, ...u.build.clearing && { clearing: u.build.clearing }, paid: { gold: 0, wood: 0, ore: 0 } };
  if (u.deposit !== undefined) seen.deposit = u.deposit;
  if (atWork && u.working) seen.working = true;
  if (u.carrying) seen.carrying = { ...u.carrying };
  if (u.haul) seen.haul = u.haul;
  return seen;
}
/** An enemy Gate: where it is and whether it is open, not how its owner has set it. */
const gateAsSeen = (g: Gate): Gate => ({ ...g, mode: 'auto', garrison: [] });

function remember(w: World, sight: AllianceSight, unit: Unit) {
  const gate = hasUnitFlag(unit.kind, 'gate') ? w.gates.find(g => g.id === unit.id) : undefined;
  const seen = asSeen(unit, false);
  seen.attackTimer = 0; seen.order = 'hold'; seen.remembered = true; seen.seenAt = w.time;
  sight.memory[unit.id] = {
    unit: seen,
    ...gate && { gate: gateAsSeen(gate) }, ...hasUnitFlag(unit.kind, 'keep') && { tier: w.players[unit.team].tier },
  };
}

/** Once a step, at its end: what each alliance has in sight, and what it remembers. */
export function stepSight(w: World) {
  if (!w.kingdom) return;
  // Always from where everything stands now, so that whoever asked during the step cannot change what is remembered.
  grids.delete(w);
  const alive = new Set<number>();
  for (const u of w.units) if (u.hp > 0) alive.add(u.id);
  for (const alliance of [...new Set(w.players.map(p => p.alliance))].sort((a, b) => a - b)) {
    // Nothing to keep for those who see everything.
    if (seesAll(w, alliance)) continue;
    const sight = sightOf(w, alliance), visible: number[] = [], seen = new Set<number>();
    for (const unit of w.units) {
      if (unit.hp <= 0 || allianceOf(w, unit.team) === alliance || !canSeeFor(w, alliance, unit)) continue;
      visible.push(unit.id); seen.add(unit.id);
      if (isStructureUnit(unit.kind)) remember(w, sight, unit);
    }
    for (const key in sight.memory) {
      const id = Number(key);
      // Its spot is seen and it is not there: gone, or no longer what was remembered.
      if (!seen.has(id) && inSight(gridOf(w, alliance), sight.memory[id].unit)) delete sight.memory[id];
    }
    // A building whose fall nobody saw is still remembered; anything else that was in sight and is no more was seen to go.
    for (const id of sight.visible) if (!alive.has(id) && !sight.memory[id]) sight.died[id] = true;
    sight.visible = visible;
    for (const key in sight.revealed) if (sight.revealed[Number(key)] <= w.time + 1e-9) delete sight.revealed[Number(key)];
  }
}

export interface Picture {
  /** In id order. Own and allied Units are the World's own; enemies are copies holding what a player could know, remembered buildings marked. */
  units: Unit[];
  gates: Gate[];
  /** Ids of the living Units in sight: `units` without the remembered ones. */
  seen: Set<number>;
  /** The Tier of each enemy whose Keep is in sight or remembered. */
  tiers: Map<number, number>;
}

/** The enemy building `seat` remembers under this id, as `pictureOf` holds it: undefined while its spot is in sight. */
export function rememberedUnit(w: World, seat: number, id: number): Unit | undefined {
  const alliance = allianceOf(w, seat);
  if (seesAll(w, alliance)) return undefined;
  const memory = w.fog?.alliances[alliance!]?.memory[id];
  return memory && !inSight(gridOf(w, alliance!), memory.unit) ? memory.unit : undefined;
}

/** What `seat` knows of the Units: the living ones it sees, and the enemy buildings it remembers, with when it last saw them. */
export function pictureOf(w: World, seat: number): Picture {
  const alliance = allianceOf(w, seat)!, all = seesAll(w, alliance), sight = w.fog?.alliances[alliance];
  const units: Unit[] = [], gates: Gate[] = [], seen = new Set<number>(), tiers = new Map<number, number>();
  const gateById = new Map(w.gates.map(g => [g.id, g])), enemies: [Unit, Unit][] = [];
  for (const unit of w.units) {
    if (unit.hp <= 0 || !(all || canSeeFor(w, alliance, unit))) continue;
    seen.add(unit.id);
    const own = allianceOf(w, unit.team) === alliance, gate = gateById.get(unit.id);
    if (own) units.push(unit);
    else { const copy = asSeen(unit); units.push(copy); enemies.push([unit, copy]); }
    if (gate) gates.push(own ? gate : gateAsSeen(gate));
    if (!own && hasUnitFlag(unit.kind, 'keep') && w.players[unit.team]) tiers.set(unit.team, w.players[unit.team].tier);
  }
  let remembered = false;
  if (!all && sight) for (const key in sight.memory) {
    const memory = sight.memory[Number(key)];
    if (seen.has(memory.unit.id) || inSight(gridOf(w, alliance), memory.unit)) continue;
    remembered = true;
    units.push({ ...memory.unit });
    if (memory.gate) gates.push({ ...memory.gate });
    if (memory.tier !== undefined) tiers.set(memory.unit.team, memory.tier);
  }
  if (remembered) units.sort((a, b) => a.id - b.id);
  if (enemies.length) {
    const known = new Set(units.map(u => u.id));
    for (const [unit, copy] of enemies) {
      if (unit.target !== undefined && known.has(unit.target)) copy.target = unit.target;
      if (unit.autoTarget !== undefined && known.has(unit.autoTarget)) copy.autoTarget = unit.autoTarget;
      if (unit.garrison !== undefined && known.has(unit.garrison)) copy.garrison = unit.garrison;
      if (unit.kegSetting && known.has(unit.kegSetting.gate)) copy.kegSetting = { ...unit.kegSetting };
    }
  }
  return { units, gates, seen, tiers };
}

/** Whether the alliance saw an enemy Unit, which is no more, go. */
export function sawGo(w: World, alliance: number): (unit: { id: number; remembered: boolean }) => boolean {
  const sight = w.fog?.alliances[alliance], visible = new Set(sight?.visible), all = seesAll(w, alliance);
  return ({ id, remembered }) => !!sight?.died[id] || !remembered && (all || visible.has(id));
}

/** Why a Unit that was in the alliance's picture is not in it now. `saw` is `sawGo`, `alive` the ids of the World's living Units. */
export function whyLeft(w: World, alliance: number, unit: { id: number; team: number; building: boolean; remembered: boolean }, alive: ReadonlySet<number>, saw: ReturnType<typeof sawGo>): LeftWhy {
  if (alive.has(unit.id)) return 'hidden';
  if (w.fog?.removed[unit.id]) return 'removed';
  if (allianceOf(w, unit.team) === alliance || saw(unit)) return unit.building ? 'destroyed' : 'killed';
  // A remembered building found gone; or a Unit that was out of sight when it died.
  return unit.building ? 'removed' : 'hidden';
}
