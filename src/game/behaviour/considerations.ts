import { allied, distance, enemies, type Point, type Regiment, type Unit, type World } from '../core';
import { hitSide, isHome, ledHero, regimentTroops } from '../combat';
import { hasUnitFlag, isArmyUnit, isRangedTroopDefinition, statsFor } from '../units';

/**
 * The Considerations of ADR 0014 (#185): each input a Regiment weighs, worked out for one Regiment from the World as a number
 * from 0 to 1. Every one is a pure function: it reads the World and writes nothing, uses `+ - * /`, comparisons, `min`, `max`
 * and `abs` (the geometry only through `distance`, `hitSide` and `isHome`, which the rules already use), and no random number.
 * Nothing here is evaluated per troop per tick: the decision loop (#186) calls `evaluateConsiderations` once per Regiment at
 * its decision cadence, and the Considerations share one `RegimentView` (its troops, centre and the enemy list), so the World
 * is scanned for it once per decision and each Consideration is one bounded pass over that view.
 *
 * Every normalising number is in Balance `utility.considerations`; the doctrine's `aggro` and `leash` and the `routing` radii are
 * read from `doctrine` and `routing`, where the rules hold them. Stance is a Balance table the scorer reads, not a Consideration,
 * and ammunition is dropped, since no kind has any (ADR 0014, "Considerations").
 */

export const CONSIDERATION_IDS = ['cohesion', 'strengthLeft', 'forceRatio', 'flankRearThreat', 'enemyProximity', 'distanceToBase', 'heroNear', 'underFireWithoutReply'] as const;
export type ConsiderationId = typeof CONSIDERATION_IDS[number];

const clamp01 = (x: number) => x < 0 ? 0 : x > 1 ? 1 : x;

/** What the Considerations of one Regiment share, built once per decision. */
export interface RegimentView {
  /** `regimentTroops`: formed, alive, not garrisoned, not detached. */
  troops: readonly Unit[];
  /** The mean position of `troops`; undefined when there are none. */
  centre: Point | undefined;
  /** Enemy troops and heroes (never a Structure, gate, Keep or the boss), alive, not garrisoned. */
  enemies: readonly Unit[];
}

export function regimentView(w: World, r: Regiment): RegimentView {
  const troops = regimentTroops(w, r);
  const centre = troops.length ? { x: troops.reduce((sum, u) => sum + u.x, 0) / troops.length, z: troops.reduce((sum, u) => sum + u.z, 0) / troops.length } : undefined;
  const foes = w.units.filter(u => u.hp > 0 && u.garrison === undefined && !u.waiting && isArmyUnit(u.kind) && enemies(w, r.team, u.team));
  return { troops, centre, enemies: foes };
}

/** Hit points times damage: what a unit is worth in a fight (ADR 0014). */
const power = (u: Unit) => u.hp * u.damage;

/** Cohesion: 0 at Cohesion 0, 1 at 100. */
export function cohesion(_w: World, r: Regiment): number { return clamp01(r.cohesion / 100); }

/**
 * Strength left: 0 with no troops, 1 as strong as it has been. `peak` is the most troops the Regiment has had since it formed;
 * the rules do not keep it yet (the decision loop, #186, adds that state), so the caller passes it. A peak below the present count is 1.
 */
export function strengthLeft(w: World, r: Regiment, peak: number, view = regimentView(w, r)): number {
  const now = view.troops.length;
  return now <= 0 ? 0 : peak <= now ? 1 : now / peak;
}

/**
 * Force ratio: own power over own plus enemy power of the troops and heroes within `forceRadius` of the Regiment's centre, own side
 * including allied Regiments. 0 outnumbered to nothing, 0.5 even, 1 with no enemy near; 0 for a Regiment with no troops.
 */
