import { boxCorners, boxDistance, boxOnBlockedGround, boxOverlapsPolygon, boxSamples, enemies, hasBody, unitFootprint, type ActionRefusal, type GroundBox, type Point, type Unit, type World } from '../core';
import { terrainHeightAt } from '../maps';
import { hasUnitFlag, isBuilderKind, isStructureUnit, statsFor } from '../units';
import { inTheWay, kingdomRefusal } from './build';
import { knownUnits } from './knowledge';
import { bareMap } from './trees';
import { isDefence, isGate, isTower, isWall, round3, type Material } from './defences';

/** What every defence is checked for, and the line geometry walls, Gates and Towers share. All pure reads. */

/** Two boxes that only touch do not overlap. */
const SKIN = 0.05;
export const boxOf = (u: Unit): GroundBox => { const footprint = unitFootprint(u)!; return { x: u.x, z: u.z, halfWidth: footprint.halfWidth, halfDepth: footprint.halfDepth, yaw: footprint.yaw ?? 0 }; };
export const buildings = (w: World, units: readonly Unit[] = w.units) => units.filter(u => u.hp > 0 && isStructureUnit(u.kind) && unitFootprint(u));
export const boxesOverlap = (a: GroundBox, b: GroundBox) => {
  const shrunk = { ...a, halfWidth: a.halfWidth - SKIN, halfDepth: a.halfDepth - SKIN };
  return boxOverlapsPolygon(shrunk, boxCorners(b));
};
/** The unit vector along a box's width: the line a wall piece or a Gate runs on. */
export const along = (yaw: number): Point => ({ x: Math.cos(yaw), z: -Math.sin(yaw) });
export const offset = (from: Point, direction: Point, metres: number): Point => ({ x: from.x + direction.x * metres, z: from.z + direction.z * metres });
/** The part of a Gate that opens. */
export const openingBox = (gate: GroundBox, halfOpening: number): GroundBox => ({ ...gate, halfWidth: halfOpening });

/** The yaw that faces toward `inside`: a defence faces home, as a classic Gate does (`sideOfGate` is positive inside). */
export function facingIn(yaw: number, at: Point, inside: Point) {
  const turned = (inside.x - at.x) * Math.sin(yaw) + (inside.z - at.z) * Math.cos(yaw) < 0 ? yaw + Math.PI : yaw;
  return round3(Math.atan2(Math.sin(turned), Math.cos(turned)));
}

/** Where lines join: the ends of the alliance's wall pieces and Gates, and the middles of its Towers. */
export function joints(w: World, seat: number): Point[] {
  const out: Point[] = [], alliance = w.players[seat].alliance;
  for (const u of buildings(w)) {
    if (w.players[u.team]?.alliance !== alliance || !isDefence(u)) continue;
    if (isTower(u)) { out.push({ x: u.x, z: u.z }); continue; }
    const box = boxOf(u), axis = along(box.yaw);
    out.push(offset(u, axis, box.halfWidth), offset(u, axis, -box.halfWidth));
  }
  return out;
}
export function snap(w: World, point: Point, places: readonly Point[]): Point {
  let best = point, gap: number = w.balance.kingdom.walls.snap;
  for (const place of places) { const d = Math.hypot(place.x - point.x, place.z - point.z); if (d <= gap) { best = place; gap = d; } }
  return best;
}

/** The end of a line: a joint near it, else the middle of the wall whose side it is near, so that a line meeting a wall leaves no gap. */
export function snapLine(w: World, seat: number, point: Point, places: readonly Point[]): Point {
  const joint = snap(w, point, places), alliance = w.players[seat].alliance;
  if (joint !== point) return joint;
  let best = point, gap: number = w.balance.kingdom.walls.snap;
  for (const u of buildings(w)) {
    if (w.players[u.team]?.alliance !== alliance || !isWall(u)) continue;
    const box = boxOf(u), d = boxDistance(point, box);
    if (d > gap || d === gap && best !== point) continue;
    const axis = along(box.yaw), on = Math.max(-box.halfWidth, Math.min(box.halfWidth, (point.x - u.x) * axis.x + (point.z - u.z) * axis.z));
    best = offset(u, axis, on); gap = d;
  }
  return best;
}

