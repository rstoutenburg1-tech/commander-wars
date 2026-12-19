import { changeCohesion, distance, enemies, noteFrom, orderRegiment, type Point, type Regiment, type Unit, type World } from '../core';
import { hasUnitFlag, isTroopDefinition, statsFor } from '../units';
import { updateRegimentGoals } from './regiment-movement';

/**
 * Routing (#150, ADR 0010). A Regiment whose cohesion reaches zero breaks: it drops its formation and runs toward its own
 * Keep on an ordinary Retreat order (the normal path, at the Retreat order's speed), refuses orders and fights no one, until
 * it rallies: `routing.rallySeconds` with no enemy within `routing.quietRadius` of any of its soldiers, or
 * `routing.heroRallySeconds` when its hero is within `routing.heroRadius` of one of them. It then holds where it stands,
 * re-forms facing back the way it came and has `routing.ralliedCohesion` cohesion. Routing soldiers take
 * `routing.rearDamageMultiplier` damage from behind. AI Regiments obey the same rule. All numbers are Balance data.
 *
 * This file writes no positions: the soldiers run through the ordinary movement code.
 */
export const isRouting = (regiment: Pick<Regiment, 'routing'> | undefined) => regiment?.routing === true;

/** True for a troop whose Regiment is routing. */
export function inRoutingRegiment(w: World, unit: Unit) {
  return isTroopDefinition(unit.kind) && isRouting(w.regiments.find(r => r.team === unit.team && r.index === unit.regiment));
}

export type HitSide = 'front' | 'flank' | 'rear';
/** Where a blow comes from, seen from a soldier facing `facing`: the front and rear arcs mirror each other (`frontalCosThreshold`). */
export function hitSide(w: World, victim: Point, attacker: Point, facing: number): HitSide {
  const cos = Math.cos(Math.atan2(attacker.x - victim.x, attacker.z - victim.z) - facing), threshold = w.balance.tuning.combat.frontalCosThreshold;
  return cos > threshold ? 'front' : cos < -threshold ? 'rear' : 'flank';
}

/**
 * A blow on a soldier of Regiment `r` (not garrisoned) from `attacker`: the cohesion it costs and, while routing, the damage
 * multiplier. A formed Regiment loses `cohesion.flankHitLoss` or `cohesion.rearHitLoss` per blow on its flank or rear (sides
 * as for its facing). A routing soldier has no formation (no frontal cover, no flank penalty; combat.ts skips both) and
 * takes `routing.rearDamageMultiplier` from behind, behind being where its own back is: it faces the way it runs.
 */
export function formationBlow(w: World, r: Regiment, victim: Unit, attacker: Point): number {
  if (isRouting(r)) return hitSide(w, victim, attacker, victim.facing) === 'rear' ? w.balance.routing.rearDamageMultiplier : 1;
  const side = hitSide(w, victim, attacker, r.facing);
  if (side !== 'front') changeCohesion(w, r, side === 'rear' ? 'rearHit' : 'flankHit', { by: -(side === 'rear' ? w.balance.cohesion.rearHitLoss : w.balance.cohesion.flankHitLoss) }, () => noteFrom(r, attacker));
  return 1;
}

/**
 * The hero counts as near when it stands within `routing.heroRadius` of any of the Regiment's soldiers. A hero placed inside
 * the Regiment's formation (#143) stands among its soldiers, so it always counts; this needs no field from that change and
 * works the same whether or not it has landed.
 */
function heroNear(w: World, r: Regiment, troops: readonly Unit[]) {
  const hero = w.units.find(u => u.team === r.team && u.hp > 0 && hasUnitFlag(u.kind, 'hero'));
  return !!hero && troops.some(u => distance(u, hero) <= w.balance.routing.heroRadius);
}
/**
 * True when an enemy is within `routing.quietRadius` of any of the soldiers: any hostile unit but a gate (troops, also in a
 * tower, heroes, the boss, a Keep). The boss counts: Regiments it mauled rallied beside it and were broken again.
 */
function enemyNear(w: World, r: Regiment, troops: readonly Unit[]) {
  const radius = w.balance.routing.quietRadius;
  const threats = w.units.filter(u => u.hp > 0 && !hasUnitFlag(u.kind, 'gate') && enemies(w, r.team, u.team));
  return threats.some(e => { const reach = radius + statsFor(w, e.kind).radius; return troops.some(u => Math.abs(u.x - e.x) <= reach && Math.abs(u.z - e.z) <= reach && distance(u, e) <= reach); });
}

function rally(w: World, r: Regiment) {
  delete r.routing; delete r.routingQuietSince;
  changeCohesion(w, r, 'rally', { to: w.balance.routing.ralliedCohesion });
  // It ran toward home on a heading set when it broke: it turns about and re-forms facing back the way it came.
  const facing = r.facing + Math.PI;
  orderRegiment(w, r.team, r.index, 'hold');
  r.facing = Math.atan2(Math.sin(facing), Math.cos(facing));
  updateRegimentGoals(w, r, { reform: true });
}

/**
 * One tick of the routing rule for Regiment `r`, before its cohesion update (stepRegiments). Returns true while it is routing
 * and on the tick it rallies: then its cohesion is set, not updated.
 * A routing or zero-cohesion Regiment with no soldier left stops routing, holds and is set to the rallied cohesion, so its
 * next recruits do not break the moment they arrive.
 */
export function updateRouting(w: World, r: Regiment): boolean {
  const living = w.units.filter(u => u.hp > 0 && u.team === r.team && u.regiment === r.index && isTroopDefinition(u.kind));
  if (!living.length) {
    if (isRouting(r)) { delete r.routing; delete r.routingQuietSince; orderRegiment(w, r.team, r.index, 'hold'); }
    if (r.cohesion <= 0) changeCohesion(w, r, 'rally', { to: w.balance.routing.ralliedCohesion });
    return false;
  }
  const field = living.filter(u => u.garrison === undefined);
  if (!isRouting(r)) {
    if (r.cohesion > 0 || !field.length) return false;
    r.routing = true;
    changeCohesion(w, r, 'rout', { to: 0 });
    orderRegiment(w, r.team, r.index, 'retreat');
  }
  if (r.cohesion !== 0) changeCohesion(w, r, 'rout', { to: 0 });
  if (enemyNear(w, r, field)) { delete r.routingQuietSince; return true; }
  r.routingQuietSince ??= w.time;
  const needed = heroNear(w, r, field) ? w.balance.routing.heroRallySeconds : w.balance.routing.rallySeconds;
  if (w.time - r.routingQuietSince + 1e-9 >= needed) rally(w, r);
  return true;
}
