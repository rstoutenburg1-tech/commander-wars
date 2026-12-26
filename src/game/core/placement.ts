import { hasUnitFlag, isStructureUnit, isTroopDefinition, statsFor, type Kind } from '../units';
import { blockingGate } from '../structures';
import { bodyFits, connectedOnGround, groundQueryKey, projectionModeIsFast, projectWalkable, unitFootprint, walkable } from './navigation';
import { clamp, distance } from './math';
import type { Point, Unit, World } from './types';

/**
 * Solid ground (#142, ADR 0009). Every change of a unit's ground position goes through `moveUnit` (walking, pushes, slot
 * pulls, knockback, charges, glides out of trouble) or `placeUnit` (spawns, respawns, stepping out of a tower, push-out when
 * an obstacle appears). Nothing else writes a unit's x or z, so a body can never end a step inside a wall, tower, gate
 * wall, closed Gate, cliff, deep water or obstacle, nor cross one between two ticks.
 */

/** Longest stretch of a step tested as one piece, in metres: shorter than any blocking shape is thick. */
const SWEEP_STEP = 0.2;
/** How far a besieger may stand from the Structure footprint it is hitting. */
export const SIEGE_ROOM = 0.1;
/** The radius a siege engine, a horseman or a hero of Kingdom takes where the whole body does not fit: a little less than the clearance every way keeps. */
export const WEDGED_RADIUS = 0.7;
export const squeezes = (kind: Kind) => isTroopDefinition(kind) || hasUnitFlag(kind, 'hero');
/** The most a unit that is already overlapping something glides towards open ground in one tick. */
const GLIDE_STEP = 0.4;
/** Body radius of a moving point that is not a unit (a stand-in in a test or a planner): a footman's. */
const DEFAULT_RADIUS = 0.5;
const SLIDE_TURNS = [0.4, -0.4, 0.8, -0.8, 1.2, -1.2, Math.PI / 2, -Math.PI / 2];
const SCALES = [1, 0.75, 0.5, 0.25] as const;

export interface MoveOptions {
  /** How far the body keeps from Structure and Gate footprints (default: its radius; a besieger passes SIEGE_ROOM). Walls, Terrain and obstacles always get the full radius. */
  structureRoom?: number;
  /** The body to move with instead of its own (a wedged siege engine). */
  radius?: number;
}

/** True for a unit that has a ground position of its own and a body that blocks: not a building, not garrisoned in a tower. */
export const hasBody = (unit: Unit) => unit.hp > 0 && unit.garrison === undefined && !isStructureUnit(unit.kind) && !unitFootprint(unit);

/**
 * Moves a unit from where it stands towards `to` and returns where it ended. The step is swept in short pieces: it stops (or
 * slides along the first axis that is still open) at the first piece whose body would touch blocked ground or pass through
 * a closed Gate. A unit that already overlaps something (an obstacle that just appeared) may move to ground that is no worse
 * than where it stands, so it can walk out. Never returns a place the unit could not have walked to.
 */
