import { isTroop, type Building, type SkillId } from './config';
import { trainableTroopKinds } from './unit-registry';
import type { Player, Unit, World } from './types';
import { distance } from './math';
import { buildingLevel, cycleCost, resourceIncome, startUpgrade, unlocked } from './economy';
import { cast } from './abilities';
import { commandRegiment } from './commands';
import { trainSkill } from './skills';
import { toggleGate, buildTower, gatePosition, garrisonUnit, leaveTower } from './gates';
import { buildOutpost } from './outposts';
import { startCraft } from './items';
import { useSupport } from './support';
import { enemies } from './match';
import { hasUnitFlag, isArmyUnit, isStructureUnit, unitDefinition } from './unit-registry';
import { skillDefinitions } from './ability-registry';
import { dispatchSkillHooks } from './ability-hooks';

const AI_SKILL_TRAINING_PROFILES = {
  rallyOpening: ['rally', 'wind', 'discipline', 'resilience', 'cleave', 'inspiration', 'martial', 'ultimate'],
  cleaveOpening: ['cleave', 'martial', 'wind', 'rally', 'resilience', 'discipline', 'inspiration', 'ultimate'],
} as const satisfies Record<string, readonly SkillId[]>;
const AI_ABILITY_USE_ORDER: readonly SkillId[] = ['wind', 'rally', 'cleave'];

function composition(w: World, p: Player, visible: Unit[]) {
  const tuning = w.balance.tuning.ai;
  const preset = p.id === 1
    ? { ...tuning.teamOneComposition }
    : p.id === 2
      ? { ...tuning.teamTwoComposition }
      : { ...tuning.otherComposition };
  const counts: Record<string, number> = Object.fromEntries(trainableTroopKinds().map(kind => [kind, preset[kind as keyof typeof preset] ?? 0]));
  const ranged = visible.filter(u => hasUnitFlag(u.kind, 'rangedTroop')).length;
  const cavalry = visible.filter(u => hasUnitFlag(u.kind, 'cavalry')).length;
  const infantry = visible.filter(u => hasUnitFlag(u.kind, 'frontline')).length;
  if (w.balance.aiDifficulties[p.difficulty].adapt) {
    if (cavalry >= tuning.cavalryAdaptThreshold && unlocked(p, 'musketeer', w.balance)) Object.assign(counts, tuning.cavalryAdaptComposition);
    else if (ranged >= tuning.rangedAdaptThreshold && unlocked(p, 'knight', w.balance)) Object.assign(counts, tuning.rangedAdaptComposition);
    else if (infantry >= tuning.infantryAdaptThreshold && infantry > ranged + cavalry) Object.assign(counts, tuning.infantryAdaptComposition);
  }
  const fallback = trainableTroopKinds().find(kind => hasUnitFlag(kind, 'frontline')) ?? trainableTroopKinds()[0];
  for (const kind of trainableTroopKinds()) if (!unlocked(p, kind, w.balance)) {
    counts[fallback] += counts[kind] ?? 0; counts[kind] = 0;
  }
  return counts;
}

function nextBuilding(w: World, p: Player, wave: ReturnType<typeof cycleCost>): Building | undefined {
  const tuning = w.balance.tuning.ai, elapsed = w.time / w.balance.aiDifficulties[p.difficulty].upgradeDelay;
  const available = (b: Building) => {
    const spec = w.balance.upgrades[b][buildingLevel(p, b) + 1];
    return spec && spec.requiresTier <= p.tier && !p.upgrades.some(j => j.building === b);
  };
  for (const b of ['forest', 'quarry', 'crafting'] as const) if (!p[b] && available(b)) return b;
  if (p.upgrades.length) return;
  if (p.goldmine < Math.min(tuning.maxResourceTier, p.tier) && available('goldmine')) return 'goldmine';
  const income = resourceIncome(w, p);
  for (const [building, resource] of [['forest', 'wood'], ['quarry', 'ore']] as const) {
    if (available(building) && (wave[resource] * tuning.waveResourceFactor > income[resource] * 60 * tuning.productionSafetyFactor || p[building] < Math.min(p.tier, tuning.maxResourceTier))) return building;
  }
  const unlockTiers = [...new Set(trainableTroopKinds().flatMap(kind => {
    const unlock = unitDefinition(kind).unlock;
    return unlock ? [Number(w.balance.tuning.economy[unlock])] : [];
  }))].sort((a, b) => a - b);
  const nextUnlockTier = unlockTiers.find(tier => p.barracks < tier);
  const firstUnlockTier = unlockTiers[0];
  if (nextUnlockTier !== undefined && available('barracks') && (nextUnlockTier === firstUnlockTier
    ? elapsed > (p.id === tuning.earlyBarracksSeat ? tuning.earlyBarracksSeatDelay : tuning.earlyBarracksDefaultDelay)
    : p.tier >= tuning.basePrerequisiteTier && elapsed > (p.id === tuning.lateBarracksSeat ? tuning.lateBarracksSeatDelay : tuning.lateBarracksDefaultDelay))) return 'barracks';
  if (p.crafting < tuning.craftingTierTwo && p.tier >= tuning.basePrerequisiteTier && elapsed > tuning.craftingTierTwoDelay && available('crafting')) return 'crafting';
  if (p.tier < tuning.maxBaseTier && elapsed > p.tier * tuning.baseTierDelay + p.id * tuning.seatUpgradeDelay && p.crafting && p.barracks >= p.tier && available('base')) return 'base';
}

