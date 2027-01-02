import { escortsCaravan, targetGap } from '../kingdom';
import { isTroopDefinition, isRangedTroopDefinition, hasUnitFlag, statsFor } from '../units';
import { distance, changeCohesion, commandRegiment, copyPoint, localPlayer, enemies, type ActionRefusal, type Unit, type World } from '../core';
import { regimentTroops, updateRegimentGoals } from './regiment-movement';
import { looseSpots } from './walking';
import { gateInTheWay } from '../structures';
import { inMerchantZone } from '../items';
import { dispatchSkillHooks } from '../abilities';
import { isEngaged } from './engagement';
import { isRouting, updateRouting } from './routing';
import { beginDecisionPass, decideRegiment, endDecisionPass, endDecisionPlan, planDecisions, stepUnitBehaviours } from '../behaviour';
export function gatherArmy(w: World, team = localPlayer(w)) {
  for (const r of w.regiments.filter(r => r.team === team)) {
    commandRegiment(w, team, r.index, 'follow');
  }
  for (const r of w.regiments.filter(r => r.team === team && r.movement === 'follow')) updateRegimentGoals(w, r);
}
/** A Catapult that is set up, or setting up, does not answer a Summon. */
export const isSetUp = (unit: Unit) => unit.setUp === 'set-up' || unit.setUp === 'setting-up';
/** Who does not answer a Summon though his Regiment does: a man of a Garrison, or on his way up to one, and a set-up Catapult. */
const staysAtSummon = (u: Unit) => u.garrison !== undefined || u.boarding !== undefined || isSetUp(u);
/** The soldiers of Regiment `index` who would answer a Summon, detached ones too. */
export const summonable = (w: World, team: number, index: number) =>
  w.units.filter(u => u.hp > 0 && u.team === team && u.regiment === index && isTroopDefinition(u.kind) && !staysAtSummon(u));
const heroOf = (w: World, team: number) => w.units.find(u => u.team === team && u.hp > 0 && hasUnitFlag(u.kind, 'hero'));
/** The Regiments a Summon reaches: the one named, or all with somebody to answer, without those that escort a Caravan. */
const summoned = (w: World, team: number, index: unknown) => w.regiments.filter(r => r.team === team &&
  (index === undefined ? !escortsCaravan(w, r) : r.index === index) && summonable(w, team, r.index).length > 0);

/** Why a Kingdom Summon (ADR 0017) is refused, of all or of the Regiment `index`; null when it is accepted, and in Classic. */
export function summonRefusal(w: World, team: number, index?: unknown): ActionRefusal | null {
  if (!w.kingdom) return null;
  if (!heroOf(w, team)) return { reason: 'hero-down', message: 'Your hero is down' };
  if (summoned(w, team, index).length) return null;
  return { reason: 'no-troops', message: index === undefined ? 'You have no troops to summon' : 'That Regiment has no troops to summon' };
}

/**
 * The hero's call: the Regiments walk once to where he stands now, as under a Move, and each man fights what is there from
 * `kingdom.summonReach` metres off it (`updateRegimentGoals`). False in Classic and when refused.
 */
