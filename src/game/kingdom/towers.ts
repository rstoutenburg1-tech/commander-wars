import { boxDistance, clearRoute, distance, freeGroundNear, home, placeBeside, stationUnit, type ActionRefusal, type Point, type Unit, type World } from '../core';
import { statsFor } from '../units';
import { canGarrison } from '../structures';
import { isDefence, isGate, isWall, takesMen } from './defences';
import { boxOf } from './defence-site';
import { tellSeat } from './notice';

/**
 * A Garrison (ADR 0016): troops on a Tower, a gatehouse or a stone wall piece, with no record of its own: a man is on the building his `garrison` names
 * (a Kingdom Gate's entry lists nobody). A Tower and a gatehouse take Balance `kingdom.towers.capacity` men, a wall piece `kingdom.garrison.wallPlaces`.
 */

/** Where the men stand on a Tower, in metres from its middle along x and z, however it is turned. */
const PLACES = [[-1.1, -1.1], [1.1, -1.1], [-1.1, 1.1], [1.1, 1.1]] as const;
/** Where they stand on a gatehouse, in metres along its line from the middle: in a row on the deck over the passage, which is 4.1 m long and 0.9 m deep between the breastworks in stone and longer in timber. */
const DECK = [-1.65, -0.55, 0.55, 1.65] as const;
/** How high they stand, in metres: what the projectile effects say of either end of a shot. The deck of a gatehouse is lower than a Tower's platform. */
const PLATFORM_HEIGHT = 6.5, DECK_HEIGHT = 4.5, WALL_HEIGHT = 4.5;
/** How far from the middle of a wall piece its two places are at most, and at least however short it is, in metres. */
const WALL_SPREAD = 1.5, WALL_APART = 0.55;

/** A man who walked to a Tower goes in from this near its wall, in metres; to a gatehouse from a little farther, as he waits clear of its passage. */
const AT_TOWER = 2.5, AT_GATE = 3.75;
/** Metres from the line of a Gate at which men wait to go up and come down: nearer, one who stands there would keep it open. */
const CLEAR_OF_GATE = 4;

const nameOf = (building: Unit) => isGate(building) ? 'gatehouse' : isWall(building) ? 'wall' : 'Tower';
const roomOn = (w: World, building: Unit) => isWall(building) ? w.balance.kingdom.garrison.wallPlaces : w.balance.kingdom.towers.capacity;

/** What a man gains by standing on something: added reach in metres, the factor on his damage and the share of a blow or a stone he is spared. Classic's gate towers keep `gates`. */
export function garrisonRules(w: World): { reach: number; strength: number; cover: number; stoneCover: number } {
  if (w.kingdom) return w.balance.kingdom.garrison;
  const { rangeBonus, damageBonus, mitigation } = w.balance.gates;
  return { reach: rangeBonus, strength: damageBonus, cover: mitigation, stoneCover: mitigation };
}

/** How high a unit stands because of what it is stationed on; 0 on the ground. */
export function stationHeight(w: World, u: Unit): number {
  if (u.garrison === undefined) return 0;
  if (!w.kingdom) return PLATFORM_HEIGHT;
  if (w.gates.some(g => g.id === u.garrison)) return DECK_HEIGHT;
  return w.units.some(b => b.id === u.garrison && isWall(b)) ? WALL_HEIGHT : PLATFORM_HEIGHT;
}

function placesOn(building: Unit): Point[] {
  if (!isGate(building) && !isWall(building)) return PLACES.map(([x, z]) => ({ x: building.x + x, z: building.z + z }));
  const { yaw, halfWidth } = boxOf(building), end = Math.min(WALL_SPREAD, Math.max(WALL_APART, halfWidth / 2));
  return (isWall(building) ? [-end, end] : DECK).map(along => ({ x: building.x + along * Math.cos(yaw), z: building.z - along * Math.sin(yaw) }));
}

const inTower = (w: World, tower: Unit) => w.units.filter(u => u.hp > 0 && u.garrison === tower.id);

