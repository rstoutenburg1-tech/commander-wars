import { hasUnitFlag, trainableTroopKinds, unitDefinition } from '../units';
import { skillDefinitions, skillReason, type SkillId } from '../abilities';
import { STRUCTURES, homeStructure, homeStructureForRole, playerStructureIncomeLevel, playerStructureLevel, playerStructureRoleLevel, structureForIncome, structureIdsForRole, type StructureId, type StructureRole } from '../structures';
import type { AiPlannerState, Player, Unit, World } from '../core';
import { keepUpgradeReason, resourceIncome, structureUpgradeReason, structureUpgradeSpec, unlocked } from '../economy';
import { craftReason } from '../items';
import { plan, type FactValue, type Facts, type PlannerGoal, type PlannerTask } from './planner';
import { composition, send, setProduction } from './ai-support';

// The planner runs the economy (#199, ADR 0013). With `rules.aiPlanner` on, an AI player chooses a Goal (grow the economy, reach the next
// Keep Tier, field an army of a given make-up), plans Tasks (build or upgrade a Structure, upgrade the Keep, set production, train a skill,
// craft an item) with the A* of planner.ts, and sends the current Task as player actions through `applyAiAction`. A Task has a completion
// test and a time allowance; one that passes neither fails the Plan and the AI plans again, the reason recorded in `Player.planner`.
//
// The planner's model is the economy only: resources and their income, Structure levels, Keep Tier, construction in progress, and four
// flags (production in order, a skill to train, a craft due). Waiting is part of a Task: a build costs the seconds until it is affordable plus
// its build time, so the search weighs "build the forest first" against "wait for wood". What the AI does with its Regiments and hero is not
// in this ticket (#200); with the switch on that part of the present routine still runs unchanged.
//
// Numbers (profiles, goal weights, search bounds) are Balance `planner`; what depended on the seat is a profile the seat is given.

type Fact = FactValue;
type Mutable = Record<string, Fact>;
type Group = 'economy' | 'army' | 'keep';
/** Something the AI wants built: a Structure level (`to`) or the next Keep Tier (id `keep`). An opening Structure's first level starts beside other work. */
interface Want { group: Group; id: StructureId | 'keep'; to: number; opener: boolean }
interface Profile { composition: string; training: string; craft: string; firstBarracksDelay: number; laterBarracksDelay: number; keepDelayOffset: number }
interface Wanted { counts: Record<string, number>; reserve: number; interval: number }
interface Context {
  profile: Profile; wants: Want[]; next: Want | undefined; busy: boolean; wanted: Wanted; prodOk: boolean; skillNext: SkillId | undefined; craftOk: boolean;
}

type PlanObserver = (seat: number, state: Readonly<AiPlannerState>) => void;
let planObserver: PlanObserver | undefined;
/** Tests and logs see the Goal, Plan and reason each time the planner makes or drops a Plan. */
export function observePlans(observer: PlanObserver): () => void {
  planObserver = observer;
  return () => { if (planObserver === observer) planObserver = undefined; };
}

const profiles = (w: World) => w.balance.planner.profiles as Record<string, Profile>;
/** Give a seat a profile (any seat can play any profile); the planner state is made if the seat has none yet. */
export function assignAiProfile(w: World, seat: number, name: string) {
  if (!Object.hasOwn(profiles(w), name)) throw new Error(`Unknown planner profile: ${name}`);
  const p = w.players[seat];
  p.planner = { ...(p.planner ?? freshState(w, p)), profile: name };
}
function freshState(w: World, p: Player): AiPlannerState {
  return { profile: w.balance.planner.seatProfiles[p.id] ?? Object.keys(profiles(w))[0], goal: '', plan: [], step: 0, stepStart: 0, allowances: [], reason: 'first', replanAt: 0, intervalAt: -1e9 };
}

const waveOf = (w: World, p: Player, counts: Record<string, number>) => trainableTroopKinds().reduce((sum, kind) => {
  if (unlocked(w, p.id, kind)) for (const resource of ['gold', 'wood', 'ore'] as const) sum[resource] += (counts[kind] ?? 0) * w.balance.troopCosts[kind][resource];
  return sum;
}, { gold: 0, wood: 0, ore: 0 });