export function moveUnit(w: World, unit: Point & { kind?: string }, to: Point, options: MoveOptions = {}): Point {
  const half = w.map.size.half - 1, target = { x: clamp(to.x, -half, half), z: clamp(to.z, -half, half) };
  const from = { x: unit.x, z: unit.z };
  if (distance(from, target) < 1e-9) return from;
  const radius = options.radius ?? (unit.kind === undefined ? DEFAULT_RADIUS : statsFor(w, unit.kind).radius);
  let room = options.structureRoom ?? radius;
  // A unit already pressed against a footprint (a besieger, a crowd against a building) keeps the room it has.
  if (options.structureRoom === undefined && !bodyFits(from, radius, w.map, w.structures, w.units, room)) room = Math.min(radius, SIEGE_ROOM);
  let scale = 0;
  for (const candidate of SCALES) if (bodyFits(from, radius * candidate, w.map, w.structures, w.units, Math.min(room, radius * candidate))) { scale = candidate; break; }
  // A unit inside solid ground (an obstacle that just turned solid) may move towards the nearest open ground, and nowhere else.
  const exit = scale === 0 && !walkable(from, w.map, w.structures, w.units) ? freeGroundNear(w, from, radius, from) : undefined, exitGap = exit ? distance(from, exit) : 0;
  const open = (p: Point) => scale === 0 ? walkable(p, w.map, w.structures, w.units) || !!exit && distance(p, exit) < exitGap : bodyFits(p, radius * scale, w.map, w.structures, w.units, Math.min(room, radius * scale));
  const sweep = (a: Point, b: Point): Point => {
    const count = Math.max(1, Math.ceil(distance(a, b) / SWEEP_STEP));
    let last = a;
    for (let i = 1; i <= count; i++) {
      const p = i === count ? b : { x: a.x + (b.x - a.x) * i / count, z: a.z + (b.z - a.z) * i / count };
      if (!open(p) || blockingGate(w, last, p)) return last;
      last = p;
    }
    return last;
  };
  let end = sweep(from, target);
  if (end !== target) {
    // Blocked part way: slide along whatever is open for what is left of the step. Walls are rarely axis aligned (the gate walls run on the diagonal), so besides the two axes it tries turns of up to a right angle either side, and keeps the one that gets nearest the target.
    const rest = { x: target.x - end.x, z: target.z - end.z }, length = Math.hypot(rest.x, rest.z);
    let best = end, bestGap = distance(end, target) - 1e-9;
    const tries: Point[] = [{ x: end.x + rest.x, z: end.z }, { x: end.x, z: end.z + rest.z }];
    for (const turn of SLIDE_TURNS) {
      const cos = Math.cos(turn), sin = Math.sin(turn), reach = length * Math.max(cos, 0.35);
      tries.push({ x: end.x + (rest.x * cos - rest.z * sin) / length * reach, z: end.z + (rest.x * sin + rest.z * cos) / length * reach });
    }
    for (const side of tries) {
      const reached = sweep(end, side), gap = distance(reached, target);
      if (gap < bestGap) { best = reached; bestGap = gap; }
    }
    end = best;
  }
  unit.x = end.x; unit.z = end.z;
  return end;
}

/** The open ground nearest to `near` where a body of `radius` fits and that connects to `from` (default: the Map's main ground). Undefined when nothing within 24 m fits. */
export function freeGroundNear(w: World, near: Point, radius: number, from?: Point, structureRoom = radius): Point | undefined {
  const start = projectWalkable(near, w.map, w.structures, w.units, from);
  const ok = (p: Point) => bodyFits(p, radius, w.map, w.structures, w.units, structureRoom) && (!from || connectedOnGround(from, p, w.map, w.structures, w.units));
  if (ok(start)) return start;
  const bearing = Math.atan2(near.z - start.z, near.x - start.x);
  for (let ring = 0.5; ring <= 24; ring += 0.5) {
    const count = Math.max(8, Math.ceil(ring * 8));
    let best: Point | undefined, bestGap = Infinity;
    for (let i = 0; i < count; i++) {
      const angle = bearing + i / count * Math.PI * 2, p = { x: start.x + Math.cos(angle) * ring, z: start.z + Math.sin(angle) * ring };
      if (!ok(p)) continue;
      const gap = distance(p, near);
      if (gap < bestGap) { best = p; bestGap = gap; }
    }
    if (best) return best;
  }
  return undefined;
}

/**
 * Puts a unit at `near`, or at the nearest open ground where its body fits when that is blocked: spawns, respawns, a unit stepping out of a tower and
 * units standing in an obstacle that has just become solid. This is the only teleport; walking is `moveUnit`.
 */
export function placeUnit(w: World, unit: Unit, near: Point): Point {
  const radius = hasBody(unit) || unit.garrison !== undefined ? statsFor(w, unit.kind).radius : 0;
  // Kingdom: walls can close ground off, so a unit stays on the side it is put, not on the Map's main ground.
  const free = radius > 0 ? (w.kingdom && freeGroundNear(w, near, radius, near)) || freeGroundNear(w, near, radius) : undefined;
  const at = free ?? projectWalkable(near, w.map, w.structures, w.units);
  unit.x = at.x; unit.z = at.z;
  return at;
}

