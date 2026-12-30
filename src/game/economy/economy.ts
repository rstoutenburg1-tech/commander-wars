import type { Balance, Cost, TerritoryRuleProfile } from '../balance';
import { trainableTroopKinds, isTroopDefinition, refreshStats, unitDefinition, type TroopKind } from '../units';
import { command, home, notify, rallyPointFor, spawn, type Player, type Point, type Structure, type Territory, type World } from '../core';
import { playerStructureRoleLevel, structureName, STRUCTURES, type StructureId } from '../structures';
import { isRouting, markRecruits } from '../combat';
import { kingdomTrains, startTierUpgrade, tierRefusal } from '../kingdom';

export const afford = (p: Player, c: Cost) => p.gold >= c.gold && p.wood >= c.wood && p.ore >= c.ore;
export function pay(p: Player, c: Cost) { p.gold -= c.gold; p.wood -= c.wood; p.ore -= c.ore; }

export function structureUpgradeSpec(w: World, s: Structure, to = s.level + 1) {
  return w.balance.territoryRules[w.territories[s.site].kind].structureUpgrades[s.structure]?.[to];
}

function structureConstructionReason(w: World, s: Structure, team: number, p: Player, territory: Territory, profile: TerritoryRuleProfile): string | null {
  const spec = structureUpgradeSpec(w, s);
  if (!spec) return profile.maximumLevelMessage;
  if (p.eliminated) return 'Base destroyed';
  if (s.team !== team || territory.owner !== team) return 'Capture this keep first';
  if (!profile.buildableStructures.includes(s.structure)) return 'This Structure Site cannot be built in a captured Territory';
  const conflict = w.structures.some(other => {
    if (other === s || other.team !== team || !other.construction) return false;
    return profile.constructionLocks.includes('sameSite') && other.site === s.site || profile.constructionLocks.includes('sameStructure') && other.structure === s.structure &&
      (!profile.constructionLocks.includes('sameTerritoryKind') || w.territories[other.site].kind === territory.kind);
  });
  if (s.construction || conflict) return 'Construction in progress';
  if (spec.requiresTier !== undefined && p.tier < spec.requiresTier) return `Requires base Tier ${spec.requiresTier}`;
  if (!afford(p, spec.cost)) return profile.resourceFailureText.replace('{gold}', String(spec.cost.gold)).replace('{wood}', String(spec.cost.wood)).replace('{ore}', String(spec.cost.ore));
  return null;
}

export function structureUpgradeReason(w: World, s: Structure, team: number): string | null {
  const p = w.players[team], territory = w.territories[s.site];
  if (!p || !territory) return 'Capture this keep first';
  return structureConstructionReason(w, s, team, p, territory, w.balance.territoryRules[territory.kind]);
}

function reportFailure(w: World, team: number, reason: string | null) {
  if (reason && team === 0) notify(w, reason);
  return false;
}

export function startStructureUpgrade(w: World, team: number, id: number) {
  const s = w.structures.find(candidate => candidate.id === id);
  if (!s) return reportFailure(w, team, 'Capture this keep first');
  const reason = structureUpgradeReason(w, s, team);
  if (reason) return w.balance.territoryRules[w.territories[s.site].kind].failureNotifications === 'seatZero' ? reportFailure(w, team, reason) : false;
  const p = w.players[team], spec = structureUpgradeSpec(w, s)!;
  pay(p, spec.cost);
  s.construction = { to: s.level + 1, remaining: spec.time, total: spec.time };
  return true;
}

export function keepUpgradeReason(w: World, team: number): string | null {
  if (w.kingdom) return tierRefusal(w, team)?.message ?? null;
  const p = w.players[team], next = p.tier + 1, spec = w.balance.keepUpgrades[next];
  if (!spec) return 'Maximum prototype level';
  if (p.eliminated) return 'Base destroyed';
  if (p.keepUpgrade) return 'Construction in progress';
  if (p.tier < spec.requiresTier) return `Requires base Tier ${spec.requiresTier}`;
  if (playerStructureRoleLevel(w, team, 'workshop') < 1) return 'Build workshop first';
  if (playerStructureRoleLevel(w, team, 'producesTroops') < p.tier) return `Requires Barracks ${p.tier}`;
  if (!afford(p, spec.cost)) return `Need ${spec.cost.gold} gold / ${spec.cost.wood} wood / ${spec.cost.ore} ore`;
  return null;
}

