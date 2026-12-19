import { hasUnitFlag, isArmyUnit, isSiegeEngine, trainableTroopKinds } from '../units';
import { STRUCTURES, gatePosition, type StructureId } from '../structures';
import { distance, enemies, type Player, type Point, type Unit, type World } from '../core';
import { resourceIncome } from '../economy';
import { isEngaged, isRouting } from '../combat';
import type { Facts } from './planner';

// Facts from the World (#198, ADR 0013): the small symbolic state an AI player plans from. Plain values only (number, boolean, short
// enum), coarse (resources and strengths in bands), so that states compare and hash (planner.ts). Nothing in the running game calls this yet.
//
// Keys: gold, wood, ore, income.<resource>; tier, keepUpgrading; structure.<id> (home level), building.<id>, sitesFree;
// territories.owned / .enemy / .neutral, enemyKeeps; regiment.<n>.strength / .place (home, marching, atTarget) / .routing / .engaged, for each Regiment with soldiers alive, the place taken from the middle of its soldiers;
// siege.<kind>; enemy.total, enemy.gate, enemy.territory.<site> (strength seen on each approach); threat;
// gate.<site>.open for every Gate, gate.mode, gate.tower, gate.health for the AI's own; hero, heroRegiment.

/** Enemy army units this AI player may know of: inside `visionRadius` of its hero (its base with no hero) or of one of its Regiments, or inside `defenseVisionRadius` of its base or gate. Keeps are known to all and are not in this list. */
/** The living army soldiers of one of the player's Regiments, and where their middle is (absent for an empty Regiment). */
function regimentSoldiers(w: World, team: number, index: number) {
  const soldiers = w.units.filter(u => u.hp > 0 && u.team === team && u.regiment === index && isArmyUnit(u.kind));
  const centre: Point | undefined = soldiers.length ? { x: soldiers.reduce((sum, u) => sum + u.x, 0) / soldiers.length, z: soldiers.reduce((sum, u) => sum + u.z, 0) / soldiers.length } : undefined;
  return { soldiers, centre };
}

export function visibleEnemies(w: World, p: Player): Unit[] {
  const tuning = w.balance.tuning.ai, base = w.map.territories[p.id].base, gate = gatePosition(p.id, w.map);
  const hero = w.units.find(u => u.team === p.id && hasUnitFlag(u.kind, 'hero') && u.hp > 0);
  const eyes: Point[] = [hero ?? base, ...[...new Set(w.units.filter(u => u.hp > 0 && u.team === p.id && isArmyUnit(u.kind)).map(u => u.regiment))].flatMap(index => regimentSoldiers(w, p.id, index).centre ?? [])];
  return w.units.filter(u => u.hp > 0 && enemies(w, p.id, u.team) && u.team < 4 && isArmyUnit(u.kind)
    && (eyes.some(eye => distance(u, eye) < tuning.visionRadius) || distance(u, base) < tuning.defenseVisionRadius || distance(u, gate) < tuning.defenseVisionRadius));
}

