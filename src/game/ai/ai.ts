import { hasUnitFlag, isArmyUnit, isSiegeEngine, isStructureUnit, isTroopDefinition, trainableTroopKinds, unitDefinition } from '../units';
import { cast, dispatchSkillHooks, skillDefinitions, trainSkill, type SkillId } from '../abilities';
import { hasTerritoryPanel, homeStructure, homeStructureForRole, playerStructureIncomeLevel, playerStructureLevel, playerStructureRoleLevel, STRUCTURES, structureForIncome, structureIdsForRole, setGateMode, buildTower, gatePosition, garrisonUnit, leaveTower, type StructureId, type StructureRole } from '../structures';
import { applyAiAction, distance, enemies, projectWalkable, type GameAction, type Player, type Point, type Unit, type World } from '../core';
import { cycleCost, resourceIncome, startKeepUpgrade, startStructureUpgrade, structureUpgradeSpec, unlocked, useSupport } from '../economy';
import { startCraft } from '../items';
import { inRoutingRegiment, isRouting } from '../combat';

const AI_SKILL_TRAINING_PROFILES = {
  rallyOpening: ['rally', 'wind', 'discipline', 'resilience', 'cleave', 'inspiration', 'martial', 'ultimate'],
  cleaveOpening: ['cleave', 'martial', 'wind', 'rally', 'resilience', 'discipline', 'inspiration', 'ultimate'],
} as const satisfies Record<string, readonly SkillId[]>;
const AI_ABILITY_USE_ORDER: readonly SkillId[] = ['wind', 'rally', 'cleave'];

/**
 * The AI plays through the same actions as a human (#195, ADR 0013): production counts and reserve, Regiment
 * membership, formation, engagement, priority and every order go through `applyAiAction` and its checks. The AI only sends
 * what it expects to be accepted; an observer (tests) sees each action and whether it was, and a refusal there is a defect.
 */
type AiActionObserver = (seat: number, action: GameAction, accepted: boolean) => void;
let aiActionObserver: AiActionObserver | undefined;
export function observeAiActions(observer: AiActionObserver): () => void {
  aiActionObserver = observer;
  return () => { if (aiActionObserver === observer) aiActionObserver = undefined; };
}
function send(w: World, p: Player, action: GameAction): boolean {
  const accepted = applyAiAction(w, p.id, action);
  aiActionObserver?.(p.id, action, accepted);
  return accepted;
}
/** Bring the wave's counts to `counts` with roster actions: fewer first, so that the wave never passes its cap on the way. */
function setProduction(w: World, p: Player, counts: Record<string, number>) {
  const kinds = Object.keys(counts);
  for (const kind of kinds) for (let n = p.production.counts[kind] ?? 0; n > counts[kind]; n--) send(w, p, { type: 'roster', kind, delta: -1 });
  for (const kind of kinds) for (let n = p.production.counts[kind] ?? 0; n < counts[kind]; n++) send(w, p, { type: 'roster', kind, delta: 1 });
}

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
    if (cavalry >= tuning.cavalryAdaptThreshold && unlocked(w, p.id, 'musketeer')) Object.assign(counts, tuning.cavalryAdaptComposition);
    else if (ranged >= tuning.rangedAdaptThreshold && unlocked(w, p.id, 'knight')) Object.assign(counts, tuning.rangedAdaptComposition);
    else if (infantry >= tuning.infantryAdaptThreshold && infantry > ranged + cavalry) Object.assign(counts, tuning.infantryAdaptComposition);
  }
  const fallback = trainableTroopKinds().find(kind => hasUnitFlag(kind, 'frontline')) ?? trainableTroopKinds()[0];
  for (const kind of trainableTroopKinds()) if (!unlocked(w, p.id, kind)) {
    // A siege engine (#151) is not replaced by infantry while it is locked: the wave simply has none.
    if (!isSiegeEngine(kind)) counts[fallback] += counts[kind] ?? 0;
    counts[kind] = 0;
  }
  // Siege engines are a luxury: built only with gold to spare and an army to escort them, and only up to a small train of
  // each kind, not one more with every wave.
  const soldiers = w.units.filter(u => u.hp > 0 && u.team === p.id && isTroopDefinition(u.kind) && !isSiegeEngine(u.kind)).length;
  for (const kind of trainableTroopKinds()) if (isSiegeEngine(kind) && counts[kind]) {
    const alive = w.units.filter(u => u.hp > 0 && u.team === p.id && u.kind === kind).length;
    const affordable = p.gold >= tuning.siegeGoldThreshold && soldiers >= tuning.siegeArmyMinimum;
    counts[kind] = affordable ? Math.min(counts[kind], Math.max(0, tuning.siegeEngineCap - alive)) : 0;
  }
  return counts;
}

