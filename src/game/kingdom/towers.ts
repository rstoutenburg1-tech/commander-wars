import { boxDistance, clearRoute, distance, freeGroundNear, home, placeBeside, stationUnit, type ActionRefusal, type Point, type Unit, type World } from '../core';
import { statsFor } from '../units';
import { canGarrison } from '../structures';
import { isTower } from './defences';
import { boxOf } from './defence-site';
import { tellSeat } from './notice';

/** Troops in a Tower (ADR 0016): the rules of a classic Gate tower, with no record of its own: a man is in the Tower his `garrison` names. */

/** Where the men stand in a Tower, in metres from its middle. */
const PLACES = [[-1.1, -1.1], [1.1, -1.1], [-1.1, 1.1], [1.1, 1.1]] as const;

/** A man who walked to a Tower goes in from this near its wall, in metres. */
const AT_TOWER = 2.5;

const inTower = (w: World, tower: Unit) => w.units.filter(u => u.hp > 0 && u.garrison === tower.id);

function assess(w: World, seat: number, towerId: unknown, unitId: unknown): { tower: Unit; u: Unit; men: Unit[] } | ActionRefusal {
  const tower = w.units.find(u => u.id === towerId && u.team === seat && u.hp > 0 && !u.build && isTower(u)), u = w.units.find(u => u.id === unitId && u.team === seat && u.hp > 0);
  if (!tower || !u || w.players[seat].eliminated) return { reason: 'not-yours', message: 'That needs a finished Tower and a unit of yours' };
  if (!canGarrison(u)) return { reason: 'cannot-garrison', message: 'Only archers and musketeers man a Tower' };
  if (u.garrison !== undefined) return { reason: 'garrisoned', message: 'He is in a Tower already' };
  const men = inTower(w, tower);
  // From afar he is sent to walk there: there may be room by the time he arrives.
  if (men.length >= w.balance.kingdom.towers.capacity && distance(u, tower) <= w.balance.tuning.gates.garrisonDistance) return { reason: 'tower-full', message: 'The Tower is full' };
  return { tower, u, men };
}

export function garrisonRefusal(w: World, seat: number, towerId: unknown, unitId: unknown): ActionRefusal | null {
  const found = assess(w, seat, towerId, unitId);
  return 'reason' in found ? found : null;
}

export function garrisonTower(w: World, seat: number, towerId: number, unitId: number): boolean {
  if (!w.kingdom) return false;
  const found = assess(w, seat, towerId, unitId);
  if ('reason' in found) return false;
  const { tower, u, men } = found;
  if (distance(u, tower) <= w.balance.tuning.gates.garrisonDistance) { enter(w, tower, u, men); return true; }
  delete tower.turnedAway;
  u.boarding = tower.id; u.tactical = true; delete u.spot; delete u.aim; delete u.breach; u.target = undefined; u.autoTarget = undefined; u.autoTargetAnchor = undefined; u.reacquireAfter = undefined; u.commitment = undefined;
  walkToTower(w, tower, u);
  return true;
}

function enter(w: World, tower: Unit, u: Unit, men: readonly Unit[]) {
  delete u.boarding;
  const taken = new Set(men.map(man => PLACES.findIndex(([x, z]) => man.x === tower.x + x && man.z === tower.z + z)));
  const [x, z] = PLACES.find((_, i) => !taken.has(i)) ?? PLACES[0];
  u.garrison = tower.id; u.order = 'hold'; u.target = undefined; u.autoTarget = undefined; u.autoTargetAnchor = undefined; u.reacquireAfter = undefined; u.commitment = undefined; u.tactical = true;
  clearRoute(u);
  stationUnit(u, { x: tower.x + x, z: tower.z + z }); u.goal = { x: u.x, z: u.z };
}

/** The place beside a Tower on its inner side, toward home (the men are spread along it), and open ground behind it to reach it from. */
function insideOf(w: World, tower: Unit, u: Unit): { at: Point; from: Point } {
  const base = home(w, u.team).base, gap = distance(tower, base) || 1, inward = { x: (base.x - tower.x) / gap, z: (base.z - tower.z) / gap };
  const radius = statsFor(w, u.kind).radius, out = w.balance.kingdom.towers.size / 2 + radius + 0.5, side = (u.id % 4 - 1.5) * radius * 2.2;
  const at = { x: tower.x + inward.x * out - inward.z * side, z: tower.z + inward.z * out + inward.x * side };
  const from = { x: tower.x + inward.x * (out + 3), z: tower.z + inward.z * (out + 3) };
  return { at, from: freeGroundNear(w, from, radius, from) ?? from };
}

function walkToTower(w: World, tower: Unit, u: Unit) {
  const { at, from } = insideOf(w, tower, u);
  u.order = 'move'; u.goal = freeGroundNear(w, at, statsFor(w, u.kind).radius, from) ?? at; clearRoute(u);
}

/** A man on his way to a Tower gives it up and stands where he is. */
export function standDown(u: Unit) {
  delete u.boarding; u.order = 'hold'; u.goal = { x: u.x, z: u.z }; clearRoute(u);
}

/** Once a step, after the walking: those who have reached their Tower go in; with no Tower or no room left they stand. */
export function stepBoarding(w: World) {
  for (const u of w.units) {
    if (u.boarding === undefined || u.hp <= 0) continue;
    const tower = w.units.find(t => t.id === u.boarding && t.team === u.team && t.hp > 0 && !t.build && isTower(t));
    if (!tower) { standDown(u); continue; }
    // Stood down by the walking (arrived, or crowded out) near enough to count, he is there.
    const there = boxDistance(u, boxOf(tower)) <= AT_TOWER || u.order === 'hold' && distance(u, tower) <= w.balance.tuning.gates.garrisonDistance;
    if (!there) { if (u.order === 'hold') walkToTower(w, tower, u); continue; }
    const men = inTower(w, tower);
    if (men.length < w.balance.kingdom.towers.capacity) { clearRoute(u); u.commitment = undefined; enter(w, tower, u, men); continue; }
    standDown(u);
    if (!tower.turnedAway) { tower.turnedAway = true; tellSeat(w, u.team, 'The Tower is full.'); }
  }
}

/** Puts a man of a Tower on free ground on its inner side, toward home. The caller clears his `garrison`. */
export function stepOutOfTower(w: World, u: Unit) {
  const tower = w.units.find(entry => entry.id === u.garrison);
  if (!tower) return;
  const { at, from } = insideOf(w, tower, u);
  placeBeside(w, u, at, from);
}