export const offMap = (w: World, box: GroundBox) => boxCorners(box).some(c => Math.abs(c.x) > w.map.size.half || Math.abs(c.z) > w.map.size.half);
/** The merchant's ground or a Deposit under the box, as its refusal. */
export function onPlace(w: World, box: GroundBox): ActionRefusal | undefined {
  const merchant = w.map.merchant;
  if (boxDistance(merchant, box) < merchant.radius + 2) return inTheWay('merchant', merchant);
  const covered = w.kingdom!.deposits.find(place => boxDistance(place, box) === 0);
  return covered && inTheWay('deposit', covered);
}
/** Height is tested on the open ground of the box only, trees or not: an end that runs into a cliff does not make it uneven. */
export function uneven(w: World, box: GroundBox) {
  if (!w.map.terrain?.heights) return false;
  const ground = bareMap(w);
  let low = Infinity, high = -Infinity;
  for (const at of boxSamples(box, 1)) {
    if (boxOnBlockedGround({ ...at, halfWidth: 0.01, halfDepth: 0.01, yaw: 0 }, ground)) continue;
    const height = terrainHeightAt(w.map, at.x, at.z); low = Math.min(low, height); high = Math.max(high, height);
  }
  return high - low > w.balance.kingdom.walls.unevenLimit;
}
export const enemiesIn = (w: World, seat: number, box: GroundBox) => knownUnits(w, seat).some(u => hasBody(u) && enemies(w, seat, u.team) && boxDistance(u, box) < statsFor(w, u.kind).radius);

/** True when a wall piece runs along on top of this wall piece or Gate, instead of meeting or crossing it. */
function runsAlong(w: World, piece: GroundBox, other: GroundBox) {
  if (Math.abs(Math.sin(piece.yaw - other.yaw)) >= Math.sin(20 * Math.PI / 180)) return false;
  const axis = along(other.yaw), across = { x: -axis.z, z: axis.x };
  const s = (piece.x - other.x) * axis.x + (piece.z - other.z) * axis.z, d = (piece.x - other.x) * across.x + (piece.z - other.z) * across.z;
  return Math.min(s + piece.halfWidth, other.halfWidth) - Math.max(s - piece.halfWidth, -other.halfWidth) > 1 && Math.abs(d) < w.balance.kingdom.walls.thickness;
}
/** Whether a wall piece would stand on a building it may not: any but walls and Towers it meets, and Gates it leaves open. */
export function wallClashes(w: World, seat: number, piece: GroundBox) {
  const alliance = w.players[seat].alliance, opening = w.balance.kingdom.gates.opening / 2;
  return buildings(w, knownUnits(w, seat)).find(u => {
    const box = boxOf(u);
    if (!isDefence(u) || w.players[u.team]?.alliance !== alliance) return boxesOverlap(piece, box);
    if (isTower(u)) return false;
    return runsAlong(w, piece, box) || isGate(u) && boxesOverlap(piece, openingBox(box, opening));
  });
}
/** Whether a Gate or Tower would stand on a building it may not. Walls and Towers it meets; a Gate's opening is kept clear of them. */
export function joinerClashes(w: World, seat: number, box: GroundBox, role: 'gate' | 'tower', replaced: ReadonlySet<Unit>) {
  const alliance = w.players[seat].alliance, opening = w.balance.kingdom.gates.opening / 2;
  return buildings(w, knownUnits(w, seat)).find(u => {
    if (replaced.has(u)) return false;
    const other = boxOf(u);
    if (!isDefence(u) || w.players[u.team]?.alliance !== alliance) return boxesOverlap(box, other);
    if (role === 'gate') return isGate(u) ? boxesOverlap(box, other) : boxesOverlap(openingBox(box, opening), other);
    return isTower(u) ? boxesOverlap(box, other) : isGate(u) && boxesOverlap(box, openingBox(other, opening));
  });
}

/** The material asked for, timber when none is, or why it cannot be had. Needs a builder and a finished Keep. */
export function defenceNeeds(w: World, seat: number, material: unknown): Material | ActionRefusal {
  const value = material ?? 'timber';
  if (value !== 'timber' && value !== 'stone') return kingdomRefusal('invalid');
  const own = w.units.filter(u => u.team === seat && u.hp > 0);
  if (!own.some(u => isBuilderKind(u.kind))) return kingdomRefusal('no-builder');
  if (!own.some(u => !u.build && hasUnitFlag(u.kind, 'keep'))) return kingdomRefusal('needs-keep');
  if (value === 'stone' && w.players[seat].tier < w.balance.kingdom.walls.stoneTier) return kingdomRefusal('needs-tier');
  return value;
}
