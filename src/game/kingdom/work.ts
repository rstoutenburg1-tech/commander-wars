import { allied, bodyFits, boxDistance, clearRoute, connectedOnGround, copyPoint, distance, roundBox, type ActionRefusal, type GroundBox, type Point, type Unit, type World } from '../core';
import { isBuilderKind, refreshStats, statsFor, unitDefinition } from '../units';
import { buildingBox } from './body';
import { buildingDefinition, kingdomBuildings } from './buildings';
import { tellSeat } from './notice';
import { shareLeft } from './trees';
import { defenceRepairPrice, isGate, isWall } from './defences';
import { freePlaces, givesPosts, leavePost, returnToPost, stepPosts, takePost } from './workers';

/** Builders at work (ADR 0016): where they stand, what they build and repair, and the `work` order. */

/** Metres a builder must get nearer to count as getting on. */
const PROGRESS = 0.25;
/** Metres between two looks for a place to stand round a building. */
const STAND_STEP = 1.2;

const needsWork = (building: Unit) => !!building.build || building.hp < building.maxHp;
const nameOf = (building: Unit) => unitDefinition(building.kind).hud.name;

/** The building a builder's job names, while it is a living one of his alliance that still needs work; otherwise the job is over. */
export function jobOf(w: World, builder: Unit, units: ReadonlyMap<number, Unit> | undefined = undefined): Unit | undefined {
  if (builder.job === undefined) return undefined;
  const building = units ? units.get(builder.job) : w.units.find(u => u.id === builder.job);
  return building && building.hp > 0 && allied(w, builder.team, building.team) && needsWork(building) ? building : undefined;
}

export function dropJob(builder: Unit) { delete builder.job; delete builder.jobProgress; delete builder.unpaid; }

/** A builder who is done walks no further. */
export function stop(builder: Unit) { builder.goal = { x: builder.x, z: builder.z }; clearRoute(builder); }

/** Gives the builder a job: whatever he was walking to is forgotten. */
export function assignJob(builder: Unit, building: Unit) {
  dropJob(builder); delete builder.plan; delete builder.post; delete builder.working;
  builder.job = building.id; builder.order = 'move'; builder.tactical = true; builder.target = undefined; builder.navigationStuck = undefined; clearRoute(builder);
}

/** Gives a job by an order with these `ids`; `looked`: it is a plan being carried out, and what became of his post was settled when it was made. */
export function sendTo(builder: Unit, building: Unit, ids: readonly number[] | undefined, looked = false) {
  if (!looked) leavePost(builder, ids);
  assignJob(builder, building);
}

/** A place to stand and work from (a Cart: to load or unload at): beside the building, on ground the body fits on and can walk to, and nobody else's. */
export function standPlace(w: World, builder: Unit, box: GroundBox, others: readonly Point[], thin = false): Point | undefined {
  const radius = statsFor(w, builder.kind).radius, round = roundBox(box, radius + w.balance.kingdom.work.standOff);
  const spots: { at: Point; gap: number }[] = [];
  for (let s = 0; s < round.length; s += STAND_STEP) { const at = round.at(s); spots.push({ at, gap: distance(builder, at) }); }
  // A wall or Gate is worked from the side the builder is on: the nearest place as the crow flies may be a long way round.
  const side = (p: Point) => (p.x - box.x) * Math.sin(box.yaw) + (p.z - box.z) * Math.cos(box.yaw), own = thin ? side(builder) : 0;
  const across = (at: Point) => Number(Math.abs(own) > box.halfDepth && side(at) * own < 0);
  spots.sort((a, b) => across(a.at) - across(b.at) || a.gap - b.gap);
  const usable = (at: Point) => bodyFits(at, radius, w.map, w.structures, w.units) && connectedOnGround(builder, at, w.map, w.structures, w.units);
  const free = (at: Point) => others.every(other => distance(other, at) >= 2 * radius + 0.2);
  return (spots.find(({ at }) => free(at) && usable(at)) ?? spots.find(({ at }) => usable(at)))?.at;
}

/** True when the builder has gone so long without getting nearer his place that the building counts as out of reach. */
export function stalled(w: World, builder: Unit): boolean {
  const progress = builder.jobProgress ??= { since: w.time };
  const route = builder.navigationRoute;
  // The length of the way left where there is one, not the straight line: a way round a wall leads off before it leads in.
  let left = 0, from: Point = builder;
  for (const point of route?.points.length ? route.points : [builder.goal]) { left += distance(from, point); from = point; }
  const signature = route?.points.length ? route.signature : '';
  // A new way (the ground changed) is measured afresh, without giving him more time.
  if (progress.signature !== signature) { progress.signature = signature; progress.best = left; }
  else if (left <= progress.best! - PROGRESS) { progress.best = left; progress.since = w.time; }
  return w.time - progress.since >= w.balance.kingdom.work.stuckSeconds;
}