function assess(w: World, seat: number, towerId: unknown, unitId: unknown): { tower: Unit; u: Unit; men: Unit[] } | ActionRefusal {
  const tower = w.units.find(u => u.id === towerId && u.team === seat && u.hp > 0), u = w.units.find(u => u.id === unitId && u.team === seat && u.hp > 0);
  if (!tower || !u || w.players[seat].eliminated || !isDefence(tower)) return { reason: 'not-yours', message: 'That needs a finished stone wall, Tower or gatehouse and a unit of yours' };
  if (!takesMen(tower)) return { reason: 'no-place', message: 'Nobody can stand on a timber wall: men go on a stone wall, a Tower or a gatehouse' };
  if (tower.build) return { reason: 'unfinished', message: `The ${nameOf(tower)} is not finished` };
  if (!canGarrison(u)) return { reason: 'cannot-garrison', message: `Only archers and musketeers man a ${nameOf(tower)}` };
  if (u.garrison !== undefined) return { reason: 'garrisoned', message: 'He is up on a wall, Tower or gatehouse already' };
  const men = inTower(w, tower);
  // From afar he is sent to walk there: there may be room by the time he arrives.
  if (men.length >= roomOn(w, tower) && distance(u, tower) <= w.balance.tuning.gates.garrisonDistance) return { reason: 'tower-full', message: `The ${nameOf(tower)} is full` };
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
  delete u.kegTarget; delete u.kegSetting;
  delete tower.turnedAway;
  u.boarding = tower.id; u.tactical = true; delete u.spot; delete u.aim; delete u.breach; u.target = undefined; u.autoTarget = undefined; u.autoTargetAnchor = undefined; u.reacquireAfter = undefined; u.commitment = undefined;
  walkToTower(w, tower, u);
  return true;
}

function enter(w: World, tower: Unit, u: Unit, men: readonly Unit[]) {
  delete u.boarding; delete u.kegTarget; delete u.kegSetting;
  const places = placesOn(tower), place = places.find(p => !men.some(man => distance(man, p) < 0.1)) ?? places[0];
  u.garrison = tower.id; u.order = 'hold'; u.target = undefined; u.autoTarget = undefined; u.autoTargetAnchor = undefined; u.reacquireAfter = undefined; u.commitment = undefined; u.tactical = true;
  clearRoute(u);
  stationUnit(u, place); u.goal = { x: u.x, z: u.z };
}

/** The place beside a Tower or gatehouse on its inner side, toward home (the men are spread along it), and open ground behind it to reach it from. */
function insideOf(w: World, tower: Unit, u: Unit): { at: Point; from: Point } {
  const base = home(w, u.team).base, gap = distance(tower, base) || 1, gate = isGate(tower), wall = isWall(tower), { yaw } = boxOf(tower);
  // A Gate or a wall piece has two sides, and home may lie along its line: its inner side is square to it.
  const face = (base.x - tower.x) * Math.sin(yaw) + (base.z - tower.z) * Math.cos(yaw) < 0 ? -1 : 1;
  const inward = gate || wall ? { x: Math.sin(yaw) * face, z: Math.cos(yaw) * face } : { x: (base.x - tower.x) / gap, z: (base.z - tower.z) / gap };
  const radius = statsFor(w, u.kind).radius, half = (wall ? w.balance.kingdom.walls.thickness : w.balance.kingdom.towers.size) / 2;
  const out = gate ? CLEAR_OF_GATE : half + radius + 0.5, side = (u.id % 4 - 1.5) * radius * 2.2;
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
    const tower = w.units.find(t => t.id === u.boarding && t.team === u.team && t.hp > 0 && !t.build && takesMen(t));
    if (!tower) { standDown(u); continue; }
    // Stood down by the walking (arrived, or crowded out) near enough to count, he is there.
    const there = boxDistance(u, boxOf(tower)) <= (isGate(tower) ? AT_GATE : AT_TOWER) || u.order === 'hold' && distance(u, tower) <= w.balance.tuning.gates.garrisonDistance;
    if (!there) { if (u.order === 'hold') walkToTower(w, tower, u); continue; }
    const men = inTower(w, tower);
    if (men.length < roomOn(w, tower)) { clearRoute(u); u.commitment = undefined; enter(w, tower, u, men); continue; }
    standDown(u);
    if (!tower.turnedAway) { tower.turnedAway = true; tellSeat(w, u.team, `The ${nameOf(tower)} is full.`); }
  }
}

/** A wall piece has been cut back to make way for a Gate: its men take their places on what is left of it. */
export function resettle(w: World, piece: Unit) {
  const places = placesOn(piece);
  inTower(w, piece).forEach((u, i) => { stationUnit(u, places[i % places.length]); u.goal = { x: u.x, z: u.z }; });
}

/** Puts a man of a Garrison on free ground on its inner side, toward home. The caller clears his `garrison`. */
export function stepOutOfTower(w: World, u: Unit) {
  const tower = w.units.find(entry => entry.id === u.garrison);
  if (!tower) return;
  const { at, from } = insideOf(w, tower, u);
  placeBeside(w, u, at, from);
}
