import { trainHeroSkills, useHeroAbilities } from '../../ai';
import { distance, home, type Unit } from '../../core';
import { isRouting } from '../../combat';
import { hasUnitFlag, isStructureUnit, isTroopDefinition, type Kind } from '../../units';
import { isFinished, kingdomBuildings } from '../buildings';
import { canSee } from '../sight';
import { FREE } from './state';
import { troopCap } from '../troops';
import { act, canPay, finishedKeep, type Think } from './act';

/** The computer player's troops and hero until it attacks: training beside the list, and everybody at home. */

/** How many troops of each kind the seat has or has ordered. */
function counted(t: Think): Map<string, number> {
  const have = new Map<string, number>(), add = (kind: string) => have.set(kind, (have.get(kind) ?? 0) + 1);
  for (const u of t.own) {
    if (u.hp <= 0) continue;
    if (isTroopDefinition(u.kind)) add(u.kind);
    for (const kind of u.queue ?? []) if (isTroopDefinition(kind)) add(kind);
  }
  return have;
}
export const troopCount = (t: Think) => [...counted(t).values()].reduce((sum, n) => sum + n, 0);

/**
 * Each idle troop building gets one recruit, the kind furthest behind its share of the mix first, while the cap allows it and what the
 * list is saving for stays covered. Below `minArmy` nothing is held back.
 */
export function stepArmy(t: Think) {
  const { w, p, state } = t, rules = w.balance.kingdom.ai, difficulty = rules.difficulty[p.difficulty];
  if (!finishedKeep(t)) return;
  const profile = rules.profiles[p.id % rules.profiles.length], mix = profile.mix as Record<string, number>;
  const sources = new Map<Kind, Unit>();
  const trainable = new Set<Kind>();
  for (const building of t.own) {
    if (building.hp <= 0 || !isFinished(building) || !isStructureUnit(building.kind)) continue;
    const definition = kingdomBuildings().find(entry => entry.kind === building.kind);
    if (definition?.regiment === undefined) continue;
    for (const entry of definition.trains ?? []) {
      if ((entry.tier ?? 1) > p.tier) continue;
      trainable.add(entry.kind);
      if (!building.queue?.length) sources.set(entry.kind, building);
    }
  }
  if (!sources.size) return;
  const have = counted(t), rams = [...trainable].filter(kind => hasUnitFlag(kind, 'ram'));
  const most = Math.floor(troopCap(w, p.id) * difficulty.army), weights = [...trainable].reduce((sum, kind) => sum + (mix[kind] ?? 0), 0);
  let total = troopCount(t);
  // At Tier 2 the price of the highest Tier is kept too, whatever else the list is busy with: an army would eat it as it comes.
  const next = p.tier === 2 && !finishedKeep(t)!.upgrade ? w.balance.kingdom.tiers['3'].cost : FREE;
  const saving = { gold: Math.max(state.saving.gold, next.gold), wood: Math.max(state.saving.wood, next.wood), ore: Math.max(state.saving.ore, next.ore) };
  const least = rules.minArmy[Math.min(p.tier, rules.minArmy.length) - 1] * difficulty.army, used = new Set<number>();
  const rank = (kind: Kind) => rams.includes(kind) ? (have.get(kind) ?? 0) < difficulty.rams ? -1 : Infinity : (have.get(kind) ?? 0) / (mix[kind] || 0.5);
  for (const kind of [...sources.keys()].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))) {
    const building = sources.get(kind)!, ram = rams.includes(kind), count = have.get(kind) ?? 0;
    if (used.has(building.id) || total >= most || rank(kind) === Infinity) continue;
    // No kind takes much more than its share of the army, so that room is left for the others.
    if (!ram && count > Math.ceil(most * (mix[kind] ?? 0) / Math.max(1, weights))) continue;
    const cost = w.balance.kingdom.training[kind as 'footman'].cost, share = total < least ? 0 : rules.saveShare;
    const kept = { gold: cost.gold + (cost.gold ? saving.gold * share : 0), wood: cost.wood + (cost.wood ? saving.wood * share : 0), ore: cost.ore + (cost.ore ? saving.ore * share : 0) };
    if (!canPay(p, kept, t.floor)) continue;
    if (!act(t, { type: 'train', building: building.id, kind, count: 1 })) continue;
    used.add(building.id); have.set(kind, count + 1); total++;
  }
}

/** The hero keeps to the Keep, spends his points and uses his skills; troops left far off come home. */
export function stepGarrison(t: Think) {
  const { w, p } = t, rules = w.balance.kingdom.ai.raid, at = home(w, p.id);
  const hero = t.own.find(u => u.hp > 0 && hasUnitFlag(u.kind, 'hero'));
  trainHeroSkills(w, p);
  if (hero) {
    const reach = w.balance.tuning.ai.visionRadius;
    const visible = w.units.filter(u => u.hp > 0 && u.team < w.players.length && w.players[u.team].alliance !== p.alliance && !isStructureUnit(u.kind) && distance(u, hero) < reach && canSee(w, p.id, u));
    useHeroAbilities(w, p, hero, visible, w.balance.aiDifficulties[p.difficulty].tactics);
    const away = distance(hero, at.heroSpawn), hurt = hero.hp < hero.maxHp * w.balance.aiDifficulties[p.difficulty].retreatHp;
    if (hurt && away > rules.hurtFar) { if (hero.order !== 'retreat') act(t, { type: 'order', ids: [hero.id], order: 'retreat' }); }
    else if (away > rules.heroFar && distance(hero.goal, at.heroSpawn) > rules.hurtFar) act(t, { type: 'order', ids: [hero.id], order: 'move', point: at.heroSpawn });
  }
  for (const r of w.regiments) {
    if (r.team !== p.id || isRouting(r)) continue;
    const men = t.own.filter(u => u.hp > 0 && u.regiment === r.index && isTroopDefinition(u.kind) && u.garrison === undefined);
    if (!men.length) continue;
    const middle = { x: men.reduce((s, u) => s + u.x, 0) / men.length, z: men.reduce((s, u) => s + u.z, 0) / men.length };
    if (distance(middle, at.rally) > rules.regimentFar && distance(r.goal, at.rally) > rules.heroFar) act(t, { type: 'order', ids: [], regiments: [r.index], order: 'move', point: at.rally });
  }
}