/** What the AI wants, from the Balance profile it plays and the clock: the old rule's order (openings, gold, wood and ore, Barracks, Workshop, Keep) as a list of wants, and what production should be. */
function assess(w: World, p: Player, visible: Unit[], st: AiPlannerState): Context {
  const tuning = w.balance.tuning.ai, cfg = w.balance.planner, profile = profiles(w)[st.profile];
  const elapsed = w.time / w.balance.aiDifficulties[p.difficulty].upgradeDelay;
  const preset = (tuning as unknown as Record<string, Record<string, number>>)[profile.composition];
  const counts = composition(w, p, visible, preset), wave = waveOf(w, p, counts), income = resourceIncome(w, p);
  const busy = !!p.keepUpgrade || w.structures.some(s => s.team === p.id && w.balance.territoryRules[w.territories[s.site].kind].playerAggregates.includes('structureLevels') && s.construction);
  const available = (id: StructureId | 'keep') => {
    if (id === 'keep') return !!w.balance.keepUpgrades[p.tier + 1] && !p.keepUpgrade;
    const site = homeStructure(w, p.id, id), spec = site && structureUpgradeSpec(w, site);
    return !!spec && (spec.requiresTier === undefined || spec.requiresTier <= p.tier) && !site.construction;
  };
  const availableRole = (role: StructureRole) => {
    const site = homeStructureForRole(w, p.id, role), spec = site && structureUpgradeSpec(w, site);
    return !!spec && (spec.requiresTier === undefined || spec.requiresTier <= p.tier) && !site.construction;
  };
  const nextLevel = (id: StructureId) => (homeStructure(w, p.id, id)?.level ?? 0) + 1;
  const wants: Want[] = [], want = (group: Group, id: StructureId | 'keep', to: number, opener = false) => { if (!wants.some(x => x.id === id && x.to === to)) wants.push({ group, id, to, opener }); };
  for (const id of cfg.openingStructures as StructureId[]) if (!playerStructureLevel(w, p.id, id) && available(id)) want('economy', id, 1, true);
  const goldProducer = structureForIncome('gold')!;
  if (playerStructureIncomeLevel(w, p.id, 'gold') < Math.min(tuning.maxResourceTier, p.tier) && available(goldProducer)) want('economy', goldProducer, nextLevel(goldProducer));
  for (const resource of ['wood', 'ore'] as const) {
    const structure = structureForIncome(resource)!;
    if (available(structure) && (wave[resource] * tuning.waveResourceFactor > income[resource] * 60 * tuning.productionSafetyFactor || playerStructureLevel(w, p.id, structure) < Math.min(p.tier, tuning.maxResourceTier))) want('economy', structure, nextLevel(structure));
  }
  const unlockTiers = [...new Set(trainableTroopKinds().flatMap(kind => {
    const { unlock, unlockAt } = unitDefinition(kind);
    return unlock && unlockAt !== 'keep' ? [Number(w.balance.tuning.economy[unlock])] : [];
  }))].sort((a, b) => a - b);
  const barracks = playerStructureRoleLevel(w, p.id, 'producesTroops'), troopProducer = structureIdsForRole('producesTroops')[0], workshop = structureIdsForRole('workshop')[0];
  const nextUnlockTier = unlockTiers.find(tier => barracks < tier);
  const economyWants = wants.length;
  if (nextUnlockTier !== undefined && availableRole('producesTroops') && (nextUnlockTier === unlockTiers[0]
    ? elapsed > profile.firstBarracksDelay : p.tier >= tuning.basePrerequisiteTier && elapsed > profile.laterBarracksDelay)) want('army', troopProducer, nextLevel(troopProducer));
  if (playerStructureRoleLevel(w, p.id, 'workshop') < tuning.craftingTierTwo && p.tier >= tuning.basePrerequisiteTier && elapsed > tuning.craftingTierTwoDelay && availableRole('workshop')) want('army', workshop, nextLevel(workshop));
  // The Keep is wanted when its time has come; the Workshop and Barracks it needs are the planner's to find (they are Tasks, not wants).
  // When it has what it needs it goes before the other upgrades: reaching the next Keep Tier is a Goal the AI works towards, not what is left over.
  if (p.tier < tuning.maxBaseTier && elapsed > p.tier * tuning.baseTierDelay + profile.keepDelayOffset && available('keep')) {
    const ready = playerStructureRoleLevel(w, p.id, 'workshop') >= 1 && barracks >= p.tier;
    wants.splice(ready ? economyWants : wants.length, 0, { group: 'keep', id: 'keep', to: p.tier + 1, opener: false });
  }

  // The first want that can be started now: an opening beside anything, the rest only when nothing is being built.
  const next = wants.find(x => available(x.id) && (x.opener || !busy));
  // What the AI saves for: the next thing it can start, else the Keep when its time is near (a Goal it is working towards: its materials are ready on the day).
  const keepDue = (p.tier * tuning.baseTierDelay + profile.keepDelayOffset) * w.balance.aiDifficulties[p.difficulty].upgradeDelay;
  const keepSoon = p.tier < tuning.maxBaseTier && available('keep') && w.time > keepDue - cfg.keepSaveLead;
  const target = next ?? (keepSoon ? { id: 'keep' as const, to: p.tier + 1 } : undefined);
  const saving = target && (target.id === 'keep' ? w.balance.keepUpgrades[p.tier + 1]?.cost : structureUpgradeSpec(w, homeStructure(w, p.id, target.id)!, target.to)?.cost);
  const sites = w.structures.filter(s => s.team === p.id && s.level > 0 && STRUCTURES[s.structure].producesTroops).length;
  const interval = !!p.keepUpgrade || p.gold < tuning.lowGoldProductionThreshold || wave.gold * sites / w.balance.rules.spawnInterval > income.gold * tuning.productionIncomeSafetyFactor
    || wave.wood * sites / w.balance.rules.spawnInterval > income.wood || wave.ore * sites / w.balance.rules.spawnInterval > income.ore ? tuning.fallbackInterval : w.balance.rules.spawnInterval;
  // Save construction materials before repeating expensive troops; gold-only infantry keeps reinforcements coming meanwhile.
  if (saving) {
    const fallback = trainableTroopKinds().find(kind => hasUnitFlag(kind, 'frontline')) ?? trainableTroopKinds()[0];
    for (const resource of ['wood', 'ore'] as const) if (p[resource] < saving[resource] + wave[resource]) {
      for (const kind of trainableTroopKinds()) if (kind !== fallback && w.balance.troopCosts[kind][resource] > 0) { counts[fallback] += counts[kind]; counts[kind] = 0; }
    }
  }
  const wanted: Wanted = { counts, reserve: Math.max(tuning.productionReserveFloor, saving?.gold ?? 0), interval };
  const held = w.time - st.intervalAt < cfg.intervalHold;
  const prodOk = trainableTroopKinds().every(kind => (p.production.counts[kind] ?? 0) === (counts[kind] ?? 0)) && p.production.reserve === wanted.reserve && (p.production.interval === interval || held);

  const known = skillDefinitions();
  const skillNext = ((cfg.trainingOrders as Record<string, readonly string[]>)[profile.training] as readonly SkillId[]).find(id => known.some(definition => definition.id === id) && skillReason(p, id, w.balance) === null);
  const craftOk = !p.craft && !next && w.time > tuning.craftDelay && p.gold > tuning.craftGoldThreshold && p.wood > tuning.craftWoodThreshold && p.ore > tuning.craftOreThreshold
    && craftReason(w, p.id, profile.craft as Parameters<typeof craftReason>[2]) === null;
  return { profile, wants, next, busy, wanted, prodOk, skillNext, craftOk };
}