export function startKeepUpgrade(w: World, team: number) {
  if (w.kingdom) return startTierUpgrade(w, team);
  const p = w.players[team], reason = keepUpgradeReason(w, team);
  if (reason) return reportFailure(w, team, reason);
  const to = p.tier + 1, spec = w.balance.keepUpgrades[to]; pay(p, spec.cost);
  p.keepUpgrade = { to, remaining: spec.time, total: spec.time };
  return true;
}

export const unlocked = (w: World, team: number, kind: string) => {
  const definition = unitDefinition(kind);
  if (definition.category !== 'troop') return false;
  if (w.kingdom) return kingdomTrains(w, team, kind);
  if (!definition.trainable) return false;
  const required = definition.unlock ? w.balance.tuning.economy[definition.unlock] : undefined;
  if (required === undefined) return true;
  // Siege engines (#151) wait for a Keep Tier; the others for a Barracks level.
  return definition.unlockAt === 'keep' ? (w.players[team]?.tier ?? 0) >= required : playerStructureRoleLevel(w, team, 'producesTroops') >= required;
};
/** What a locked troop waits for, as shown on the command card and production panel: `Requires Barracks 2` or `Requires Keep Tier 3`. */
export function unlockRequirement(w: Pick<World, 'balance'>, kind: string) {
  const definition = unitDefinition(kind), required = definition.unlock ? w.balance.tuning.economy[definition.unlock] : undefined;
  return required === undefined ? '' : definition.unlockAt === 'keep' ? `Requires Keep Tier ${required}` : `Requires Barracks ${required}`;
}
export const costText = (c: Cost, compact = false) => compact
  ? [`${Math.round(c.gold)}g`, ...(c.wood ? [`${Math.round(c.wood)}w`] : []), ...(c.ore ? [`${Math.round(c.ore)}o`] : [])].join(' / ')
  : `${Math.round(c.gold)}g / ${Math.round(c.wood)}w / ${Math.round(c.ore)}o`;
export const cycleCost = (w: World, p: Player): Cost => trainableTroopKinds().reduce((sum, kind) => {
  if (unlocked(w, p.id, kind)) for (const resource of ['gold', 'wood', 'ore'] as const) sum[resource] += p.production.counts[kind] * w.balance.troopCosts[kind][resource];
  return sum;
}, { gold: 0, wood: 0, ore: 0 });
export function recruitmentReason(p: Player, kind: TroopKind | string, balance: Balance) {
  const c = balance.troopCosts[kind];
  if (p.gold - c.gold < p.production.reserve) return 'gold reserve';
  if (p.wood < c.wood) return 'wood';
  if (p.ore < c.ore) return 'ore';
  return null;
}
export function recruit(w: World, p: Player, kind: TroopKind | string) {
  if (!unlocked(w, p.id, kind) || recruitmentReason(p, kind, w.balance)) return false;
  pay(p, w.balance.troopCosts[kind]); return true;
}

function siteIncome(w: World, territory: Territory): Cost {
  const income: Cost = { gold: 0, wood: 0, ore: 0 };
  for (const s of w.structures) {
    if (s.site !== territory.site || s.team !== territory.owner || s.level <= 0) continue;
    const resource = STRUCTURES[s.structure].income;
    if (!resource) continue;
    income[resource] += w.balance.rules.incomeRates[resource][s.level] ?? 0;
  }
  return income;
}

export function resourceIncome(w: World, p: Player): Cost {
  return w.territories.filter(t => t.owner === p.id).reduce((sum, territory) => {
    const income = siteIncome(w, territory);
    sum.gold += income.gold; sum.wood += income.wood; sum.ore += income.ore;
    return sum;
  }, { gold: 0, wood: 0, ore: 0 });
}

