import { trainHeroSkills, useHeroAbilities } from '../../ai';
import { distance, home, type Unit } from '../../core';
import { hasUnitFlag, isStructureUnit, isTroopDefinition, type Kind } from '../../units';
import { isFinished, kingdomBuildings } from '../buildings';
import { eatenBy } from '../food';
import { FREE } from './state';
import { troopCap } from '../troops';
import { act, canPay, finishedKeep, heroOf, type Think } from './act';
import { stepDefence, stepGateRepair, stepTowerMen } from './defend';
import { forcedOpen, foesOf, guarded, lacks, middleOf, noteFoes, shutGate, walledIn } from './foes';
import { armyHero, armyMen, ATTACK, homeMen } from './groups';
import { stepParty } from './party';
import { stepShop } from './shop';
import { foodToSpare } from './staff';
import { chooseSeat, stepWar } from './war';

/** The computer player's troops and hero: training beside the list, and what they all do at a think. */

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
 * Each idle troop building gets one recruit, as long as the Farms feed him, the kind furthest behind its share of the mix first, while the cap allows it and what the
 * list is saving for stays covered. Below `minArmy` nothing is held back.
 */
export function stepArmy(t: Think) {
  const { w, p, state } = t, rules = w.balance.kingdom.ai, difficulty = rules.difficulty[p.difficulty];
  if (!finishedKeep(t)) return;
  const profile = rules.profiles[p.id % rules.profiles.length], rich = p.tier === 3 && p.gold >= rules.rich.gold;
  // The troops are capped, so gold that piles up goes into better ones.
  const mix = Object.fromEntries(Object.entries(profile.mix as Record<string, number>).map(([kind, share]) => [kind, rich && hasUnitFlag(kind as Kind, 'cavalry') ? share * rules.rich.riders : share]));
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
  const have = counted(t), hero = heroOf(t), rams = [...trainable].filter(kind => hasUnitFlag(kind, 'ram'));
  // The town it is after, or would be; what opens its ring is trained first, and one more Ram against a ring with a Gate.
  const foe = state.war.phase === 'home' ? chooseSeat(t, home(w, p.id).rally) : state.war.target;
  const lack = foe === undefined ? undefined : lacks(t, foe, [...homeMen(t), ...armyMen(t), ...hero ? [hero] : []]);
  // Against a Gate with men above it a Catapult is wanted, whatever else can open it.
  const gate = foe === undefined ? undefined : shutGate(t, foe, home(w, p.id).rally), manned = !!gate && guarded(t, gate);
  const needed = (kind: Kind) => (!!lack && hasUnitFlag(kind, lack) || manned && hasUnitFlag(kind, 'artillery')) && !have.get(kind);
  const walled = foe !== undefined && walledIn(t, foe) && !forcedOpen(t, foe) && lack !== 'artillery', engines = difficulty.rams + (walled ? 1 : 0);
  // The engines an attack needs are trained even when the army is otherwise full.
  const cap = troopCap(w), most = Math.floor(cap * difficulty.army), weights = [...trainable].reduce((sum, kind) => sum + (mix[kind] ?? 0), 0);
  let total = troopCount(t), food = foodToSpare(t);
  // The price of the next Tier is kept too, whatever else the list is busy with: an army would eat its gold as it comes.
  const next = p.tier < 3 && !finishedKeep(t)!.upgrade ? w.balance.kingdom.tiers[String(p.tier + 1) as '2'].cost : FREE;
  const saving = { gold: Math.max(state.saving.gold, next.gold), wood: Math.max(state.saving.wood, next.wood), ore: Math.max(state.saving.ore, next.ore) };
  const least = rules.minArmy[Math.min(p.tier, rules.minArmy.length) - 1] * difficulty.army, used = new Set<number>();
  const rank = (kind: Kind) => needed(kind) ? -2 : rams.includes(kind) ? (have.get(kind) ?? 0) < engines ? -1 : Infinity : (have.get(kind) ?? 0) / (mix[kind] || 0.5);
  for (const kind of [...sources.keys()].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))) {
    const building = sources.get(kind)!, ram = rams.includes(kind), must = needed(kind), count = have.get(kind) ?? 0;
    // None is trained whom the Farms could not feed.
    if (food < eatenBy(w, kind)) continue;
    if (used.has(building.id) || total >= (ram || must ? cap : most) || rank(kind) === Infinity) continue;
    // No kind takes much more than its share of the army, so that room is left for the others.
    if (!ram && !must && count > Math.ceil(most * (mix[kind] ?? 0) / Math.max(1, weights))) continue;
    const cost = w.balance.kingdom.training[kind as 'footman'].cost;
    // While the army is small it takes what it needs, but no large part of the price of a step that comes first.
    const first = (of: 'gold' | 'wood' | 'ore') => state.keeps && total >= rules.minArmy[0] * difficulty.army && cost[of] > state.saving[of] * rules.smallShare ? state.saving[of] : 0;
    // An engine for walls it knows is not put off for the list: without one the next attack is wasted.
    const keeps = (of: 'gold' | 'wood' | 'ore') => cost[of] + (!cost[of] || must || ram && walled ? 0 : total >= least ? saving[of] * rules.saveShare : first(of)), kept = { gold: keeps('gold'), wood: keeps('wood'), ore: keeps('ore') };
    if (!canPay(p, kept, t.floor)) continue;
    if (!act(t, { type: 'train', building: building.id, kind, count: 1 })) continue;
    used.add(building.id); have.set(kind, count + 1); total++; food -= eatenBy(w, kind);
  }
}

