import { distance, type Player, type Point, type Unit, type World } from '../../core';
import { hasUnitFlag, isStructureUnit, statsFor } from '../../units';
import { targetGap } from '../body';
import { buildingPrice, buildRefusal } from '../build';
import { buildingDefinition, isFinished, kingdomBuildings, type BuildingDefinition } from '../buildings';
import { isDefence, isGate } from '../defences';
import { tierRefusal } from '../tiers';
import { act, builders, canPay, finishedKeep, freeBuilders, keepOf, type Think } from './act';
import { stepMarkets } from './market';
import { stepRing, stepTowers, type Progress } from './ring';
import { GROUND_TESTS, depositSite, deposits, keepSite, planTown, stepLanes, townSite, woodsSite, type Found } from './sites';
import { FREE, kingdomAiState, type Price } from './state';
import { farmsWanted, stepStaff } from './staff';
import { stepArmy, stepTroops, troopCount } from './troops';

/**
 * The computer player of Kingdom mode (ADR 0016): a list of steps from Balance `kingdom.ai.order`, not a planner. At each think it
 * takes the first step whose goal is not met, so that what is lost is built again, and it does everything through the same actions
 * as a player. Beside the list it trains, repairs, trades, defends and attacks (troops.ts, war.ts).
 */

/** `atTier`: not before the Keep is at this Tier. `keep`: its price is kept from training however small the army is.
 * `surplus`: only while it has more wood than this and less gold than this. */
interface Step { atTier?: number; keep?: boolean; surplus?: { wood: number; gold: number }; build?: string; count?: number; builders?: number; troops?: number; tier?: number; walls?: boolean; towers?: boolean }

/** How often a builder is sent to one building before it is given up. */
const GIVE_UP = 5;