function nextStructure(w: World, p: Player, wave: ReturnType<typeof cycleCost>): StructureId | 'base' | undefined {
  const tuning = w.balance.tuning.ai, elapsed = w.time / w.balance.aiDifficulties[p.difficulty].upgradeDelay;
  const troopProducer = structureIdsForRole('producesTroops')[0];
  const workshop = structureIdsForRole('workshop')[0];
  const goldProducer = structureForIncome('gold')!;
  const available = (b: StructureId | 'base') => {
    if (b === 'base') return w.balance.keepUpgrades[p.tier + 1] && !p.keepUpgrade;
    const site = homeStructure(w, p.id, b), spec = site && structureUpgradeSpec(w, site);
    return spec && (spec.requiresTier === undefined || spec.requiresTier <= p.tier) && !site.construction;
  };
  const availableRole = (role: StructureRole) => {
    const site = homeStructureForRole(w, p.id, role), spec = site && structureUpgradeSpec(w, site);
    return spec && (spec.requiresTier === undefined || spec.requiresTier <= p.tier) && !site.construction;
  };
  for (const b of ['forest', 'quarry', 'crafting'] as const) if (!playerStructureLevel(w, p.id, b) && available(b)) return b;
  if (p.keepUpgrade || w.structures.some(site => site.team === p.id && w.balance.territoryRules[w.territories[site.site].kind].playerAggregates.includes('structureLevels') && site.construction)) return;
  const goldLevel = playerStructureIncomeLevel(w, p.id, 'gold');
  if (goldLevel < Math.min(tuning.maxResourceTier, p.tier) && available(goldProducer)) return goldProducer;
  const income = resourceIncome(w, p);
  for (const resource of ['wood', 'ore'] as const) {
    const structure = structureForIncome(resource)!;
    if (available(structure) && (wave[resource] * tuning.waveResourceFactor > income[resource] * 60 * tuning.productionSafetyFactor || playerStructureLevel(w, p.id, structure) < Math.min(p.tier, tuning.maxResourceTier))) return structure;
  }
  const unlockTiers = [...new Set(trainableTroopKinds().flatMap(kind => {
    const { unlock, unlockAt } = unitDefinition(kind);
    return unlock && unlockAt !== 'keep' ? [Number(w.balance.tuning.economy[unlock])] : [];
  }))].sort((a, b) => a - b);
  const barracks = playerStructureRoleLevel(w, p.id, 'producesTroops');
  const nextUnlockTier = unlockTiers.find(tier => barracks < tier);
  const firstUnlockTier = unlockTiers[0];
  if (nextUnlockTier !== undefined && availableRole('producesTroops') && (nextUnlockTier === firstUnlockTier
    ? elapsed > (p.id === tuning.earlyBarracksSeat ? tuning.earlyBarracksSeatDelay : tuning.earlyBarracksDefaultDelay)
    : p.tier >= tuning.basePrerequisiteTier && elapsed > (p.id === tuning.lateBarracksSeat ? tuning.lateBarracksSeatDelay : tuning.lateBarracksDefaultDelay))) return troopProducer;
  if (playerStructureRoleLevel(w, p.id, 'workshop') < tuning.craftingTierTwo && p.tier >= tuning.basePrerequisiteTier && elapsed > tuning.craftingTierTwoDelay && availableRole('workshop')) return workshop;
  if (p.tier < tuning.maxBaseTier && elapsed > p.tier * tuning.baseTierDelay + p.id * tuning.seatUpgradeDelay && playerStructureRoleLevel(w, p.id, 'workshop') && barracks >= p.tier && available('base')) return 'base';
}