export function forceRatio(w: World, r: Regiment, view = regimentView(w, r)): number {
  const centre = view.centre;
  if (!centre) return 0;
  const radius = w.balance.utility.considerations.forceRadius;
  let own = 0, foe = 0;
  for (const u of w.units) {
    if (u.hp <= 0 || u.garrison !== undefined || u.waiting || !isArmyUnit(u.kind) || !allied(w, r.team, u.team)) continue;
    if (distance(u, centre) <= radius) own += power(u);
  }
  for (const e of view.enemies) if (distance(e, centre) <= radius) foe += power(e);
  return own + foe <= 0 ? 1 : own / (own + foe);
}

/**
 * Flank or rear threat: 0 none, 1 all the enemy power near is behind it. Enemy power within `forceRadius` of the centre in the
 * arcs of the Regiment's facing (`hitSide`): the rear counts in full, a flank `flankThreatWeight`, the front not at all, over all
 * the enemy power within `forceRadius`. 0 with none.
 */
export function flankRearThreat(w: World, r: Regiment, view = regimentView(w, r)): number {
  const centre = view.centre;
  if (!centre) return 0;
  const { forceRadius, flankThreatWeight } = w.balance.utility.considerations;
  let total = 0, behind = 0;
  for (const e of view.enemies) {
    if (distance(e, centre) > forceRadius) continue;
    const p = power(e), side = hitSide(w, centre, e, r.facing);
    total += p;
    behind += side === 'rear' ? p : side === 'flank' ? p * flankThreatWeight : 0;
  }
  return total <= 0 ? 0 : behind / total;
}

/** The enemy troop or hero nearest to any of the Regiment's troops, with that distance (ties go to the first in `w.units` order); undefined with none or with no troops. */
export function nearestEnemy(view: RegimentView, accept: (enemy: Unit) => boolean = () => true): { enemy: Unit; distance: number } | undefined {
  let best: Unit | undefined, nearest = Infinity;
  for (const e of view.enemies) if (accept(e)) for (const u of view.troops) { const d = distance(u, e); if (d < nearest) { nearest = d; best = e; } }
  return best ? { enemy: best, distance: nearest } : undefined;
}

/**
 * Enemy proximity: the nearest enemy troop or hero to any of the Regiment's troops. 1 within the doctrine's `aggro`, falling
 * linearly to 0 at `proximityFactor` times its `leash`; 0 with no enemy. `aggro` and `leash` are read from Balance `doctrine`
 * (the Regiment's own engagement setting), the one place they are read for this.
 */
export function enemyProximity(w: World, r: Regiment, view = regimentView(w, r)): number {
  const found = nearestEnemy(view);
  if (!found) return 0;
  const nearest = found.distance;
  const { aggro, leash } = w.balance.doctrine[r.engagement];
  const far = w.balance.utility.considerations.proximityFactor * leash;
  if (nearest <= aggro) return 1;
  if (far <= aggro) return 0;
  return clamp01(1 - (nearest - aggro) / (far - aggro));
}

/**
 * How far past home a point is, in metres, 0 at home. Home is as ADR 0010 has it: `isHome` (the whole base, or `routing.homeRadius`
 * of the Keep when the Map has no base wall), or within `routing.musterRadius` of the Territory's muster point.
 */
export function homeGap(w: World, team: number, p: Point): number {
  if (isHome(w, team, p)) return 0;
  const territory = w.map.territories[team];
  let gap = Infinity;
  const walled = !!w.map.fortifications?.find(f => f.territory === team)?.baseWall.length && !!territory;
  if (walled) {
    const { x, z, half } = territory.base;
    const dx = Math.abs(p.x - x) - half, dz = Math.abs(p.z - z) - half;
    gap = Math.hypot(dx > 0 ? dx : 0, dz > 0 ? dz : 0);
  } else {
    const keep = w.units.find(u => u.team === team && u.kind === 'base' && u.hp > 0) ?? territory?.base;
    if (keep) gap = distance(p, keep) - w.balance.routing.homeRadius;
  }
  const muster = territory?.rally;
  if (muster) { const g = distance(p, muster) - w.balance.routing.musterRadius; if (g < gap) gap = g; }
  return gap > 0 ? gap : 0;
}