function buildStep(t: Think, step: Step, anchor: Point, lanesKnown: boolean): Progress | 'none' {
  const { w, p, state } = t, rules = w.balance.kingdom.ai, profile = rules.profiles[p.id % rules.profiles.length];
  const id = step.build === 'first' ? profile.first : step.build === 'second' ? profile.second : step.build!;
  const definition: BuildingDefinition | undefined = buildingDefinition(id);
  // A building this game does not have is left out of the list.
  if (!definition) return 'met';
  const count = step.count!;
  const standing = t.own.filter(u => u.hp > 0 && u.kind === definition.kind);
  if (standing.length >= count) return standing.filter(isFinished).length >= count ? 'met' : 'underway';
  // A builder is on his way to see the ground: the price is kept for him.
  if (standing.length + t.own.filter(u => u.plan && !u.plan.from && u.plan.building === id).length >= count) {
    state.waiting = `${id}: looking at the ground`;
    // One more mill does not hold up the list.
    if (standing.length && definition.woods) return 'underway';
    if (!definition.unique) state.saving = { ...w.balance.kingdom.buildings[id as keyof typeof w.balance.kingdom.buildings].cost };
    return 'wait';
  }
  if (p.tier < Math.max(definition.tier ?? 1, step.atTier ?? 1)) return 'underway';
  if (step.surplus && (p.wood < step.surplus.wood || p.gold > step.surplus.gold)) return 'underway';
  if (definition.needs && !t.own.some(u => u.kind === buildingDefinition(definition.needs)!.kind && isFinished(u))) return 'underway';
  if (!definition.unique && !finishedKeep(t)) return 'underway';
  if (!builders(t).length) return 'underway';
  // No Deposit left to take: nothing is saved for a mine that cannot be.
  if (definition.deposit && !deposits(t, definition.deposit, anchor).some(d => !t.own.some(u => u.deposit === d.id))) return 'underway';
  const cost = w.balance.kingdom.buildings[id as keyof typeof w.balance.kingdom.buildings].cost;
  // With no Lumber Mill one is ordered with whatever wood there is (`buildingPrice`).
  const price = definition.unique ? FREE : definition.makes === 'wood' ? buildingPrice(w, p.id, definition) : cost;
  state.waiting = `${id}: cost`;
  // What there was no room for is not saved for: the list goes on past it. In the town that is so only once the narrower lanes have
  // been tried too: a ring begun meanwhile would take the ground.
  const inTown = !definition.unique && !definition.deposit && !definition.woods, noRoom = (state.exhausted[id] ?? 0) > (inTown ? 1 : 0);
  if (!canPay(p, price, id === 'lumbermill' && !standing.length ? FREE : t.floor)) { if (noRoom) return 'underway'; state.saving = { ...price }; return 'wait'; }
  const free = freeBuilders(t);
  // A new Keep does not wait for a builder to be done.
  const workers = free.length || !definition.unique ? free : builders(t);
  state.waiting = `${id}: builder`;
  // Without a free builder the list goes on: a later step may be the one that trains him.
  if (!workers.length) { if (!state.saving.gold && !state.saving.wood && !state.saving.ore) state.saving = { ...price }; return 'underway'; }
  // The town is laid out round its ways: they are worked out first.
  state.waiting = `${id}: site`;
  if (inTown && !lanesKnown) return 'wait';
  // The search for one more mill leaves some of the think's site checks to what comes after it, which goes on meanwhile.
  const most = w.balance.kingdom.ai.sitesPerThink, extra = standing.length > 0 && !!definition.woods;
  if (extra) { t.checks = Math.min(1, t.checks ?? most); t.ground = GROUND_TESTS / 2; }
  const found: Found = definition.unique ? keepSite(t, definition) : definition.deposit ? depositSite(t, definition, anchor)
    : definition.woods ? woodsSite(t, definition, anchor) : townSite(t, definition, anchor);
  if (extra) { t.checks = Math.max(0, most - 1); t.ground = GROUND_TESTS / 2; }
  if (found === 'none') return inTown && state.exhausted[id] === 1 ? 'wait' : 'none';
  // A search that has come to nothing before does not hold up the list.
  if (found === 'searching') { if (noRoom || extra) return 'underway'; state.saving = { ...price }; return 'wait'; }
  const nearest = [...workers].sort((a, b) => distance(a, found.point) - distance(b, found.point) || a.id - b.id)[0];
  if (!act(t, { type: 'build', building: id, point: found.point, yaw: found.yaw, ids: [nearest.id] }, true)) return 'underway';
  // A ring not yet begun is planned again, round what now stands.
  if (inTown && state.ring && !state.ring.begun) state.ring = undefined;
  return 'acted';
}

function run(t: Think, step: Step, anchor: Point, lanesKnown: boolean): Progress | 'none' {
  const { w, p, state } = t, difficulty = w.balance.kingdom.ai.difficulty[p.difficulty];
  if (step.build) return buildStep(t, step, anchor, lanesKnown);
  if (step.troops !== undefined) return troopCount(t) >= step.troops ? 'met' : 'underway';
  if (step.walls) return finishedKeep(t) ? stepRing(t, anchor, lanesKnown) : 'underway';
  if (step.towers) return finishedKeep(t) && p.tier >= (step.atTier ?? 1) ? stepTowers(t) : 'underway';
  const keep = finishedKeep(t);
  if (step.builders !== undefined) {
    const want = Math.min(step.builders, difficulty.builders);
    const queued = keep?.queue?.length ?? 0, alive = builders(t).length;
    if (alive + queued >= want) return alive >= want ? 'met' : 'underway';
    if (!keep) return 'underway';
    const cost = w.balance.kingdom.training.builder.cost;
    state.waiting = 'builder: cost';
    if (!canPay(p, cost, t.floor)) { state.saving = { ...cost }; return 'wait'; }
    return act(t, { type: 'train', building: keep.id, kind: 'builder' }) ? 'acted' : 'underway';
  }
  if (p.tier >= step.tier!) return 'met';
  if (!keep || keep.upgrade) return 'underway';
  const refused = tierRefusal(w, p.id)?.reason;
  state.waiting = `tier ${step.tier}: ${refused ?? 'go'}`;
  const price = w.balance.kingdom.tiers[String(step.tier) as '2'].cost;
  if (refused === 'cost' || !refused && !canPay(p, price, t.floor)) { state.saving = { ...price }; return 'wait'; }
  // A building the Tier asks for is going up: nothing further down the list takes its price meanwhile.
  if (refused === 'needs-more-buildings' && t.own.some(u => u.hp > 0 && u.build && kingdomBuildings().some(b => b.kind === u.kind && b.tier === step.tier! - 1))) {
    state.saving = { ...price };
    return 'wait';
  }
  if (refused) return 'underway';
  return act(t, { type: 'upgradeKeep' }) ? 'acted' : 'underway';
}