/** The nearest unfinished building of the builder's own seat, near enough and with no builder of its own. */
function moreWork(w: World, builder: Unit): Unit | undefined {
  const reach = w.balance.kingdom.work.moreWorkRadius;
  const taken = new Set(w.units.filter(u => u.hp > 0 && isBuilderKind(u.kind) && u.job !== undefined).map(u => u.job));
  return w.units.filter(u => u.hp > 0 && u.team === builder.team && u.build && !taken.has(u.id) && distance(builder, u) <= reach)
    .sort((a, b) => distance(builder, a) - distance(builder, b) || a.id - b.id)[0];
}

/**
 * A building is done with: its builders drop the job. Each goes back to the post he was called from, else takes a place at what he has
 * just finished, when it is a place of work of his own, else looks for the next unfinished building nearby.
 */
function release(w: World, building: Unit) {
  for (const builder of w.units) if (builder.job === building.id && builder.hp > 0) {
    dropJob(builder); delete builder.working;
    if (returnToPost(w, builder)) continue;
    if (givesPosts(building, builder.team) && freePlaces(w, building)) { takePost(w, builder, building); continue; }
    const next = moreWork(w, builder);
    if (next) assignJob(builder, next); else stop(builder);
  }
}

/** Price of a full repair of this building. The Keep has its Balance price although it was built free. */
function repairPrice(w: World, building: Unit) {
  const definition = kingdomBuildings().find(entry => entry.kind === building.kind);
  if (!definition) return defenceRepairPrice(w, building);
  const { cost, work } = w.balance.kingdom.buildings[definition.id as keyof typeof w.balance.kingdom.buildings];
  const share = w.balance.kingdom.work.repairCost;
  return { gold: cost.gold * share, wood: cost.wood * share, ore: cost.ore * share, work };
}

/** One builder's repair for `seconds` of work (already cut by his place in the line). Returns false when he cannot pay. */
function repair(w: World, builder: Unit, building: Unit, seconds: number): boolean {
  const price = repairPrice(w, building);
  if (!price) return false;
  const player = w.players[builder.team], want = Math.min(building.maxHp - building.hp, building.maxHp * seconds / price.work);
  // Paid as it goes, in proportion to the health restored; the last of a stock buys a last part of a step.
  let part = 1;
  for (const resource of ['gold', 'wood', 'ore'] as const) {
    const cost = price[resource] * want / building.maxHp;
    if (cost > 0) part = Math.min(part, player[resource] / cost);
  }
  if (part <= 1e-6) return false;
  for (const resource of ['gold', 'wood', 'ore'] as const) player[resource] = Math.max(0, player[resource] - price[resource] * want * part / building.maxHp);
  building.hp = building.maxHp - building.hp - want * part < 1e-6 ? building.maxHp : building.hp + want * part;
  return true;
}