export function extractFacts(w: World, playerId: number): Facts {
  const p = w.players[playerId], tuning = w.balance.tuning.ai, base = w.map.territories[playerId].base, gatePoint = gatePosition(playerId, w.map);
  const facts: Record<string, number | boolean | string> = {};
  const band = (value: number, size: number) => Math.floor(Math.max(0, value) / size);
  const alive = (u: Unit) => u.hp > 0;

  // Resources and income.
  facts.gold = band(p.gold, tuning.factResourceBand); facts.wood = band(p.wood, tuning.factResourceBand); facts.ore = band(p.ore, tuning.factResourceBand);
  const income = resourceIncome(w, p);
  facts['income.gold'] = Math.round(income.gold); facts['income.wood'] = Math.round(income.wood); facts['income.ore'] = Math.round(income.ore);

  // Keep Tier.
  facts.tier = p.tier; facts.keepUpgrading = p.keepUpgrade !== undefined;

  // Structures: home level and construction per kind, and the free Sites.
  for (const id of Object.keys(STRUCTURES) as StructureId[]) {
    const home = w.structures.find(s => s.team === playerId && s.site === playerId && s.structure === id);
    if (!home) continue;
    facts[`structure.${id}`] = home.level; facts[`building.${id}`] = home.construction !== undefined;
  }
  facts.sitesFree = w.structures.filter(s => s.team === playerId && s.level === 0 && !s.construction).length;

  // Territories (known to all) and enemy Keeps.
  const captured = w.territories.filter(t => t.kind !== 'home');
  facts['territories.owned'] = captured.filter(t => t.owner === playerId).length;
  facts['territories.enemy'] = captured.filter(t => t.owner !== null && t.owner !== playerId).length;
  facts['territories.neutral'] = captured.filter(t => t.owner === null).length;
  facts.enemyKeeps = w.units.filter(u => alive(u) && hasUnitFlag(u.kind, 'keep') && enemies(w, playerId, u.team)).length;

  // Own Regiments: strength, place, Routing, Engaged.
  for (const r of w.regiments.filter(r => r.team === playerId)) {
    const { soldiers, centre } = regimentSoldiers(w, playerId, r.index);
    if (!centre) continue; // an empty Regiment has no Facts
    const home = distance(centre, base) <= w.balance.rules.ai.defendRadius;
    const atTarget = !home && r.movement !== 'hold' && distance(centre, r.goal) <= tuning.factArriveRadius;
    facts[`regiment.${r.index}.strength`] = band(soldiers.length, tuning.factStrengthBand);
    facts[`regiment.${r.index}.place`] = home ? 'home' : atTarget ? 'atTarget' : 'marching';
    facts[`regiment.${r.index}.routing`] = isRouting(r); facts[`regiment.${r.index}.engaged`] = isEngaged(r, w.time);
  }

  // Siege engines alive, per kind.
  for (const kind of trainableTroopKinds().filter(isSiegeEngine)) facts[`siege.${kind}`] = w.units.filter(u => alive(u) && u.team === playerId && u.kind === kind).length;

  // Enemy strength seen on each approach: each seen enemy counts at the nearest of the Gate and the captured Territories.
  const approaches: { key: string; at: Point }[] = [{ key: 'enemy.gate', at: gatePoint }, ...captured.map(t => ({ key: `enemy.territory.${t.site}`, at: w.map.territories[t.site].base }))];
  const seen = visibleEnemies(w, p), counts = new Map<string, number>(approaches.map(a => [a.key, 0]));
  for (const u of seen) { const nearest = approaches.reduce((best, a) => distance(u, a.at) < distance(u, best.at) ? a : best); counts.set(nearest.key, counts.get(nearest.key)! + 1); }
  for (const [key, count] of counts) facts[key] = band(count, tuning.factStrengthBand);
  facts['enemy.total'] = band(seen.length, tuning.factStrengthBand);

  // Threat at own base: an enemy army unit inside defendRadius of the Keep or defenseVisionRadius of the Gate.
  facts.threat = w.units.some(u => alive(u) && enemies(w, playerId, u.team) && u.team < 4 && isArmyUnit(u.kind) && (distance(u, base) < w.balance.rules.ai.defendRadius || distance(u, gatePoint) < tuning.defenseVisionRadius));

  // Gates: open or shut for every Gate; mode, tower and health for our own.
  for (const g of w.gates) {
    facts[`gate.${g.site}.open`] = g.open;
    if (g.site !== playerId) continue;
    const unit = w.units.find(u => u.id === g.id);
    facts['gate.mode'] = g.mode; facts['gate.tower'] = g.tower; facts['gate.health'] = unit && alive(unit) ? Math.ceil(unit.hp / unit.maxHp * 4) : 0;
  }

  // Hero: dead, healthy or hurt (below the difficulty's retreatHp), and which Regiment it fights in.
  const hero = w.units.find(u => u.team === playerId && hasUnitFlag(u.kind, 'hero') && alive(u));
  facts.hero = !hero ? 'dead' : hero.hp < hero.maxHp * w.balance.aiDifficulties[p.difficulty].retreatHp ? 'hurt' : 'healthy';
  facts.heroRegiment = hero ? w.regiments.find(r => r.team === playerId && r.hero === hero.id)?.index ?? -1 : -1;
  return facts;
}