const done = (w: World, p: Player, x: Want) => x.id === 'keep' ? p.tier >= x.to : (homeStructure(w, p.id, x.id)?.level ?? 0) >= x.to || x.opener && !!homeStructure(w, p.id, x.id)?.construction;

// ---- the model the search runs on ----

const HOME_RESOURCES = ['gold', 'wood', 'ore'] as const;
interface Kit { ids: StructureId[]; rates: Record<string, number[]>; waitCap: number; price: { gold: number; wood: number; ore: number } }
const num = (facts: Facts, key: string) => facts[key] as number;

const rate = (kit: Kit, facts: Facts, resource: string) => kit.ids.reduce((sum, id) => sum + (STRUCTURES[id].income === resource ? kit.rates[resource][num(facts, `lv.${id}`)] ?? 0 : 0), num(facts, `inc0.${resource}`));

/** The state `dt` seconds on: income comes in, and any construction that finishes on the way adds its level (or Keep Tier) and its income. */
function advance(kit: Kit, facts: Facts, dt: number): Facts {
  const out: Mutable = { ...facts }, keys = ['pend.keep', ...kit.ids.map(id => `pend.${id}`)];
  let left = dt;
  while (left > 0) {
    let key: string | undefined, at = Infinity;
    for (const k of keys) { const remaining = out[k] as number; if (remaining > 0 && remaining < at) { at = remaining; key = k; } }
    const span = Math.min(left, at);
    for (const resource of HOME_RESOURCES) out[resource] = Math.floor(num(out, resource) + rate(kit, out, resource) * span);
    for (const k of keys) if (num(out, k) > 0) out[k] = num(out, k) - span;
    left -= span;
    if (key && out[key] === 0) { if (key === 'pend.keep') out.tier = num(out, 'tier') + 1; else { const id = key.slice(5); out[`lv.${id}`] = num(out, `lv.${id}`) + 1; } }
  }
  out.t = num(out, 't') + dt;
  return out;
}