export function stepKingdom(w: World, dt: number) {
  const builders = w.units.filter(u => u.hp > 0 && isBuilderKind(u.kind));
  for (const builder of builders) delete builder.working;
  stepPosts(w, builders);
  if (!builders.some(u => u.job !== undefined)) return;
  const units = new Map(w.units.map(u => [u.id, u])), rules = w.balance.kingdom.work;
  const atWork = new Map<Unit, Unit[]>();
  for (const builder of builders) {
    if (builder.job === undefined) continue;
    const building = jobOf(w, builder, units), box = building && buildingBox(w, building);
    if (!building || !box) { dropJob(builder); stop(builder); continue; }
    if (boxDistance(builder, box) <= rules.reach) {
      delete builder.jobProgress;
      if (distance(builder, builder.goal) > 0) stop(builder);
      builder.facing = Math.atan2(building.x - builder.x, building.z - builder.z);
      const list = atWork.get(building);
      if (list) list.push(builder); else atWork.set(building, [builder]);
      continue;
    }
    const others = builders.filter(u => u !== builder && u.job === builder.job).map(u => u.goal), radius = statsFor(w, builder.kind).radius;
    const good = boxDistance(builder.goal, box) <= rules.reach && bodyFits(builder.goal, radius, w.map, w.structures, w.units) &&
      connectedOnGround(builder, builder.goal, w.map, w.structures, w.units);
    if (!good) {
      const place = standPlace(w, builder, box, others, isWall(building) || isGate(building));
      if (place) { builder.goal = copyPoint(place); clearRoute(builder); } else builder.goal = { x: builder.x, z: builder.z };
    }
    if (stalled(w, builder)) { dropJob(builder); stop(builder); }
  }
  for (const [building, list] of atWork) {
    // The nth builder on a building adds less than the one before.
    const rate = (n: number) => rules.rates[n] ?? 0;
    if (building.build) {
      const site = building.build;
      const seconds = Math.min(site.need - site.done, list.reduce((sum, _u, n) => sum + rate(n), 0) * dt);
      list.forEach((builder, n) => { if (rate(n) > 0) builder.working = true; });
      // The trees on its ground go first (`clearing`): nothing is built meanwhile.
      const left = shareLeft(site);
      site.done += seconds;
      // Health rises with the work and damage taken meanwhile stays.
      building.hp = Math.min(building.maxHp, building.hp + building.maxHp * (1 - w.balance.kingdom.unfinishedHealth) * (left - shareLeft(site)));
      if (site.done >= site.need - 1e-6) {
        delete building.build;
        if (building.maxHp - building.hp < 1e-6) building.hp = building.maxHp;
        refreshStats(w, building.team);
        tellSeat(w, building.team, `Your ${nameOf(building)} is finished.`);
        release(w, building);
      }
      continue;
    }
    if (building.damagedAt !== undefined && w.time - building.damagedAt < rules.repairQuiet) continue;
    list.forEach((builder, n) => {
      if (rate(n) <= 0 || building.hp >= building.maxHp) return;
      if (repair(w, builder, building, rate(n) * dt)) { builder.working = true; delete builder.unpaid; }
      else if (!builder.unpaid) {
        // Told once, not every step: the mark stays until he can pay again or gets another job.
        if (!builders.some(u => u.team === builder.team && u.unpaid)) tellSeat(w, builder.team, `Repairs to your ${nameOf(building)} have stopped: nothing left to pay with.`);
        builder.unpaid = true;
      }
    });
    if (building.hp >= building.maxHp) {
      // The doors are whole again: the Gate shuts and obeys its mode from the next step of the gates.
      if (building.forced) { delete building.forced; tellSeat(w, building.team, `Your ${nameOf(building)} is repaired.`); }
      release(w, building);
    }
  }
}

const TEXT: Record<string, string> = {
  'not-kingdom': 'Builders work in Kingdom matches only',
  invalid: 'Work needs builders and a building',
  'no-builder': 'Select a builder of your own',
  'not-yours': 'That is not a building of yours or an ally\'s',
  'nothing-to-do': 'There is nothing to do there',
};
const refusal = (reason: string, message = TEXT[reason]): ActionRefusal => ({ reason, message });

function assess(w: World, seat: number, ids: unknown, target: unknown): { builders: Unit[]; building: Unit; post?: true } | ActionRefusal {
  if (!w.kingdom) return refusal('not-kingdom');
  if (!Array.isArray(ids) || !Number.isSafeInteger(target)) return refusal('invalid');
  const builders = w.units.filter(u => u.team === seat && u.hp > 0 && isBuilderKind(u.kind) && ids.includes(u.id));
  if (!builders.length) return refusal('no-builder');
  const building = w.units.find(u => u.id === target && u.hp > 0);
  if (!building || !buildingBox(w, building) || !allied(w, seat, building.team)) return refusal('not-yours');
  if (!needsWork(building)) {
    if (!givesPosts(building, seat)) return refusal('nothing-to-do');
    return builders.some(u => u.post !== building.id) && !freePlaces(w, building) ? refusal('full', `That ${nameOf(building)} has all its workers`) : { builders, building, post: true };
  }
  return { builders, building };
}

export function workRefusal(w: World, seat: number, ids: unknown, target: unknown): ActionRefusal | null {
  const found = assess(w, seat, ids, target);
  return 'reason' in found ? found : null;
}

/**
 * The listed own builders take the building as their job: an unfinished one is built, a damaged finished one repaired. An own place of
 * work that needs neither takes them as workers, the nearest first, for as many places as it has. `called`: the player named nobody (the
 * card picked them), so they keep their posts in mind.
 */
export function orderWork(w: World, seat: number, ids: unknown, target: unknown, called = false): boolean {
  const found = assess(w, seat, ids, target);
  if ('reason' in found) return false;
  const { builders, building } = found;
  if (found.post) {
    const come = builders.filter(u => u.post !== building.id).sort((a, b) => distance(a, building) - distance(b, building) || a.id - b.id);
    for (const builder of come.slice(0, freePlaces(w, building))) takePost(w, builder, building);
  } else for (const builder of builders) sendTo(builder, building, called ? undefined : builders.map(u => u.id));
  return true;
}