function planEconomy(w: World, p: Player, visible: Unit[]) {
  const tuning = w.balance.tuning.ai;
  p.production.counts = composition(w, p, visible);
  const wave = cycleCost(p, w.balance), income = resourceIncome(w, p), building = nextBuilding(w, p, wave);
  const saving = building ? w.balance.upgrades[building][buildingLevel(p, building) + 1].cost : undefined;
  p.production.reserve = Math.max(tuning.productionReserveFloor, saving?.gold ?? 0);
  const sites = 1 + w.territories.filter(t => t.captured && t.owner === p.id && t.buildings.barracks).length;
  p.production.interval = p.upgrades.some(j => j.building === 'base') || p.gold < tuning.lowGoldProductionThreshold ||
    wave.gold * sites / w.balance.rules.spawnInterval > income.gold * tuning.productionIncomeSafetyFactor || wave.wood * sites / w.balance.rules.spawnInterval > income.wood || wave.ore * sites / w.balance.rules.spawnInterval > income.ore ? w.balance.tuning.ai.fallbackInterval : w.balance.rules.spawnInterval;
  // Save construction materials before repeating expensive troops; gold-only
  // infantry keeps reinforcements coming while the workshop/economy develops.
  if (saving) {
    const fallback = trainableTroopKinds().find(kind => hasUnitFlag(kind, 'frontline')) ?? trainableTroopKinds()[0];
    for (const resource of ['wood', 'ore'] as const) if (p[resource] < saving[resource] + wave[resource]) {
      for (const kind of trainableTroopKinds()) if (kind !== fallback && w.balance.troopCosts[kind][resource] > 0) {
        p.production.counts[fallback] += p.production.counts[kind]; p.production.counts[kind] = 0;
      }
    }
    startUpgrade(w, p.id, building!);
  }
  if (!building && !p.craft && w.time > tuning.craftDelay && p.gold > tuning.craftGoldThreshold && p.wood > tuning.craftWoodThreshold && p.ore > tuning.craftOreThreshold) startCraft(w, p.id, p.id === 2 ? 'sword' : 'armor');
}

