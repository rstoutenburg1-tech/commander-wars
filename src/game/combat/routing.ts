import { changeCohesion, distance, enemies, orderRegiment, type Point, type Regiment, type Unit, type World } from '../core';
import { hasUnitFlag, isTroopDefinition, statsFor } from '../units';
import { anyUtilitySwitch } from '../balance';
import { updateRegimentGoals } from './regiment-movement';
import { invalidateDecisionPass } from '../behaviour';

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
  return isTroopDefinition(unit.kind) && !unit.waiting && isRouting(w.regiments.find(r => r.team === unit.team && r.index === unit.regiment));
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
export function formationBlow(w: World, r: Regiment, victim: Unit, attacker: Point, ranged = false): number {
  if (victim.waiting) return 1; // a waiting recruit is not Routing and has no formation to lose Cohesion in (#180)
  if (isRouting(r)) return hitSide(w, victim, attacker, victim.facing) === 'rear' ? w.balance.routing.rearDamageMultiplier : 1;
  const side = hitSide(w, victim, attacker, r.facing);
  // A blow to the rear makes the Regiment decide again on its next step, with no commit time (ADR 0014, Stability); state only while a Behaviour switch is on.
  if (side === 'rear' && anyUtilitySwitch(w.balance.utility)) r.redecide = true;
  // Fire from afar (arrows, muskets, tower, Keep and catapult shots, #181): it costs Cohesion only from within `cohesion.hitRange` of the struck troop, and at most once per `cohesion.hitInterval`.
  const c = w.balance.cohesion;
  if (side !== 'front' && ranged) {
    if (distance(victim, attacker) > c.hitRange || r.hitLossAt !== undefined && w.time - r.hitLossAt < c.hitInterval) return 1;
    r.hitLossAt = w.time;
  }
  if (side !== 'front') changeCohesion(w, r, side === 'rear' ? 'rearHit' : 'flankHit', { by: -(side === 'rear' ? w.balance.cohesion.rearHitLoss : w.balance.cohesion.flankHitLoss) }, () => ({ from: { x: attacker.x, z: attacker.z }, distance: distance(victim, attacker) }));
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

/** When each Regiment broke, for the maximum rout time. Rules-side only: nothing here goes on the wire (#178). */
const routedAt = new WeakMap<Regiment, number>();

/** Home (#178, ADR 0010): inside the walls of the Regiment's own base (the square the base wall line encloses, gap included), or within `routing.homeRadius` of its Keep when the Map has no base wall. */
export function isHome(w: World, team: number, p: Point): boolean {
  const territory = w.map.territories[team];
  if (w.map.fortifications?.find(f => f.territory === team)?.baseWall.length && territory) {
    // The wall runs along the edges of the base square; its gap (at the lane mouth) is where the Gate is, so the mouth is home too.
    const { x, z, half } = territory.base;
    return Math.abs(p.x - x) <= half && Math.abs(p.z - z) <= half;
  }
  const keep = w.units.find(u => u.team === team && u.kind === 'base' && u.hp > 0) ?? territory?.base;
  return !!keep && distance(p, keep) <= w.balance.routing.homeRadius;
}
/** True when at least `routing.homeShare` of the troops stand home. */
const atHome = (w: World, r: Regiment, troops: readonly Unit[]) => troops.length > 0 && troops.filter(u => isHome(w, r.team, u)).length >= w.balance.routing.homeShare * troops.length;

/** The heading a Regiment rallied at base takes: toward the nearest enemy within the quiet radius, else the nearest own Gate; undefined when there is neither. */
function baseFacing(w: World, r: Regiment, troops: readonly Unit[]): number | undefined {
  const centre = { x: troops.reduce((sum, u) => sum + u.x, 0) / troops.length, z: troops.reduce((sum, u) => sum + u.z, 0) / troops.length };
  let best: Point | undefined, bestDistance = Infinity;
  for (const e of w.units) if (e.hp > 0 && !hasUnitFlag(e.kind, 'gate') && enemies(w, r.team, e.team) && distance(centre, e) <= w.balance.routing.quietRadius && distance(centre, e) < bestDistance) { best = e; bestDistance = distance(centre, e); }
  if (!best) for (const gate of w.map.gates) if (gate.territory === r.team && distance(centre, gate) < bestDistance) { best = gate; bestDistance = distance(centre, gate); }
  return best ? Math.atan2(best.x - centre.x, best.z - centre.z) : undefined;
}

/**
 * Self-defence of a Routing troop (#179, ADR 0010): the melee enemy it strikes back at, or undefined. Only a melee target already in reach
 * (`gap <= reach`, the caller passes the gap test) is taken, so it never chases and keeps running when no one qualifies. Two cases qualify:
 * it is home (`isHome`: the base, or `routing.homeRadius` of the Keep without a wall) or within `routing.musterRadius` of the Territory's muster point (any enemy in reach), or the enemy is a melee troop that has it as its target and
 * either runs faster than it does (its retreat speed) or the troop is blocked (`navigationStuck`).
 */
export function routingSelfDefence(w: World, u: Unit, candidates: readonly Unit[], gap: (t: Unit) => number, reach: number): Unit | undefined {
  // Home (owner decision 2026-12-18): the whole base as `isHome` has it, or the Territory's muster point within `routing.musterRadius`.
  const muster = w.map.territories[u.team]?.rally;
  const atKeep = isHome(w, u.team, u) || !!muster && distance(u, muster) <= w.balance.routing.musterRadius;
  const runSpeed = u.speed * w.balance.tuning.combat.retreatSpeedMultiplier;
  let best: Unit | undefined, bestGap = Infinity;
  for (const t of candidates) {
    const g = gap(t);
    if (g > reach || g >= bestGap) continue;
    if (!atKeep) {
      const struck = (t.target === u.id || t.autoTarget === u.id) && isTroopDefinition(t.kind) && t.range < w.balance.tuning.combat.meleeReach;
      if (!struck || !(t.speed > runSpeed || u.navigationStuck)) continue;
    }
    best = t; bestGap = g;
  }
  return best;
}

/** The recruits that waited out the rout are plain members again: the hold order and re-form that follow give them their slots (#180). */
function admitRecruits(w: World, r: Regiment) {
  for (const u of w.units) if (u.waiting && u.team === r.team && u.regiment === r.index) { delete u.waiting; u.tactical = false; u.autoTarget = undefined; u.target = undefined; }
  invalidateDecisionPass(w); // who is waiting, and so who is a troop or an enemy, has changed under a Behaviour pass (#220)
}
/** Marks the troops of a wave raised into Regiment `r` as waiting recruits (#180). Call when `r` is Routing. */
export function markRecruits(w: World, r: Regiment, ids: ReadonlySet<number>) {
  for (const u of w.units) if (ids.has(u.id) && u.team === r.team && u.regiment === r.index && isTroopDefinition(u.kind)) { u.waiting = true; u.tactical = true; u.order = 'hold'; u.goal = { x: u.x, z: u.z }; }
}

/** How a rally ends: `base` faces the nearest enemy or Gate, `field` turns about, `stand` (a Regiment that broke but never ran, #188) keeps its facing. */
export type RallyMode = 'base' | 'field' | 'stand';
/** The step on which a Regiment rallied through the Behaviour loop (#188): `updateRouting` reads it so the rally step skips Cohesion recovery, as the old rally step did. */
const rallyStep = new WeakMap<Regiment, number>();

function rally(w: World, r: Regiment, mode: RallyMode, troops: readonly Unit[]) {
  delete r.routing; delete r.routingQuietSince; routedAt.delete(r);
  admitRecruits(w, r);
  changeCohesion(w, r, 'rally', { to: w.balance.routing.ralliedCohesion });
  // In the field it ran toward home on a heading set when it broke: it turns about and re-forms facing back the way it came.
  // At base it faces the nearest enemy or Gate instead.
  const facing = mode === 'stand' ? r.facing : (mode === 'base' ? baseFacing(w, r, troops) : undefined) ?? r.facing + Math.PI;
  orderRegiment(w, r.team, r.index, 'hold');
  r.facing = Math.atan2(Math.sin(facing), Math.cos(facing));
  updateRegimentGoals(w, r, { reform: true });
}

const livingTroops = (w: World, r: Regiment) => w.units.filter(u => u.hp > 0 && u.team === r.team && u.regiment === r.index && isTroopDefinition(u.kind) && !u.waiting);

/**
 * The rally rules of ADR 0010 and its amendments read for Regiment `r` without changing anything (#188, the Rally ready Consideration). `ready` is true when a rule holds
 * now: enough of the troops home (`routing.homeShare`), the rout older than `routing.maxSeconds`, or the quiet time (`rallySeconds`, or `heroRallySeconds` with the hero near)
 * with no enemy within `routing.quietRadius`. `ramp` is how near the nearest of the three is, 0 to 1 (1 only when ready); `atBase` is the home share rule.
 * The quiet clock is read as `updateRouting` would set it this step (it does not write `routingQuietSince`). A Regiment that is not routing is read for home only
 * (it has no rout clock and no quiet time).
 */
export function rallyReading(w: World, r: Regiment): { ready: boolean; ramp: number; atBase: boolean } {
  const b = w.balance.routing;
  const field = livingTroops(w, r).filter(u => u.garrison === undefined);
  if (!field.length) return { ready: false, ramp: 0, atBase: false };
  const home = field.filter(u => isHome(w, r.team, u)).length;
  const atBase = home >= b.homeShare * field.length;
  let ramp = b.homeShare > 0 ? home / (b.homeShare * field.length) : 1;
  let ready = atBase;
  if (isRouting(r)) {
    const broke = routedAt.get(r) ?? w.time, age = w.time - broke;
    if (age + 1e-9 >= b.maxSeconds) ready = true;
    if (b.maxSeconds > 0 && age / b.maxSeconds > ramp) ramp = age / b.maxSeconds;
    if (!enemyNear(w, r, field)) {
      const quiet = w.time - (r.routingQuietSince ?? w.time), needed = heroNear(w, r, field) ? b.heroRallySeconds : b.rallySeconds;
      if (quiet + 1e-9 >= needed) ready = true;
      if (needed > 0 && quiet / needed > ramp) ramp = quiet / needed;
    }
  }
  return { ready, ramp: ready ? 1 : ramp < 0 ? 0 : ramp, atBase };
}

/** The Behaviour `rout` (#188): the Regiment breaks as ADR 0010 has it. The caller (`decideRegiment`) keeps the standing order and sets the Behaviour. */
export function startRout(w: World, r: Regiment) {
  r.routing = true; routedAt.set(r, w.time);
  changeCohesion(w, r, 'rout', { to: 0 });
  orderRegiment(w, r.team, r.index, 'retreat');
}

/** The Behaviour `rally` (#188): the rally of ADR 0010. `stand` is for a Regiment that broke at home or beside its hero and never ran. The caller sets the Behaviour. */
export function rallyRegiment(w: World, r: Regiment, mode: RallyMode) {
  rally(w, r, mode, livingTroops(w, r).filter(u => u.garrison === undefined));
  rallyStep.set(r, w.time);
}

/**
 * One tick of the routing rule for Regiment `r`, before its cohesion update (stepRegiments). Returns true while it is routing
 * and on the tick it rallies: then its cohesion is set, not updated.
 * A routing or zero-cohesion Regiment with no soldier left stops routing, holds and is set to the rallied cohesion, so its
 * next recruits do not break the moment they arrive.
 */
export function updateRouting(w: World, r: Regiment): boolean {
  const living = w.units.filter(u => u.hp > 0 && u.team === r.team && u.regiment === r.index && isTroopDefinition(u.kind) && !u.waiting);
  if (!living.length) {
    if (isRouting(r)) { delete r.routing; delete r.routingQuietSince; routedAt.delete(r); admitRecruits(w, r); orderRegiment(w, r.team, r.index, 'hold'); }
    if (r.cohesion <= 0) changeCohesion(w, r, 'rally', { to: w.balance.routing.ralliedCohesion });
    return false;
  }
  const field = living.filter(u => u.garrison === undefined);
  // With `utility.switches.routing` on the Behaviour loop is the only trigger and decides every rally (#188); this function only keeps the clock and the zero Cohesion of a Routing Regiment.
  const behaviours = w.balance.utility.switches.routing;
  if (!isRouting(r)) {
    if (behaviours) return rallyStep.get(r) === w.time;
    if (r.cohesion > 0 || !field.length) return false;
    r.routing = true; routedAt.set(r, w.time);
    changeCohesion(w, r, 'rout', { to: 0 });
    orderRegiment(w, r.team, r.index, 'retreat');
  }
  if (r.cohesion !== 0) changeCohesion(w, r, 'rout', { to: 0 });
  const since = routedAt.get(r) ?? (routedAt.set(r, w.time), w.time);
  if (behaviours) {
    if (enemyNear(w, r, field)) delete r.routingQuietSince; else r.routingQuietSince ??= w.time;
    return true;
  }
  // Home: enough of the troops stand inside their own base. An enemy near does not delay it.
  if (atHome(w, r, field)) { rally(w, r, 'base', field); return true; }
  // A rout never outlasts `routing.maxSeconds`: it ends where the Regiment stands.
  if (w.time - since + 1e-9 >= w.balance.routing.maxSeconds) { rally(w, r, 'field', field); return true; }
  if (enemyNear(w, r, field)) { delete r.routingQuietSince; return true; }
  r.routingQuietSince ??= w.time;
  const needed = heroNear(w, r, field) ? w.balance.routing.heroRallySeconds : w.balance.routing.rallySeconds;
  if (w.time - r.routingQuietSince + 1e-9 >= needed) rally(w, r, 'field', field);
  return true;
}