/** Distance to base: 1 at home, falling to 0 at `homeFalloff` metres beyond it, measured from the Regiment's centre; 0 with no troops. */
export function distanceToBase(w: World, r: Regiment, view = regimentView(w, r)): number {
  if (!view.centre) return 0;
  return clamp01(1 - homeGap(w, r.team, view.centre) / w.balance.utility.considerations.homeFalloff);
}

/**
 * Hero near: 1 when the Team's hero is joined to the Regiment or within `routing.heroRadius` of any of its troops, falling
 * linearly to 0 at `heroFalloff` metres; 0 with no hero alive (or no troops).
 */
export function heroNear(w: World, r: Regiment, view = regimentView(w, r)): number {
  if (ledHero(w, r)) return 1;
  const hero = w.units.find(u => u.team === r.team && u.hp > 0 && hasUnitFlag(u.kind, 'hero'));
  if (!hero || !view.troops.length) return 0;
  let nearest = Infinity;
  for (const u of view.troops) { const d = distance(u, hero); if (d < nearest) nearest = d; }
  const near = w.balance.routing.heroRadius, far = w.balance.utility.considerations.heroFalloff;
  if (nearest <= near) return 1;
  if (far <= near) return 0;
  return clamp01(1 - (nearest - near) / (far - near));
}

/** A unit's weapon reach as combat measures it: the melee reach for a ground melee fighter, else its range. */
function weaponReach(w: World, u: Unit): number {
  const melee = hasUnitFlag(u.kind, 'hero') || hasUnitFlag(u.kind, 'ram') || u.range < w.balance.tuning.combat.meleeReach;
  return melee ? w.balance.tuning.combat.meleeReach : u.range;
}
const canHit = (w: World, from: Unit, to: Unit) => distance(from, to) - statsFor(w, to.kind).radius <= weaponReach(w, from);

/**
 * Under fire without reply: the share of the Regiment's troops that an enemy shooter (ranged troop or artillery) can hit while
 * none of the Regiment's troops can hit that shooter back. 0 none, 1 every troop.
 */
export function underFireWithoutReply(w: World, r: Regiment, view = regimentView(w, r)): number {
  if (!view.troops.length) return 0;
  const shooters = view.enemies.filter(e => (isRangedTroopDefinition(e.kind) || hasUnitFlag(e.kind, 'artillery')) && e.range >= w.balance.tuning.combat.meleeReach && !view.troops.some(u => canHit(w, u, e)));
  if (!shooters.length) return 0;
  let hit = 0;
  for (const u of view.troops) if (shooters.some(e => canHit(w, e, u))) hit++;
  return hit / view.troops.length;
}

/**
 * Every Consideration of this file for one Regiment, by name, for `Situation.considerations`. `peak` is as in `strengthLeft`. The decision loop
 * passes the `view` it already built and `only`, the names its Behaviours use, so a decision computes each one it needs once and no more; with
 * neither it returns all eight.
 */
export function evaluateConsiderations(w: World, r: Regiment, peak: number, view = regimentView(w, r), only?: ReadonlySet<string>): Record<ConsiderationId, number> {
  const out: Record<string, number> = {};
  const table: Record<ConsiderationId, () => number> = {
    cohesion: () => cohesion(w, r),
    strengthLeft: () => strengthLeft(w, r, peak, view),
    forceRatio: () => forceRatio(w, r, view),
    flankRearThreat: () => flankRearThreat(w, r, view),
    enemyProximity: () => enemyProximity(w, r, view),
    distanceToBase: () => distanceToBase(w, r, view),
    heroNear: () => heroNear(w, r, view),
    underFireWithoutReply: () => underFireWithoutReply(w, r, view),
  };
  for (const id of CONSIDERATION_IDS) if (!only || only.has(id)) out[id] = table[id]();
  return out as Record<ConsiderationId, number>;
}