export function stepAI(w: World, dt: number) {
  if (!w.aiEnabled) return;
  for (const p of w.players.filter(p => p.controller === 'ai')) {
    if (p.eliminated || (p.aiTimer -= dt) > 0) continue;
    const difficulty = w.balance.aiDifficulties[p.difficulty], numbers = difficulty, tuning = w.balance.tuning.ai;
    p.aiTimer = numbers.thinkInterval;
    const trainingOrder = p.id === 2 ? AI_SKILL_TRAINING_PROFILES.cleaveOpening : AI_SKILL_TRAINING_PROFILES.rallyOpening;
    const definitions = skillDefinitions();
    for (const id of trainingOrder) if (definitions.some(definition => definition.id === id)) trainSkill(w, p.id, id);
    const hero = w.units.find(u => u.team === p.id && hasUnitFlag(u.kind, 'hero') && u.hp > 0);
    const army = w.units.filter(u => u.hp > 0 && u.team === p.id && isArmyUnit(u.kind));
    const b = w.map.territories[p.id].base;
    const visible = w.units.filter(u => u.hp > 0 && enemies(w, p.id, u.team) && u.team < 4 && isArmyUnit(u.kind) && (distance(u, hero ?? b) < w.balance.tuning.ai.visionRadius || distance(u, b) < w.balance.tuning.ai.defenseVisionRadius));
    planEconomy(w, p, visible);
    const threat = w.units.find(u => u.hp > 0 && enemies(w, p.id, u.team) && u.team < 4 && isArmyUnit(u.kind) && (distance(u, b) < w.balance.rules.ai.defendRadius || distance(u, gatePosition(p.id, w.map)) < w.balance.tuning.ai.defenseVisionRadius));
    const bases = w.units.filter(u => u.hp > 0 && hasUnitFlag(u.kind, 'keep') && enemies(w, p.id, u.team));
    bases.sort((a, c) => distance(a, hero ?? b) - distance(c, hero ?? b));
    // Stable team tie-break prevents all three AIs opening on the human.
    const target = threat ?? bases.find(base => base.team === (p.id + 1) % 4) ?? bases[0];
    const retreat = hero && hero.hp < hero.maxHp * numbers.retreatHp;
    const abilityUseDefinitions = [...AI_ABILITY_USE_ORDER.flatMap(id => definitions.filter(definition => definition.id === id)), ...definitions.filter(definition => !AI_ABILITY_USE_ORDER.includes(definition.id as typeof AI_ABILITY_USE_ORDER[number]))];
    dispatchSkillHooks('aiUse', (_id, useAbility) => useAbility({ world: w, player: p, hero, visible, tactics: difficulty.tactics, cast }), abilityUseDefinitions);
    if (difficulty.tactics && hero && army.some(u => distance(u, hero) < tuning.resupplyInjuryRadius && u.hp < u.maxHp * tuning.resupplyHealthThreshold) && !w.units.some(u => u.hp > 0 && enemies(w, p.id, u.team) && (isArmyUnit(u.kind) || hasUnitFlag(u.kind, 'boss') || hasUnitFlag(u.kind, 'keep')) && distance(u, hero) < tuning.resupplyEnemyRadius)) useSupport(w, p.id, 'resupply');
    if (difficulty.tactics && hero && army.filter(u => hasUnitFlag(u.kind, 'rangedTroop')).length >= tuning.siegeRangedMinimum && w.units.some(u => u.hp > 0 && enemies(w, p.id, u.team) && isStructureUnit(u.kind) && (!hasUnitFlag(u.kind, 'gate') || !w.gates.find(g => g.id === u.id)?.open) && distance(u, hero) < tuning.siegeEnemyRadius)) useSupport(w, p.id, 'siege');
    const ready = w.time >= numbers.firstAttack && army.length >= numbers.minAttackArmy;
    const gate = w.gates.find(g => g.site === p.id)!;
    if (gate.owner === p.id && threat && gate.open && !retreat) toggleGate(w, p.id, p.id);
    if (gate.owner === p.id && (ready && !threat || retreat) && !gate.open) toggleGate(w, p.id, p.id);
    if (p.tier >= tuning.towerPrerequisiteTier && p.gold > tuning.towerGoldThreshold) buildTower(w, p.id, p.id);
    for (const u of army) {
      if (!threat && u.garrison !== undefined) leaveTower(w, u);
      if (threat && hasUnitFlag(u.kind, 'aiGarrison')) garrisonUnit(w, p.id, u.id, p.id);
    }
    for (const t of w.territories.filter(t => t.captured && t.owner === p.id)) {
      if (!t.buildings.goldmine) buildOutpost(w, t.site, 'goldmine', p.id);
      else if (!t.buildings.forest) buildOutpost(w, t.site, 'forest', p.id);
      else if (!t.buildings.quarry) buildOutpost(w, t.site, 'quarry', p.id);
      else if (!t.buildings.barracks && p.gold > tuning.outpostBarracksGoldThreshold) buildOutpost(w, t.site, 'barracks', p.id);
    }
    // Staging stays outside the neutral boss leash; automatic tracking does not
    // attack that boss without an explicit order.
    const rallyPoint = { x: w.map.arena.x + (b.x - w.map.arena.x) / 3, z: w.map.arena.z + (b.z - w.map.arena.z) / 3 };
    const goal = retreat ? { x: b.x * tuning.retreatBaseFactor, z: b.z * tuning.retreatBaseFactor } : threat ? target : ready ? w.time < numbers.baseAssault ? rallyPoint : target : undefined;
    p.aiState = retreat ? 'Recover' : threat ? 'Defend' : ready ? 'Attack' : 'Muster';
    if (!goal) continue;
    if (hero) { hero.order = retreat ? 'retreat' : 'advance'; hero.target = undefined; hero.goal = { x: goal.x, z: goal.z }; }
    const origin = hero ?? b, heading = Math.atan2(goal.x - origin.x, goal.z - origin.z);
    for (const u of army) if (isTroop(u.kind)) u.regiment = hasUnitFlag(u.kind, 'cavalry') ? 2 : hasUnitFlag(u.kind, 'frontline') ? 0 : 1;
    for (const r of w.regiments.filter(r => r.team === p.id)) {
      r.formation = r.index === 2 ? 'wedge' : threat && r.index === 0 ? 'wall' : 'line';
      r.engagement = r.index === 2 ? 'charge' : threat ? 'defensive' : 'aggressive';
      r.priority = r.index === 2 ? 'ranged' : r.index === 1 && army.some(u => unitDefinition(u.kind).unlock === 'musketeerBarracksTier') ? 'knight' : 'closest';
      const offset = retreat ? { x: 0, z: 0 } : r.index === 1 ? { x: -Math.sin(heading) * tuning.regimentOffset, z: -Math.cos(heading) * tuning.regimentOffset } : r.index === 2 ? { x: Math.cos(heading) * tuning.regimentOffset, z: -Math.sin(heading) * tuning.regimentOffset } : { x: 0, z: 0 };
      commandRegiment(w, p.id, r.index, retreat ? 'retreat' : 'advance', { x: goal.x + offset.x, z: goal.z + offset.z });
    }
  }
}