/** The state after waiting until `cost` is affordable (and, when `blocked`, until all construction has finished), or undefined if that takes too long or never. */
function waitFor(kit: Kit, facts: Facts, cost: { gold: number; wood: number; ore: number }, blocked: boolean): { facts: Facts; wait: number } | undefined {
  let at = facts, waited = 0;
  for (let round = 0; round < 6; round++) {
    let need = 0;
    for (const resource of HOME_RESOURCES) {
      const deficit = cost[resource] - num(at, resource);
      if (deficit > 0) need = Math.max(need, rate(kit, at, resource) > 0 ? Math.ceil(deficit / rate(kit, at, resource)) : Infinity);
    }
    const pending = pendingOf(kit, at);
    if (blocked) need = Math.max(need, ...pending, 0);
    if (need === Infinity) {
      // No income yet for what is short: nothing to do but let a construction finish, if one is running.
      if (!pending.length) return undefined;
      const step = Math.min(...pending); at = advance(kit, at, step); waited += step; continue;
    }
    if (waited + need > kit.waitCap) return undefined;
    return { facts: need > 0 ? advance(kit, at, need) : at, wait: waited + need };
  }
  return undefined;
}

const pendingOf = (kit: Kit, facts: Facts) => ['pend.keep', ...kit.ids.map(id => `pend.${id}`)].map(k => num(facts, k)).filter(v => v > 0);
function pay(facts: Mutable, cost: { gold: number; wood: number; ore: number }) { for (const resource of HOME_RESOURCES) facts[resource] = num(facts, resource) - cost[resource]; }

function startFacts(w: World, p: Player, context: Context, kit: Kit): Facts {
  const facts: Mutable = { t: 0, tier: p.tier, 'pend.keep': Math.ceil(p.keepUpgrade?.remaining ?? 0), 'prod.ok': context.prodOk, 'skill.next': context.skillNext !== undefined, 'craft.ok': context.craftOk };
  const income = resourceIncome(w, p);
  for (const resource of HOME_RESOURCES) facts[resource] = Math.floor(p[resource]);
  for (const id of kit.ids) { const site = homeStructure(w, p.id, id)!; facts[`lv.${id}`] = site.level; facts[`pend.${id}`] = Math.ceil(site.construction?.remaining ?? 0); }
  for (const resource of HOME_RESOURCES) facts[`inc0.${resource}`] = Math.max(0, Math.round((income[resource] - kit.ids.reduce((sum, id) => STRUCTURES[id].income === resource ? sum + (kit.rates[resource][homeStructure(w, p.id, id)!.level] ?? 0) : sum, 0)) * 1000) / 1000);
  return facts;
}