const costsNoGold = (t: Think, step: Step) => !!step.build && t.w.balance.kingdom.buildings[step.build as 'farm']?.cost.gold === 0;

/** The first step of the list whose goal is not met, worked on. */
function stepList(t: Think, anchor: Point, lanesKnown: boolean) {
  const { w, p, state } = t, rules = w.balance.kingdom.ai, has = (id: string) => t.own.some(u => u.kind === buildingDefinition(id)!.kind);
  // Without a mill no wood comes in for a Farm: the mill first.
  const farms = has('goldmine') && has('lumbermill') ? farmsWanted(t) : 0;
  // The Farms its people need come before the list, once a mine is begun; step -1. With two of them the Barracks go first: a Farm would
  // take the ground of one that was lost.
  const order: Record<number, Step> & { length: number } = { ...rules.order as readonly Step[], length: rules.order.length, [-1]: { build: 'farm', count: farms, keep: true } };
  if (w.time < state.gapUntil) return;
  state.saving = { ...FREE };
  delete state.step; delete state.waiting; delete state.keeps;
  let held: { step: number; waiting?: string; saving: Price } | undefined;
  const farm = buildingDefinition('farm')!.kind, first = t.own.filter(u => u.kind === farm).length < 2 ? 0 : rules.order.findIndex(step => 'build' in step && step.build === 'barracks') + 1;
  const turns = rules.order.map((_, i) => i);
  turns.splice(first, 0, -1);
  for (const i of turns) {
    if ((state.deferred[i] ?? 0) > w.time) continue;
    // While a step waits for gold alone, mills and farms, which cost none, go on with the timber it does not need.
    if (held && !costsNoGold(t, order[i])) continue;
    const result = run(t, order[i], anchor, lanesKnown);
    if (result === 'met' || result === 'underway') continue;
    if (result === 'wait' && !held && state.saving.gold > p.gold && p.wood >= state.saving.wood && p.ore >= state.saving.ore) {
      held = { step: i, waiting: state.waiting, saving: { ...state.saving } };
      t.floor = { gold: t.floor.gold, wood: t.floor.wood + held.saving.wood, ore: t.floor.ore + held.saving.ore };
      if (order[i].keep) state.keeps = true;
      continue;
    }
    if (held && result === 'wait') break;
    if (result === 'none') { state.deferred[i] = w.time + rules.retrySeconds * Math.min(8, 2 ** Math.max(0, (state.exhausted[order[i].build ?? ''] ?? 1) - 1)); continue; }
    state.step = i;
    if (order[i].keep) state.keeps = true;
    if (result === 'acted') { delete state.waiting; state.gapUntil = w.time + rules.stepGap * rules.difficulty[p.difficulty].delay; }
    if (held) state.saving = held.saving;
    return;
  }
  if (held) Object.assign(state, held);
}