export function productionBurn(w: World, p: Player): Cost {
  const wave = cycleCost(w, p), sites = w.structures.filter(s => s.team === p.id && STRUCTURES[s.structure].producesTroops && s.level > 0).length;
  const multiplier = p.production.interval ? sites * 60 / p.production.interval : 0;
  return { gold: wave.gold * multiplier, wood: wave.wood * multiplier, ore: wave.ore * multiplier };
}

export function raiseWave(w: World, p: Player, positions: { x: number; z: number }[], regiment: number, rosterIndexStride = 1) {
  let count = w.units.filter(u => u.team === p.id && u.hp > 0 && isTroopDefinition(u.kind)).length;
  let spawned = 0, skipped = 0; const shortages = new Set<string>();
  for (const kind of trainableTroopKinds()) {
    if (!unlocked(w, p.id, kind)) continue;
    for (let i = 0; i < p.production.counts[kind]; i++) {
      if (count >= w.balance.rules.armyCap) { skipped++; continue; }
      const reason = recruitmentReason(p, kind, w.balance);
      if (reason) { skipped++; shortages.add(reason); continue; }
      if (!recruit(w, p, kind)) continue;
      spawn(w, p.id, kind, positions[(count + i * rosterIndexStride) % positions.length], regiment); count++; spawned++;
    }
  }
  return { count, spawned, skipped, shortages };
}

function completeKeepConstruction(w: World, p: Player, dt: number) {
  const job = p.keepUpgrade;
  if (!job) return;
  job.remaining -= dt;
  if (job.remaining > 0) return;
  p.tier = job.to; p.xp += p.bankedXP; p.bankedXP = 0; refreshStats(w, p.id);
  if (p.id === 0) notify(w, `base level ${p.tier} ready.`);
  p.keepUpgrade = undefined;
}

export function completeStructureConstruction(w: World, s: Structure, dt: number) {
  const job = s.construction;
  if (!job) return;
  job.remaining -= dt;
  if (job.remaining > 0) return;
  s.level = job.to;
  const profile = w.balance.territoryRules[w.territories[s.site].kind];
  const completionLabel = STRUCTURES[s.structure].completionLabel ?? structureName(s.structure);
  if (s.team === 0) notify(w, profile.readyMessage.replace('{label}', completionLabel).replace('{to}', String(job.to)).replace('{site}', String(s.site + 1)));
  s.construction = undefined;
}

function updateProductionStatus(w: World, p: Player, wave: ReturnType<typeof raiseWave>) {
  p.production.status = wave.count >= w.balance.rules.armyCap ? `Army cap · ${w.balance.rules.armyCap} troops` : wave.skipped
    ? `${wave.spawned} raised · ${wave.skipped} skipped (${[...wave.shortages].join(', ')})` : `${wave.spawned} raised last cycle`;
}