/** `placeUnit` for ground that is on the same side of a wall as `from`: a body pushed out of new walls, or a man leaving a Tower. */
export function placeBeside(w: World, unit: Unit, near: Point, from: Point): Point {
  const at = freeGroundNear(w, near, statsFor(w, unit.kind).radius, from) ?? projectWalkable(near, w.map, w.structures, w.units, from);
  unit.x = at.x; unit.z = at.z;
  return at;
}

/** Sets a unit's place with no ground test: a man in a Tower stands inside its footprint, and a wall piece cut back keeps to its line. */
export function stationUnit(unit: Unit, at: Point) {
  unit.x = at.x; unit.z = at.z;
}

/**
 * A unit whose body ended up overlapping blocked ground by any other cause (a Gate rebuilt on top of it, an obstacle that turned solid)
 * glides towards the nearest open ground, a short step a tick, so it walks out and never jumps. Returns true when it moved.
 */
export function settleUnit(w: World, unit: Unit): boolean {
  if (!hasBody(unit)) return false;
  const body = statsFor(w, unit.kind).radius, radius = w.kingdom && squeezes(unit.kind) ? Math.min(body, WEDGED_RADIUS) : body, here = { x: unit.x, z: unit.z };
  if (bodyFits(here, radius, w.map, w.structures, w.units, Math.min(radius, SIEGE_ROOM))) return false;
  const free = freeGroundNear(w, here, radius, here);
  if (!free) return false;
  const gap = distance(here, free);
  const step = Math.min(1, GLIDE_STEP / (gap || 1));
  const moved = moveUnit(w, unit, { x: here.x + (free.x - here.x) * step, z: here.z + (free.z - here.z) * step }, { structureRoom: Math.min(radius, SIEGE_ROOM) });
  return distance(moved, here) > 1e-9;
}

/** Where a unit's spot or goal really is: `p` when a body fits there, else the nearest open ground where it does (a slot that falls in a wall or rock moves out of it). */
export function slotGround(w: World, p: Point, unit: Unit, structureRoom?: number): Point {
  const radius = statsFor(w, unit.kind).radius, room = structureRoom ?? radius;
  if (bodyFits(p, radius, w.map, w.structures, w.units, room)) return p;
  // A slot in a wall or rock asks the same question again each time its Regiment is ordered (nine blocked slots in ten in a match repeat an earlier one), and the search for the nearest open ground is the dearest
  // thing an order does (#220). The answer depends only on the arguments and what `groundQueryKey` names, so it is remembered under that key; any change of the grid or the blockers is a new key.
  const key = groundQueryKey(unit, w.map, w.structures, w.units);
  if (key === undefined) return searchSlotGround(w, p, unit, radius, room);
  const full = `${key}|${p.x}|${p.z}|${radius}|${room}`, remembered = slotGroundMemory.get(full);
  if (remembered) {
    if (!projectionModeIsFast()) { const again = searchSlotGround(w, p, unit, radius, room); if (!Object.is(again.x, remembered.x) || !Object.is(again.z, remembered.z)) throw new Error(`slot memory differs at ${p.x},${p.z}`); }
    return { x: remembered.x, z: remembered.z };
  }
  const found = searchSlotGround(w, p, unit, radius, room);
  if (slotGroundMemory.size >= SLOT_MEMORY_LIMIT) slotGroundMemory.clear();
  slotGroundMemory.set(full, { x: found.x, z: found.z });
  return found;
}
const SLOT_MEMORY_LIMIT = 20000, slotGroundMemory = new Map<string, Point>();
function searchSlotGround(w: World, p: Point, unit: Unit, radius: number, room: number): Point {
  return freeGroundNear(w, p, radius, unit, room) ?? projectWalkable(p, w.map, w.structures, w.units, unit);
}