/** Notes who has gone to look at ground for a building; a place that proved no good once seen is not tried again. */
function followPlans(t: Think) {
  const { w, p, state } = t;
  for (const key in state.looking) {
    const { building, kind, point, yaw } = state.looking[key], builder = t.own.find(u => u.id === Number(key));
    if (builder?.plan?.building === building && builder.plan.point && distance(builder.plan.point, point) < 0.01) continue;
    delete state.looking[key];
    if (!builder || t.own.some(u => u.kind === kind && distance(u, point) < 2)) continue;
    if (buildRefusal(w, p.id, building, point, yaw)?.reason !== 'cost') state.bad.push({ x: point.x, z: point.z, yaw });
  }
  for (const u of t.own) {
    const definition = u.plan?.point && buildingDefinition(u.plan.building);
    if (definition) state.looking[u.id] = { building: definition.id, kind: definition.kind, point: { ...u.plan!.point! }, yaw: u.plan!.yaw ?? 0 };
  }
}

/** Unfinished buildings with nobody on them get a builder; one nobody can get to is given up. */
function finishSites(t: Think) {
  const { w, state } = t;
  const sites = t.own.filter(u => u.hp > 0 && u.build);
  for (const key in state.sent) if (!sites.some(u => u.id === Number(key))) delete state.sent[key];
  if (!sites.length) return;
  const tended = new Set(builders(t).map(u => u.job));
  const free = freeBuilders(t);
  // The Keep, then Gates, then the rest, the nearest first.
  const rank = (u: Unit) => hasUnitFlag(u.kind, 'keep') ? 0 : isGate(u) ? 1 : 2;
  for (const worker of free) {
    const site = sites.filter(u => !tended.has(u.id)).sort((a, b) => rank(a) - rank(b) || distance(a, worker) - distance(b, worker) || a.id - b.id)[0];
    if (!site) return;
    tended.add(site.id);
    state.sent[site.id] = (state.sent[site.id] ?? 0) + 1;
    if (state.sent[site.id] > GIVE_UP && !hasUnitFlag(site.kind, 'keep')) { act(t, { type: 'cancelBuild', id: site.id }); continue; }
    act(t, { type: 'work', ids: [worker.id], target: site.id });
  }
}

/** A Cart this near to where it was first held has not got away. */
const JAMMED = 4;
/**
 * A Cart that has found no way for `jamSeconds` is shut in: the building it stands against comes down, else the one it serves, and
 * nothing is put on that spot again. Only when it can be paid for again.
 */
function unjam(t: Think) {
  const { w, p, state } = t;
  const stuck = t.own.filter(u => u.hp > 0 && u.producer !== undefined && u.cartRun?.blocked);
  // One that finds a way for a moment and is held at the same spot again is still shut in.
  for (const key in state.jam) if (!t.own.some(u => u.id === Number(key) && distance(u, state.jam[key]) < JAMMED)) delete state.jam[key];
  for (const cart of stuck) {
    if (w.time - (state.jam[cart.id] ??= { since: w.time, x: cart.x, z: cart.z }).since < w.balance.kingdom.ai.jamSeconds) continue;
    delete state.jam[cart.id];
    const radius = statsFor(w, cart.kind).radius;
    const against = t.own.find(u => u.hp > 0 && !u.build && isStructureUnit(u.kind) && !hasUnitFlag(u.kind, 'keep') && !isDefence(u) && targetGap(w, cart, u) <= radius + 0.5);
    // What stands in the way comes down whatever it cost: the goods it lets in pay for another. The building the Cart serves
    // only when all its Carts are shut in and it can be built again from what there is.
    const culprit = against && against.id !== cart.producer ? against : t.own.find(u => u.id === cart.producer && u.hp > 0 && !u.build);
    const definition = culprit && kingdomBuildings().find(entry => entry.kind === culprit.kind);
    if (!culprit || !definition) continue;
    if (culprit.id === cart.producer && t.own.some(u => u.producer === culprit.id && u.hp > 0 && !u.cartRun?.blocked)) continue;
    if (culprit.id === cart.producer && !canPay(p, w.balance.kingdom.buildings[definition.id as keyof typeof w.balance.kingdom.buildings].cost)) continue;
    state.bad.push({ x: culprit.x, z: culprit.z, yaw: culprit.footprint?.yaw ?? culprit.facing });
    act(t, { type: 'demolish', id: culprit.id });
    return;
  }
}