function planEconomy(w: World, p: Player, visible: Unit[]) {
  const tuning = w.balance.tuning.ai;
  const counts = composition(w, p, visible);
  setProduction(w, p, counts);
  const wave = cycleCost(w, p), income = resourceIncome(w, p), structure = nextStructure(w, p, wave);
  const current = structure === 'base' ? p.tier : structure ? homeStructure(w, p.id, structure)?.level ?? 0 : 0;
  const saving = structure === 'base' ? w.balance.keepUpgrades[current + 1]?.cost
    : structure ? homeStructure(w, p.id, structure) && structureUpgradeSpec(w, homeStructure(w, p.id, structure)!, current + 1)?.cost : undefined;
  const reserve = Math.max(tuning.productionReserveFloor, saving?.gold ?? 0);
  if (reserve !== p.production.reserve) send(w, p, { type: 'production', field: 'reserve', value: reserve });
  const sites = w.structures.filter(s => s.team === p.id && s.level > 0 && STRUCTURES[s.structure].producesTroops).length;
  // Known exception to #195, left for the planner (#199): the interval action restarts the wave timer and this value flips between
  // two numbers on most thinks, which starved production (the twenty-minute economy test: 8 troops against 22).
  p.production.interval = !!p.keepUpgrade || p.gold < tuning.lowGoldProductionThreshold ||
    wave.gold * sites / w.balance.rules.spawnInterval > income.gold * tuning.productionIncomeSafetyFactor || wave.wood * sites / w.balance.rules.spawnInterval > income.wood || wave.ore * sites / w.balance.rules.spawnInterval > income.ore ? w.balance.tuning.ai.fallbackInterval : w.balance.rules.spawnInterval;
  // Save construction materials before repeating expensive troops; gold-only
  // infantry keeps reinforcements coming while the workshop/economy develops.
  if (saving) {
    const fallback = trainableTroopKinds().find(kind => hasUnitFlag(kind, 'frontline')) ?? trainableTroopKinds()[0];
    for (const resource of ['wood', 'ore'] as const) if (p[resource] < saving[resource] + wave[resource]) {
      for (const kind of trainableTroopKinds()) if (kind !== fallback && w.balance.troopCosts[kind][resource] > 0) {
        counts[fallback] += counts[kind]; counts[kind] = 0;
      }
    }
    setProduction(w, p, counts);
    if (structure === 'base') startKeepUpgrade(w, p.id);
    else if (structure) { const site = homeStructure(w, p.id, structure); if (site) startStructureUpgrade(w, p.id, site.id); }
  }
  if (!structure && !p.craft && w.time > tuning.craftDelay && p.gold > tuning.craftGoldThreshold && p.wood > tuning.craftWoodThreshold && p.ore > tuning.craftOreThreshold) startCraft(w, p.id, p.id === 2 ? 'sword' : 'armor');
}

/**
 * A siege train (#151): while an assault on `target` has rams and the target's gate still stands, the rest of the army
 * marches a little ahead of the rams (`siegeEscortLead` metres towards that gate) instead of running on and leaving them
 * behind; within `siegeEscortRelease` metres of the gate everyone goes for the target. Undefined: no train to escort.
 */