/** The Tasks of the economy for this seat: one build per Structure level, one per Keep Tier, and the three that cost no time. */
function economyTasks(w: World, p: Player, kit: Kit, opening: readonly string[]): PlannerTask[] {
  const tasks: PlannerTask[] = [];
  const cache = new WeakMap<Facts, Map<string, { facts: Facts; wait: number } | undefined>>();
  const reach = (key: string, facts: Facts, cost: { gold: number; wood: number; ore: number }, blocked: boolean) => {
    let byKey = cache.get(facts); if (!byKey) cache.set(facts, byKey = new Map());
    if (!byKey.has(key)) byKey.set(key, waitFor(kit, facts, cost, blocked));
    return byKey.get(key);
  };
  const price = (cost: { gold: number; wood: number; ore: number }) => cost.gold * kit.price.gold + cost.wood * kit.price.wood + cost.ore * kit.price.ore;
  tasks.push(
    { id: 'train', cost: 0.05, preconditions: f => f['skill.next'] === true, effects: f => ({ ...f, 'skill.next': false }) },
    { id: 'setProduction', cost: 0.1, preconditions: f => f['prod.ok'] === false, effects: f => ({ ...f, 'prod.ok': true }) },
    // Wait for the construction under way to finish (the next one to do so).
    {
      id: 'wait', cost: f => Math.min(...pendingOf(kit, f)),
      preconditions: f => pendingOf(kit, f).length > 0, effects: f => advance(kit, f, Math.min(...pendingOf(kit, f))),
    },
    { id: 'craft', cost: 0.2, preconditions: f => f['craft.ok'] === true, effects: f => ({ ...f, 'craft.ok': false }) },
  );
  for (const id of kit.ids) {
    const site = homeStructure(w, p.id, id)!;
    for (let to = site.level + 1; ; to++) {
      const spec = structureUpgradeSpec(w, site, to);
      if (!spec) break;
      const parallel = to === 1 && opening.includes(id), key = `build:${id}:${to}`;
      const reachable = (f: Facts) => num(f, `lv.${id}`) === to - 1 && num(f, 'tier') >= (spec.requiresTier ?? 0) && num(f, `pend.${id}`) === 0 ? reach(key, f, spec.cost, !parallel) : undefined;
      tasks.push({
        id: key,
        cost: f => { const r = reachable(f); return r ? r.wait + (parallel ? 1 : spec.time) + price(spec.cost) : 0; },
        preconditions: f => reachable(f) !== undefined,
        effects: f => {
          const out: Mutable = { ...reachable(f)!.facts }; pay(out, spec.cost); out[`pend.${id}`] = spec.time;
          return parallel ? out : advance(kit, out, spec.time);
        },
      });
    }
  }
  const workshop = structureIdsForRole('workshop')[0], troopProducer = structureIdsForRole('producesTroops')[0];
  for (const [toText, spec] of Object.entries(w.balance.keepUpgrades)) {
    const to = Number(toText), key = `keep:${to}`;
    const reachable = (f: Facts) => num(f, 'tier') === to - 1 && num(f, 'tier') >= spec.requiresTier && num(f, `lv.${workshop}`) >= 1 && num(f, `lv.${troopProducer}`) >= num(f, 'tier') ? reach(key, f, spec.cost, true) : undefined;
    tasks.push({
      id: key,
      cost: f => { const r = reachable(f); return r ? r.wait + spec.time + price(spec.cost) : 0; },
      preconditions: f => reachable(f) !== undefined,
      effects: f => { const out: Mutable = { ...reachable(f)!.facts }; pay(out, spec.cost); out['pend.keep'] = spec.time; return advance(kit, out, spec.time); },
    });
  }
  return tasks;
}

function goalFor(w: World, p: Player, kit: Kit, group: Group, context: Context): PlannerGoal {
  const wants = context.wants.filter(x => x.group === group);
  const met = (f: Facts, x: Want) => x.id === 'keep' ? num(f, 'tier') >= x.to : num(f, `lv.${x.id}`) >= x.to || x.opener && num(f, `pend.${x.id}`) > 0;
  const sequentialTime = (f: Facts, x: Want) => {
    if (met(f, x) || x.opener) return 0;
    if (x.id === 'keep') return w.balance.keepUpgrades[x.to]?.time ?? 0;
    const site = homeStructure(w, p.id, x.id)!;
    return structureUpgradeSpec(w, site, x.to)?.time ?? 0;
  };
  return {
    satisfied: f => f['prod.ok'] === true && f['skill.next'] === false && (group !== 'economy' || f['craft.ok'] === false) && wants.every(x => met(f, x)),
    // Every unmet want still has its build time to run, one after another: never more than the true cost.
    heuristic: f => wants.reduce((sum, x) => sum + sequentialTime(f, x), 0),
  };
}