/** Builders with nothing else to do repair: the Keep first, then Gates. */
function repair(t: Think) {
  const { w, p } = t;
  const free = builders(t).filter(u => u.job === undefined && !u.plan && u.post === undefined);
  if (!free.length) return;
  const rank = (u: Unit) => hasUnitFlag(u.kind, 'keep') ? 0 : isGate(u) ? 1 : 2;
  const damaged = t.own.filter(u => u.hp > 0 && !u.build && isStructureUnit(u.kind) && u.hp < u.maxHp - 1 &&
    (u.damagedAt === undefined || w.time - u.damagedAt >= w.balance.kingdom.work.repairQuiet));
  if (!damaged.length || p.wood + p.gold + p.ore < 1) return;
  damaged.sort((a, b) => rank(a) - rank(b) || a.hp / a.maxHp - b.hp / b.maxHp || a.id - b.id);
  act(t, { type: 'work', ids: [free[0].id], target: damaged[0].id });
}

function think(w: World, p: Player) {
  const state = kingdomAiState(w, p.id);
  const own = w.units.filter(u => u.team === p.id && u.hp > 0), mill = buildingDefinition('lumbermill')!.kind;
  // Without wood coming in nothing can be built again, so the price of a mill is never spent on anything else.
  const t: Think = { w, p, state, own, floor: own.some(u => u.kind === mill) ? FREE : { ...w.balance.kingdom.buildings.lumbermill.cost } };
  const keep = keepOf(t), start = w.kingdom!.starts.find(s => s.site === w.map.territories[p.id].site)!, anchor = keep ?? start;
  const lanesKnown = stepLanes(t, anchor);
  stepTroops(t);
  stepMarkets(t);
  followPlans(t);
  // With a Keep and no builder, a builder comes before everything; he costs no more than there is (`trainingPrice`).
  const standing = finishedKeep(t);
  if (!builders(t).length && standing) {
    state.saving = { ...w.balance.kingdom.training.builder.cost };
    if (!standing.queue?.length) act(t, { type: 'train', building: standing.id, kind: 'builder' });
  } else {
    stepStaff(t);
    stepArmy(t);
    finishSites(t);
    unjam(t);
    // Ground for what comes late is kept before the town fills up.
    const planned = lanesKnown && !!standing && planTown(t, anchor);
    if (!t.ordered) stepList(t, anchor, planned);
    repair(t);
  }
}

let observer: ((seat: number, milliseconds: number) => void) | undefined;
/** For measurements and tests: how long each think took. */
export function observeKingdomThink(watch: (seat: number, milliseconds: number) => void): () => void {
  observer = watch;
  return () => { if (observer === watch) observer = undefined; };
}

/** Runs the computer players of a Kingdom match, one seat in a step at most. */
export function stepKingdomAI(w: World) {
  if (!w.kingdom || !w.aiEnabled || w.fogged) return;
  // A seat a person plays again is forgotten: the computer starts afresh if it takes over once more.
  for (const p of w.players) if (p.controller !== 'ai' && w.kingdomAi?.[p.id]) delete w.kingdomAi[p.id];
  for (const p of w.players) {
    if (p.controller !== 'ai' || p.eliminated || kingdomAiState(w, p.id).next > w.time + 1e-9) continue;
    kingdomAiState(w, p.id).next = w.time + w.balance.aiDifficulties[p.difficulty].thinkInterval * w.balance.kingdom.ai.thinkScale;
    const from = observer && performance.now();
    think(w, p);
    observer?.(p.id, performance.now() - from!);
    return;
  }
}