function advanceStructureProduction(w: World, territory: Territory, sites: Structure[], dt: number, profile: TerritoryRuleProfile) {
  const owner = territory.owner;
  if (owner === null) return;
  const p = w.players[owner], production = p.production;
  const activeSites = sites.filter(site => site.level > 0);
  if (production.interval === 0) {
    if (profile.pausedProductionMessage) production.status = profile.pausedProductionMessage;
    return;
  }
  // Home Structure Sites share the Player timer; captured sites retain local timers.
  const usesPlayerTimer = profile.productionTimer === 'player';
  if (usesPlayerTimer && activeSites.length) {
    production.timer -= dt;
  }
  const sharedWaveDue = usesPlayerTimer && activeSites.length > 0 && production.timer <= 0;
  const total = { count: 0, spawned: 0, skipped: 0, shortages: new Set<string>() };
  let sharedWaveCount = 0;
  const rallies = new Map<string, { point: Point; ids: Set<number> }>();
  for (const site of activeSites) {
    const due = usesPlayerTimer ? sharedWaveDue : (site.spawnTimer = (site.spawnTimer ?? w.balance.rules.spawnInterval) - dt) <= 0;
    if (!due) continue;
    if (!usesPlayerTimer) site.spawnTimer = production.interval;
    const mapSite = w.map.territories[territory.site].structures[site.siteIndex];
    const positions = profile.productionPositions === 'site' ? mapSite.barracksSpawns ?? [mapSite] : w.map.territories[territory.site].productionSpawns;
    const regiment = profile.productionRegiment === 'territory' ? territory.regiment : production.regiment;
    const firstId = w.nextId, wave = raiseWave(w, p, positions, regiment, profile.rosterIndexStride), rally = rallyPointFor(w, site);
    // Recruits of a Routing Regiment wait, formed, at the Rally Point or the muster point; the Regiment takes them in when it rallies (#180).
    const routingRegiment = wave.spawned ? w.regiments.find(r => r.team === owner && r.index === regiment && isRouting(r)) : undefined;
    if (routingRegiment) {
      const ids = new Set(w.units.filter(u => u.id >= firstId && u.team === owner && isTroopDefinition(u.kind)).map(u => u.id));
      markRecruits(w, routingRegiment, ids);
      command(w, ids, 'move', rally ?? home(w, owner).rally, undefined, [], owner);
    } else
    if (rally && wave.spawned) {
      const entry = rallies.get(`${rally.x},${rally.z}`) ?? { point: rally, ids: new Set<number>() };
      for (const u of w.units) if (u.id >= firstId && u.team === owner && isTroopDefinition(u.kind)) entry.ids.add(u.id);
      rallies.set(`${rally.x},${rally.z}`, entry);
    }
    if (usesPlayerTimer) {
      sharedWaveCount = wave.count; total.spawned += wave.spawned; total.skipped += wave.skipped;
      for (const shortage of wave.shortages) total.shortages.add(shortage);
    } else if (profile.productionStatus === 'perStructure') updateProductionStatus(w, p, wave);
  }
  if (sharedWaveDue) production.timer += production.interval;
  // A Rally Point (#152) sends the new wave there with an ordinary move order, as if the player had clicked the ground.
  for (const { point, ids } of rallies.values()) command(w, ids, 'move', point, undefined, [], owner);
  if (profile.productionStatus === 'aggregate' && sharedWaveDue) updateProductionStatus(w, p, { ...total, count: sharedWaveCount });
}
function stepStructureSites(w: World, territory: Territory, dt: number) {
  const owner = territory.owner;
  if (owner === null || w.players[owner].eliminated) return;
  const profile = w.balance.territoryRules[territory.kind], p = w.players[owner];
  const addIncome = () => {
    const income = siteIncome(w, territory);
    p.gold += income.gold * dt; p.wood += income.wood * dt; p.ore += income.ore * dt;
  };
  // Home income stays before recruitment and captured income after it to preserve the legacy wave order.
  if (profile.incomeOrder === 'beforeRecruitment') addIncome();
  if (profile.constructionTargets.includes('keep')) completeKeepConstruction(w, p, dt);
  const sites = w.structures.filter(s => s.site === territory.site && s.team === owner);
  for (const s of sites) completeStructureConstruction(w, s, dt);
  if (profile.incomeOrder === 'afterRecruitment') addIncome();
  const troopSites = sites.filter(s => STRUCTURES[s.structure].producesTroops);
  advanceStructureProduction(w, territory, troopSites, dt, profile);
}

export function stepEconomy(w: World, dt: number) {
  // The home Territory phase precedes captured Territories so recruitment sees
  // home income only, preserving the legacy ordering of waves and local income.
  for (const incomeOrder of ['beforeRecruitment', 'afterRecruitment'] as const) {
    for (const territory of w.territories) if (w.balance.territoryRules[territory.kind].incomeOrder === incomeOrder) stepTerritory(w, territory.site, dt);
  }
}

/** Advance one Territory through the same Structure path used by stepEconomy. */
export function stepTerritory(w: World, site: number, dt: number) {
  const territory = w.territories[site];
  if (territory) stepStructureSites(w, territory, dt);
}
