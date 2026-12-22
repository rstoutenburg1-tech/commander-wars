import { isTroopDefinition, isRangedTroopDefinition, hasUnitFlag, statsFor } from '../units';
import { distance, changeCohesion, commandRegiment, localPlayer, enemies, type World } from '../core';
import type { Formation } from './formation-definitions';
import { updateRegimentGoals } from './regiment-movement';
import { gateInTheWay } from '../structures';
import { inMerchantZone } from '../items';
import { dispatchSkillHooks } from '../abilities';
import { isEngaged } from './engagement';
import { isRouting, updateRouting } from './routing';
import { beginDecisionPass, decideRegiment, endDecisionPass, endDecisionPlan, planDecisions } from '../behaviour';
export function gatherArmy(w: World, team = localPlayer(w)) {
  for (const r of w.regiments.filter(r => r.team === team)) {
    commandRegiment(w, team, r.index, 'follow');
  }
  for (const r of w.regiments.filter(r => r.team === team && r.movement === 'follow')) updateRegimentGoals(w, r);
}
export function selectedRegiments(w: World, ids: Set<number>, activeIndex: number | null = null, team = localPlayer(w)) {
  const indices = new Set(w.units.filter(u => ids.has(u.id) && u.team === team && u.hp > 0 && isTroopDefinition(u.kind) && u.garrison === undefined).map(u => u.regiment));
  if (!indices.size && activeIndex !== null) indices.add(activeIndex);
  return w.regiments.filter(r => r.team === team && indices.has(r.index));
}
export function setSelectionFormation(w: World, ids: Set<number>, formation: Formation, activeIndex: number | null = null, team = localPlayer(w)) {
  if (w.winner !== null || w.players[team].eliminated) return;
  for (const r of selectedRegiments(w, ids, activeIndex, team)) if (!isRouting(r)) { r.formation = formation; updateRegimentGoals(w, r, { reform: true }); }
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
    // The Behaviour loop (ADR 0014): after stepAI, before this Regiment's own goals update. Nothing happens with every Balance switch off.
    decideRegiment(w, r, slot);
    const troops = updateRegimentGoals(w, r);
    // Cohesion at zero breaks the Regiment before any recovery; a routing Regiment's cohesion stays at zero until it rallies (#150, routing.ts).
    if (updateRouting(w, r) || !troops.length) continue;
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
      return target && distance(u, target) - statsFor(w, target.kind).radius <= u.range + 1e-6;
    }).map(u => u.id));
    // A soldier firing from its weapon reach is in position, not a straggler.
    const moving = troops.some(u => !firing.has(u.id) && distance(u, u.goal) > w.balance.tuning.formations.movingDestinationThreshold);
    // A hero standing in the Regiment's formation (#143) is near it wherever the block stretches.
    const nearHero = !!hero && (r.hero === hero.id || distance(hero, r.anchor) < w.balance.tuning.formations.heroCohesionRadius);
    let skillRecovery = 0;
    dispatchSkillHooks('cohesionRecovery', (_id, hook) => {
      const contribution = hook({ world: w, player: w.players[r.team], moving, nearHero });
      if (contribution !== undefined) skillRecovery += contribution;
    });
    // Cohesion falls only with losses and blows (casualties, the hero's death, charges, blows to the flank and rear) and
    // recovers only out of combat (#150, ADR 0010). Soldiers away from their slots no longer cost any: every march more than
    // 7 m counted as straggling, so a long march drained a Regiment to zero and, with routing, broke it with no enemy in sight.
    const recovery = isEngaged(r, w.time) ? 0 : (!moving || nearHero ? w.balance.cohesion.recovery : w.balance.tuning.formations.disciplineRecoveryPerRank) + skillRecovery;
    changeCohesion(w, r, 'recovery', { by: dt * recovery });
  }
}