/**
 * The troops and the hero at one think: who is hurt or free, the danger at home, the war, the party; whoever has no task keeps to the town.
 */
export function stepTroops(t: Think) {
  const { w, p, state } = t, rules = w.balance.kingdom.ai.raid, at = home(w, p.id), hero = heroOf(t), tactics = w.balance.aiDifficulties[p.difficulty];
  noteFoes(t);
  trainHeroSkills(w, p);
  if (hero) {
    const reach = w.balance.tuning.ai.visionRadius;
    useHeroAbilities(w, p, hero, foesOf(t).soldiers.filter(u => distance(u, hero) < reach).map(u => w.units.find(real => real.id === u.id)!), tactics.tactics);
    if (hero.hp < hero.maxHp * tactics.retreatHp) state.resting = true;
    else if (hero.hp >= hero.maxHp * w.balance.kingdom.ai.war.heroWell) delete state.resting;
    if (state.resting && state.party?.hero) delete state.party;
  } else { delete state.resting; if (state.party?.hero) delete state.party; }
  const danger = stepDefence(t);
  stepWar(t, danger);
  stepParty(t, danger);
  stepTowerMen(t);
  stepGateRepair(t);
  if (!stepShop(t, danger) && hero && !state.party?.hero && !(danger && !state.resting)) {
    const away = distance(hero, at.heroSpawn);
    if (state.resting) { if (away > rules.hurtFar && hero.order !== 'retreat') act(t, { type: 'order', ids: [hero.id], order: 'retreat' }); }
    else if (!armyHero(t) && away > rules.heroFar && distance(hero.goal, at.heroSpawn) > rules.hurtFar) act(t, { type: 'order', ids: [hero.id], order: 'move', point: at.heroSpawn });
  }
  if (danger) return;
  for (const r of w.regiments) {
    if (r.team !== p.id || r.index >= ATTACK.melee) continue;
    const men = homeMen(t).filter(u => u.regiment === r.index);
    if (!men.length) continue;
    if (distance(middleOf(men), at.rally) > rules.regimentFar && distance(r.goal, at.rally) > rules.heroFar) act(t, { type: 'order', ids: [], regiments: [r.index], order: 'move', point: at.rally });
  }
}