const priorityOf = (w: World, p: Player, context: Context, group: Group): number => {
  const goals = w.balance.planner.goals, wants = context.wants.filter(x => x.group === group && !done(w, p, x));
  if (group === 'economy') return wants.length || context.skillNext || context.craftOk ? goals.economy : 0;
  if (group === 'army') return wants.length || !context.prodOk ? goals.army : 0;
  return wants.length ? goals.keepTier : 0;
};
const GROUPS: Group[] = ['economy', 'army', 'keep'];
const GOAL_NAME: Record<Group, string> = { economy: 'grow-economy', army: 'field-army', keep: 'next-keep-tier' };

const logged = new WeakMap<AiPlannerState, string>();
/** Tell the observer, once per change of Goal, Plan or reason. */
function log(p: Player, st: AiPlannerState) {
  const signature = `${st.goal}|${st.reason}|${st.plan.join(',')}`;
  if (logged.get(st) === signature) return;
  logged.set(st, signature); planObserver?.(p.id, st);
}

function makeKit(w: World, p: Player): Kit {
  const ids = (Object.keys(STRUCTURES) as StructureId[]).filter(id => homeStructure(w, p.id, id));
  return { ids, rates: w.balance.rules.incomeRates as unknown as Record<string, number[]>, waitCap: w.balance.planner.waitCap, price: w.balance.planner.resourcePrice };
}

/** Choose a Goal, find a Plan for it and adopt it; false when no Goal has anything to do or none has a Plan. */
function replan(w: World, p: Player, st: AiPlannerState, context: Context, reason: string): boolean {
  const cfg = w.balance.planner, limits = cfg.limits[p.difficulty], kit = makeKit(w, p), start = startFacts(w, p, context, kit), tasks = economyTasks(w, p, kit, cfg.openingStructures);
  const ranked = GROUPS.map(group => ({ group, priority: priorityOf(w, p, context, group) })).filter(g => g.priority > 0).sort((a, b) => b.priority - a.priority);
  let failure = 'idle';
  for (const { group } of ranked) {
    const result = plan(start, tasks, goalFor(w, p, kit, group, context), limits);
    if (!result.found) { failure = `no-plan:${GOAL_NAME[group]}:${result.reason}`; continue; }
    if (!result.tasks.length) continue;
    // The time each step may take: what the model says it takes, times the patience, and never less than two thinks.
    const think = w.balance.aiDifficulties[p.difficulty].thinkInterval, byId = new Map(tasks.map(t => [t.id, t]));
    let at: Facts = start; const allowances: number[] = [];
    for (const id of result.tasks) {
      const task = byId.get(id)!, next = task.effects(at);
      allowances.push(Math.max(2 * think, Math.ceil((num(next, 't') - num(at, 't')) * cfg.taskPatience) + think)); at = next;
    }
    Object.assign(st, { goal: GOAL_NAME[group], plan: result.tasks, step: 0, stepStart: w.time, allowances, reason });
    log(p, st);
    return true;
  }
  Object.assign(st, { goal: '', plan: [], step: 0, allowances: [], reason: ranked.length ? failure : 'idle' });
  return false;
}