function siegeTrainGoal(w: World, army: readonly Unit[], target: Unit | undefined): Point | undefined {
  // A ram of a routing Regiment (#150) is running home, not leading the assault.
  const tuning = w.balance.tuning.ai, rams = army.filter(u => hasUnitFlag(u.kind, 'ram') && !inRoutingRegiment(w, u));
  if (!target || !rams.length) return undefined;
  const gate = w.gates.find(g => g.site === target.team && w.units.some(u => u.id === g.id && u.hp > 0));
  if (!gate) return undefined;
  const at = gatePosition(gate.site, w.map), train = rams.reduce((best, ram) => distance(ram, at) < distance(best, at) ? ram : best);
  const d = distance(train, at);
  if (d <= tuning.siegeEscortRelease) return undefined;
  const lead = Math.min(tuning.siegeEscortLead, d);
  return projectWalkable({ x: train.x + (at.x - train.x) / d * lead, z: train.z + (at.z - train.z) / d * lead }, w.map, w.structures, w.units, train);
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
    // Lock the gate under threat, keep it on auto otherwise: auto opens for the army and shuts behind it (#130).
    const gateMode = threat && !retreat ? 'locked' : 'auto';
    if (gate.owner === p.id && gate.mode !== gateMode) setGateMode(w, p.id, gateMode, p.id);
    if (p.tier >= tuning.towerPrerequisiteTier && p.gold > tuning.towerGoldThreshold) buildTower(w, p.id, p.id);
    for (const u of army) {
      if (!threat && u.garrison !== undefined) leaveTower(w, u);
      if (threat && hasUnitFlag(u.kind, 'aiGarrison')) garrisonUnit(w, p.id, u.id, p.id);
    }
    const capturedBuildOrder: StructureId[] = ['goldmine', 'forest', 'quarry', 'barracks'];
    for (const t of w.territories.filter(t => hasTerritoryPanel(w, t.site) && t.owner === p.id)) {
      const sites = w.structures.filter(s => s.site === t.site && s.team === p.id);
      for (const structure of capturedBuildOrder) {
        const site = sites.find(candidate => candidate.structure === structure);
        if (site && !site.level && (!STRUCTURES[structure].producesTroops || p.gold > tuning.territoryBarracksGoldThreshold)) {
          startStructureUpgrade(w, p.id, site.id);
          break;
        }
      }
    }
    // Staging stays outside the neutral boss leash; automatic tracking does not
    // attack that boss without an explicit order.
    const rallyPoint = { x: w.map.arena.x + (b.x - w.map.arena.x) / 3, z: w.map.arena.z + (b.z - w.map.arena.z) / 3 };
    const goal = retreat ? { x: b.x * tuning.retreatBaseFactor, z: b.z * tuning.retreatBaseFactor } : threat ? target : ready ? w.time < numbers.baseAssault ? rallyPoint : target : undefined;
    p.aiState = retreat ? 'Recover' : threat ? 'Defend' : ready ? 'Attack' : 'Muster';
    if (!goal) continue;
    const march = siegeTrainGoal(w, army, goal === target && !threat && !retreat ? target : undefined) ?? goal;
    // Known exception to #195, left for the planner (#199): as an order action the hero leaves its Regiment and takes a slot goal,
    // which moved the free-for-all pacing (1353 s against the 1250 s limit) and the engagement test; the direct write keeps both green.
    if (hero) { hero.order = retreat ? 'retreat' : 'advance'; hero.target = undefined; hero.goal = { x: march.x, z: march.z }; }
    const origin = hero ?? b, heading = Math.atan2(goal.x - origin.x, goal.z - origin.z);
    // Rams go with the assault in a Regiment of their own (it follows the army to its target and finds the gate in the way); artillery in another, kept back (#151).
    // A routing Regiment ignores orders until it rallies (#150): the AI leaves it and its soldiers alone.
    const assigned = new Map<number, number[]>();
    for (const u of army) if (isTroopDefinition(u.kind) && !inRoutingRegiment(w, u) && !u.waiting && u.garrison === undefined) {
      const index = hasUnitFlag(u.kind, 'cavalry') ? 2 : hasUnitFlag(u.kind, 'frontline') ? 0 : hasUnitFlag(u.kind, 'ram') ? tuning.ramRegiment : hasUnitFlag(u.kind, 'artillery') ? tuning.artilleryRegiment : 1;
      // Fresh troops are never moved into a Routing Regiment (#180).
      if (index !== u.regiment && !isRouting(w.regiments.find(r => r.team === u.team && r.index === index))) assigned.set(index, [...assigned.get(index) ?? [], u.id]);
    }
    for (const [index, ids] of assigned) send(w, p, { type: 'assign', ids, index });
    for (const r of w.regiments.filter(r => r.team === p.id && !isRouting(r))) {
      // A long march goes in column (fastest, narrow); it shakes out into line when the target is near.
      const farAway = distance(origin, goal) > (r.formation === 'column' ? tuning.columnReleaseDistance : tuning.columnMarchDistance);
      const formation = r.index === 2 ? 'wedge' : threat && r.index === 0 ? 'wall' : !threat && !retreat && farAway ? 'column' : 'line';
      const engagement = r.index === 2 ? 'charge' : threat ? 'defensive' : 'aggressive';
      const priority = r.index === 2 ? 'ranged' : r.index === 1 && army.some(u => unitDefinition(u.kind).unlock === 'musketeerBarracksTier') ? 'knight' : 'closest';
      // A setting is sent only when it changes: a formation or stance action also re-forms the Regiment and clears its targets.
      if (formation !== r.formation) send(w, p, { type: 'formation', ids: [], regiments: [r.index], formation });
      // Known exception to #195, left for the planner (#199): the regimentSetting action clears the auto-target of every soldier of the seat;
      // sent on each threat flip it left the neighbours-allied match without a winner by 1500 s (615 s as a direct write).
      r.engagement = engagement; r.priority = priority;
      const offset = retreat ? { x: 0, z: 0 } : r.index === tuning.artilleryRegiment ? { x: -Math.sin(heading) * tuning.artilleryRearOffset, z: -Math.cos(heading) * tuning.artilleryRearOffset } : r.index === 1 ? { x: -Math.sin(heading) * tuning.regimentOffset, z: -Math.cos(heading) * tuning.regimentOffset } : r.index === 2 ? { x: Math.cos(heading) * tuning.regimentOffset, z: -Math.sin(heading) * tuning.regimentOffset } : { x: 0, z: 0 };
      const base = r.index === tuning.ramRegiment ? goal : march;
      send(w, p, { type: 'order', ids: [], regiments: [r.index], order: retreat ? 'retreat' : 'advance', point: { x: base.x + offset.x, z: base.z + offset.z } });
    }
  }
}
