import { centroid, clumpRadius } from '../combat';
import { allied, boxCorners, boxSamples, home, unitFootprint, type GroundBox, type Point, type Unit, type World } from '../core';
import { isTroopDefinition, statsFor, unitDefinitions, type Kind } from '../units';
import { allianceOf, canSee, pictureOf, rememberedUnit, seesAll, seesPoint } from './sight';

/**
 * What a seat may act on (ADR 0016, fog of war): orders and refusals read the World through here, so that a player, or a changed
 * client, learns nothing from them that his picture does not hold. All pure reads.
 */

const visibleSets = new WeakMap<readonly number[], Set<number>>();
/**
 * `canSee`, among those found in sight at the last step: cheap enough to ask of every candidate every step: an alliance's own, the enemies `stepSight` found
 * in sight and the attackers revealed since. A client's picture holds nothing that is not seen.
 */
export function inView(w: World, team: number, unit: Unit): boolean {
  if (!w.kingdom || w.fogged || allied(w, team, unit.team)) return true;
  const alliance = allianceOf(w, team), sight = alliance === undefined ? undefined : w.fog?.alliances[alliance];
  if (!sight) return canSee(w, team, unit);
  if (seesAll(w, alliance) || (sight.revealed[unit.id] ?? 0) > w.time + 1e-9) return true;
  let visible = visibleSets.get(sight.visible);
  if (!visible) visibleSets.set(sight.visible, visible = new Set(sight.visible));
  // And still: a step in which he leaves sight must not send anything after where he went.
  return visible.has(unit.id) && canSee(w, team, unit);
}

/**
 * The Unit an order by `seat` may name: a living own or allied one, a living enemy in sight, or an enemy building as the seat
 * remembers it (`remembered`, at the place it was seen; it may be gone). Any other id is as one that does not exist.
 */
export function orderTarget(w: World, seat: number, id: unknown): Unit | undefined {
  const unit = w.units.find(u => u.id === id && u.hp > 0);
  if (!w.kingdom || unit && (allied(w, seat, unit.team) || canSee(w, seat, unit))) return unit;
  return rememberedUnit(w, seat, id as number);
}

/**
 * Where those sent at a remembered building make for: beside where it was seen, on the side they come from, clear of its footprint.
 * The ground there is the same whether it still stands or not, so their goals say nothing about it.
 */
export function besideRemembered(w: World, seat: number, building: Unit, ids: readonly number[], regiments: readonly number[]): Point {
  const men = w.units.filter(u => u.team === seat && u.hp > 0 && (ids.includes(u.id) || regiments.includes(u.regiment) && isTroopDefinition(u.kind)));
  const footprint = unitFootprint(building), from = men.length ? centroid(men) : home(w, seat).rally;
  const out = (footprint ? Math.hypot(footprint.halfWidth, footprint.halfDepth) : 2) + clumpRadius(w, men) + 2;
  const dx = from.x - building.x, dz = from.z - building.z, length = Math.hypot(dx, dz);
  return length < 1e-6 ? { x: building.x + out, z: building.z } : { x: building.x + dx / length * out, z: building.z + dz / length * out };
}

/** A building as `team` knows it: itself while in sight, else as remembered, else undefined: it was never seen. */
export function knownPiece(w: World, team: number, unit: Unit): Unit | undefined {
  return inView(w, team, unit) ? unit : rememberedUnit(w, team, unit.id);
}

let held: { w: World; seat: number; units?: readonly Unit[] } | undefined;
/** Runs a read that changes nothing with `knownUnits` of this seat worked out at most once, however often it is asked for. */
export function withKnownUnits<T>(w: World, seat: number, read: () => T): T {
  const before = held;
  held = { w, seat };
  try { return read(); } finally { held = before; }
}

/** The Units `seat` knows of, for checks whose answer he is told: `w.units` only for a seat from which nothing is hidden. */
export function knownUnits(w: World, seat: number): readonly Unit[] {
  if (!w.kingdom || seesAll(w, allianceOf(w, seat))) return w.units;
  if (held?.w === w && held.seat === seat) return held.units ??= pictureOf(w, seat).units;
  return pictureOf(w, seat).units;
}

/** Whether `seat` sees all the ground of this box grown by `margin` metres and the widest body: nothing can then stand there unknown. */
export function groundInSight(w: World, seat: number, box: GroundBox, margin = 0): boolean {
  if (!w.kingdom || seesAll(w, allianceOf(w, seat))) return true;
  const room = margin + Math.max(...unitDefinitions().filter(d => d.category !== 'structure-unit' && !d.flags.boss).map(d => statsFor(w, d.id as Kind).radius));
  const grown = { ...box, halfWidth: box.halfWidth + room, halfDepth: box.halfDepth + room };
  return [...boxCorners(grown), ...boxSamples(grown, 2)].every(point => seesPoint(w, seat, point));
}

export type Quarry = 'seen' | 'lost' | 'gone';
/**
 * What `team` knows of the enemy an order names: `seen`; `lost`, out of sight, whether he lives or not; `gone`, seen to die.
 * In a classic match and in a client's picture he is `seen` for as long as he lives.
 */
export function quarryOf(w: World, team: number, id: number): Quarry {
  const unit = w.units.find(u => u.id === id);
  if (!w.kingdom || w.fogged) return unit && unit.hp > 0 ? 'seen' : 'gone';
  if (unit && inView(w, team, unit)) return unit.hp > 0 ? 'seen' : 'gone';
  const alliance = allianceOf(w, team);
  return seesAll(w, alliance) || w.fog?.alliances[alliance!]?.died[id] ? 'gone' : 'lost';
}