/** Send the current Task's actions; true when they were accepted. Nothing is sent that the game would refuse. */
function act(w: World, p: Player, st: AiPlannerState, context: Context, task: string): boolean {
  const [kind, id, to] = task.split(':');
  if (kind === 'setProduction') {
    setProduction(w, p, context.wanted.counts);
    if (p.production.reserve !== context.wanted.reserve) send(w, p, { type: 'production', field: 'reserve', value: context.wanted.reserve });
    // The interval action restarts the wave timer: it is sent when the wanted value changes, and not again within `intervalHold`.
    if (p.production.interval !== context.wanted.interval && w.time - st.intervalAt >= w.balance.planner.intervalHold && send(w, p, { type: 'production', field: 'interval', value: context.wanted.interval })) st.intervalAt = w.time;
    return true;
  }
  if (kind === 'wait') return false;
  if (kind === 'train') return context.skillNext !== undefined && send(w, p, { type: 'skill', skill: context.skillNext });
  if (kind === 'craft') return context.craftOk && send(w, p, { type: 'craft', item: context.profile.craft as 'sword' });
  if (kind === 'keep') return keepUpgradeReason(w, p.id) === null && send(w, p, { type: 'upgradeKeep' });
  if (kind === 'build') {
    const site = homeStructure(w, p.id, id as StructureId);
    const opener = Number(to) === 1 && (w.balance.planner.openingStructures as readonly string[]).includes(id);
    return !!site && (opener || !context.busy) && structureUpgradeReason(w, site, p.id) === null && send(w, p, { type: 'upgradeStructure', id: site.id });
  }
  return false;
}

function complete(w: World, p: Player, context: Context, task: string): boolean {
  const [kind, id, to] = task.split(':');
  if (kind === 'setProduction') return context.prodOk;
  if (kind === 'wait') return !context.busy;
  if (kind === 'train') return context.skillNext === undefined;
  if (kind === 'craft') return !context.craftOk;
  if (kind === 'keep') return p.tier >= Number(to);
  const opener = Number(to) === 1 && (w.balance.planner.openingStructures as readonly string[]).includes(id);
  return done(w, p, { group: 'economy', id: id as StructureId, to: Number(to), opener });
}

/** One think of an AI player under the planner switch: watch the Plan, plan again when something calls for it, send the current Task. */
export function thinkEconomy(w: World, p: Player, visible: Unit[]) {
  const cfg = w.balance.planner, st = p.planner ??= freshState(w, p), delay = cfg.limits[p.difficulty].reactionDelay;
  for (let guard = 0; guard < 24; guard++) {
    const context = assess(w, p, visible, st);
    if (st.step < st.plan.length) {
      const task = st.plan[st.step];
      if (complete(w, p, context, task)) { st.step++; st.stepStart = w.time; continue; }
      if (w.time - st.stepStart > st.allowances[st.step]) {
        Object.assign(st, { goal: '', plan: [], step: 0, allowances: [], reason: `task-failed:${task}`, replanAt: w.time + delay }); log(p, st); return;
      }
      const current = priorityOf(w, p, context, GROUPS.find(g => GOAL_NAME[g] === st.goal) ?? 'economy');
      const best = Math.max(...GROUPS.filter(g => GOAL_NAME[g] !== st.goal).map(g => priorityOf(w, p, context, g)));
      const reason = best > current * (1 + cfg.goalMargin) ? 'higher-goal' : !context.prodOk && !st.plan.slice(st.step).includes('setProduction') ? 'production-changed' : undefined;
      if (reason) { if (!replan(w, p, st, context, reason)) log(p, st); else continue; return; }
      if (act(w, p, st, context, task)) continue;
      return;
    }
    if (st.plan.length) { st.reason = 'goal-reached'; Object.assign(st, { goal: '', plan: [], step: 0, allowances: [] }); }
    if (w.time < st.replanAt) return;
    const before = st.reason;
    if (!replan(w, p, st, context, before === 'goal-reached' || before.startsWith('task-failed') ? before : 'first')) { log(p, st); return; }
  }
}

/** The Plan the planner would make for one Goal group (`economy`, `army` or `keep`) from the World as it stands, without adopting it: for tests and for reading why the AI acts. */
export function previewPlan(w: World, seat: number, group: 'economy' | 'army' | 'keep', visible: Unit[] = []) {
  const p = w.players[seat], st = p.planner ?? freshState(w, p), context = assess(w, p, visible, st), kit = makeKit(w, p), cfg = w.balance.planner;
  return plan(startFacts(w, p, context, kit), economyTasks(w, p, kit, cfg.openingStructures), goalFor(w, p, kit, group, context), cfg.limits[p.difficulty]);
}
