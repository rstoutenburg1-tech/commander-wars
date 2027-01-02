import { trainHeroSkills, useHeroAbilities } from '../../ai';
import { distance, home, type Unit } from '../../core';
import { hasUnitFlag, isStructureUnit, isTroopDefinition, type Kind } from '../../units';
import { isFinished, kingdomBuildings } from '../buildings';
import { branchesOf, buildingLevel, levelSpec, seatBranch, upgradeRefusal } from '../levels';
import { branchKind } from '../training';
import { eatenBy } from '../food';
import { FREE, type Price } from './state';
import { troopCap } from '../troops';
import { stepCall } from './call';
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

const profileOf = (t: Think) => t.w.balance.kingdom.ai.profiles[t.p.id % t.w.balance.kingdom.ai.profiles.length];

/** What the list's `keep` step waits for, which no level is paid out of: its whole price, and of a ring one Gate's, which is paid piece by piece. */
function keptForList(t: Think): Price {
  const { state, w } = t;
  if (!state.keeps) return FREE;
  const step = (w.balance.kingdom.ai.order as readonly { walls?: boolean }[])[state.step ?? -1];
  return step?.walls ? w.balance.kingdom.gates.timber.cost : state.saving;
}

/** The Branch named with the first upgrade of a type: the profile's, or the type's first where the Balance does not have it; none once chosen. */
function branchToName(t: Think, type: string): string | undefined {
  if (seatBranch(t.w, t.p.id, type)) return undefined;
  const branches = branchesOf(t.w, type), wanted = (profileOf(t).branches as Record<string, string> | undefined)?.[type];
  return wanted && Object.hasOwn(branches, wanted) ? wanted : Object.keys(branches)[0];
}

/**
 * Orders the next level of the troop buildings, the lowest level first and one building of a type at a time; with none it can pay for,
 * sets the first one's price aside for training to leave alone. Never with enemies at home or with fewer troops than `upgrade.army`.
 */
export function stepUpgrades(t: Think) {
  const { w, p, state } = t, rules = w.balance.kingdom.ai;
  delete state.levelSaving;
  if (!finishedKeep(t) || state.danger || troopCount(t) < rules.upgrade.army * rules.difficulty[p.difficulty].army) return;
  const kept = keptForList(t), floor = { gold: t.floor.gold + kept.gold, wood: t.floor.wood + kept.wood, ore: t.floor.ore + kept.ore };
  const wanted = kingdomBuildings().flatMap(definition => {
    if (!definition.levels) return [];
    const own = t.own.filter(u => u.hp > 0 && u.kind === definition.kind);
    if (own.some(u => u.upgrade)) return [];
    return own.filter(isFinished).flatMap(building => {
      const branch = branchToName(t, definition.id), refused = upgradeRefusal(w, p.id, building.id, branch)?.reason;
      if (refused && refused !== 'cost') return [];
      const to = buildingLevel(building) + 1;
      return [{ building, branch, to, type: definition.id, cost: levelSpec(w, building, to)!.cost }];
    });
  }).sort((a, b) => a.to - b.to || a.building.id - b.building.id);
  const ordered = new Set<string>();
  for (const { building, branch, type, cost } of wanted) {
    if (ordered.has(type) || !canPay(p, cost, floor)) continue;
    if (act(t, { type: 'upgradeBuilding', building: building.id, ...branch !== undefined && { branch } })) ordered.add(type);
  }
  const next = wanted[0];
  if (!ordered.size && next) state.levelSaving = { gold: next.cost.gold + kept.gold, wood: next.cost.wood + kept.wood, ore: next.cost.ore + kept.ore };
}

/**
 * Each idle troop building gets one recruit, as long as the Farms feed him, the kind furthest behind its share of the mix first, while the cap allows it and what the
 * list is saving for stays covered. Below `minArmy` nothing is held back. A Branch's kind has its share of the mix once a building
 * of the seat can train it; until then the basic troop of that building has it. While a Branch's kind that is furthest behind is
 * short of a good, no kind after it spends that good: the cheaper ones would take it as it comes and it would never be trained.
 */
export function stepArmy(t: Think) {
  const { w, p, state } = t, rules = w.balance.kingdom.ai, difficulty = rules.difficulty[p.difficulty];
  if (!finishedKeep(t)) return;
  const rich = p.tier === 3 && p.gold >= rules.rich.gold;
  const sources = new Map<Kind, Unit>();
  const trainable = new Set<Kind>();
  for (const building of t.own) {
    if (building.hp <= 0 || !isFinished(building) || !isStructureUnit(building.kind)) continue;
    const definition = kingdomBuildings().find(entry => entry.kind === building.kind);
    if (definition?.regiment === undefined) continue;
    const branch = buildingLevel(building) >= 2 ? branchKind(w, p.id, definition.id) : undefined;
    for (const entry of [...definition.trains ?? [], ...branch ? [{ kind: branch, tier: undefined }] : []]) {
      if ((entry.tier ?? 1) > p.tier) continue;
      trainable.add(entry.kind);
      // Nothing is queued where an upgrade is under way. Of two buildings the higher one: its men may be elite.
      const other = sources.get(entry.kind);
      if (!building.queue?.length && !building.upgrade && (!other || buildingLevel(building) >= buildingLevel(other))) sources.set(entry.kind, building);
    }
  }
  if (!sources.size) return;
  const branchKinds = new Set<Kind>(), short = new Set<'gold' | 'wood' | 'ore'>();
  const shares = { ...profileOf(t).mix } as Record<string, number>;
  for (const definition of kingdomBuildings()) {
    const kinds = Object.values(branchesOf(w, definition.id)).map(branch => branch.kind);
    if (!kinds.length) continue;
    const share = kinds.reduce((sum, kind) => sum + (shares[kind] ?? 0), 0), branch = branchKind(w, p.id, definition.id);
    for (const kind of kinds) delete shares[kind];
    if (branch) branchKinds.add(branch);
    const to = branch && trainable.has(branch) ? branch : definition.trains![0].kind;
    if (share) shares[to] = (shares[to] ?? 0) + share;
  }
  // The troops are capped, so gold that piles up goes into better ones.
  const mix = Object.fromEntries(Object.entries(shares).map(([kind, share]) => [kind, rich && hasUnitFlag(kind as Kind, 'cavalry') ? share * rules.rich.riders : share]));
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
    const level = state.levelSaving ?? FREE;
    const keeps = (of: 'gold' | 'wood' | 'ore') => cost[of] + (!cost[of] || must || ram && walled ? 0 : Math.max(level[of], total >= least ? saving[of] * rules.saveShare : first(of))), kept = { gold: keeps('gold'), wood: keeps('wood'), ore: keeps('ore') };
    if (!must && !ram && [...short].some(of => cost[of])) continue;
    if (!canPay(p, kept, t.floor)) {
      // A small army never waits.
      if (branchKinds.has(kind) && total >= least) for (const of of ['gold', 'wood', 'ore'] as const) if (cost[of] && p[of] < kept[of] + t.floor[of]) short.add(of);
      continue;
    }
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
  stepCall(t, danger);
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