export function summon(w: World, team: number, index?: number): boolean {
  if (!w.kingdom || summonRefusal(w, team, index)) return false;
  const place = copyPoint(heroOf(w, team)!), called = summoned(w, team, index);
  for (const r of called) {
    // Those who stay are detached first, so that the Regiment's order passes them by.
    for (const u of w.units) if (u.team === team && u.regiment === r.index && isTroopDefinition(u.kind) && u.garrison === undefined && staysAtSummon(u)) {
      u.tactical = true;
      // A set-up Catapult gives up the march it was on: it stays when its target falls, too.
      if (isSetUp(u)) u.goal = { x: u.x, z: u.z };
    }
    commandRegiment(w, team, r.index, 'move', place, undefined, staysAtSummon);
    r.order!.summon = true;
  }
  // All share one clump round the place.
  if (called.length > 1) {
    const spots = looseSpots(w, called.flatMap(r => regimentTroops(w, r)));
    for (const r of called) for (const u of regimentTroops(w, r)) u.spot = spots.get(u.id)!;
  }
  for (const r of called) updateRegimentGoals(w, r);
  return true;
}
export function selectedRegiments(w: World, ids: Set<number>, activeIndex: number | null = null, team = localPlayer(w)) {
  const indices = new Set(w.units.filter(u => ids.has(u.id) && u.team === team && u.hp > 0 && isTroopDefinition(u.kind) && u.garrison === undefined).map(u => u.regiment));
  if (!indices.size && activeIndex !== null) indices.add(activeIndex);
  return w.regiments.filter(r => r.team === team && indices.has(r.index));
}
export function stepRegiments(w: World, dt: number) {
  // The Behaviour loop shares what it reads of the World between Regiments for this one pass (#220).
  beginDecisionPass(w);
  try { stepRegimentsNow(w, dt); } finally { endDecisionPass(w); endDecisionPlan(w); }
}
function stepRegimentsNow(w: World, dt: number) {
  planDecisions(w);
  const byId = new Map(w.units.map(u => [u.id, u]));
  for (const [slot, r] of w.regiments.entries()) {
    // The Behaviour loop (ADR 0014): after stepAI, before this Regiment's own goals update.
    decideRegiment(w, r, slot);
    const troops = updateRegimentGoals(w, r);
    // Cohesion at zero breaks the Regiment before any recovery; a routing Regiment's cohesion stays at zero until it rallies (#150, routing.ts).
    // What follows is Cohesion recovery, which a Kingdom Regiment does not have (ADR 0017).
    if (updateRouting(w, r) || !troops.length || w.kingdom) continue;
    const hero = w.units.find(u => u.team === r.team && hasUnitFlag(u.kind, 'hero') && u.hp > 0);
    const firing = new Set(troops.filter(u => {
      // Artillery (#151) firing from its range is in position too.
      if (!isRangedTroopDefinition(u.kind) && !hasUnitFlag(u.kind, 'artillery') || u.order === 'move' || u.order === 'retreat' || inMerchantZone(u, w.map)) return false;
      const valid = (t: typeof u) => t.hp > 0 && enemies(w, u.team, t.team) && !inMerchantZone(t, w.map);
      const exact = byId.get(u.target ?? -1), tracked = byId.get(u.autoTarget ?? -1);
      let target = exact && valid(exact) ? exact : tracked && valid(tracked) ? tracked : undefined;
      if (target) {
        const barrier = gateInTheWay(w, u, target, [target.garrison ?? -1, hasUnitFlag(target.kind, 'gate') ? target.id : -1]);
        if (barrier) target = enemies(w, u.team, barrier.team) ? barrier : undefined;
      }
      return target && targetGap(w, u, target) <= u.range + 1e-6;
    }).map(u => u.id));
    // A soldier firing from its weapon reach is in position, not a straggler.
    const moving = troops.some(u => !firing.has(u.id) && distance(u, u.goal) > w.balance.tuning.regiments.movingDestinationThreshold);
    const nearHero = !!hero && distance(hero, r.anchor) < w.balance.tuning.regiments.heroCohesionRadius;
    let skillRecovery = 0;
    dispatchSkillHooks('cohesionRecovery', (_id, hook) => {
      const contribution = hook({ world: w, player: w.players[r.team], moving, nearHero });
      if (contribution !== undefined) skillRecovery += contribution;
    });
    // Cohesion falls only with losses and blows (casualties, the hero's death, charges, blows to the flank and rear) and
    // recovers only out of combat (#150, ADR 0010). Soldiers away from their spots cost none.
    const recovery = isEngaged(r, w.time) ? 0 : (!moving || nearHero ? w.balance.cohesion.recovery : w.balance.tuning.regiments.disciplineRecoveryPerRank) + skillRecovery;
    changeCohesion(w, r, 'recovery', { by: dt * recovery });
  }
  // Siege engines and AI heroes choose after every Regiment's goals are set (#219).
  stepUnitBehaviours(w);
}
