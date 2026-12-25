import { bodyFits, boxDistance, clearRoute, connectedOnGround, copyPoint, distance, home, roundBox, route, type GroundBox, type Point, type Unit, type World } from '../core';
import { isBuilderKind, statsFor, troopKinds, unitDefinition, unitDefinitionWithFlag, type Kind } from '../units';
import { buildingBox } from './body';
import { isFinished, kingdomBuildings } from './buildings';
import { resourceMadeBy } from './goods';
import { tellSeat } from './notice';
import { assignJob, dropJob, jobOf, stalled, stop } from './work';

/**
 * Workers (ADR 0016): a place of work (`BuildingDefinition.workplace`) makes something only for the builders at work beside it. A
 * builder's post is `Unit.post`, the building's id. He is an ordinary Unit there, and any other order ends the post. One who is called to a building by an order that named nobody
 * keeps his post in mind (`postAfter`) and goes back when the job is over, if there is a place.
 */

/** A builder this near his goal stands. */
export const ARRIVED = 0.5;
/** Metres between two looks for a place to stand. */
const STAND_STEP = 1.2;
/** Metres a worker keeps from where the Carts of a mine, quarry or mill load, and from the middle of their way home. */
const DOCK_ROOM = 4, WAY_ROOM = 2;
/** Metres from a place of work that those stand whom a Rally Point on it finds no work for, the first that has room. */
const RALLY_OUT = [6, 8, 4, 2];

let workplaces: Set<string> | undefined;
/** Whether builders work at a building of this kind. */
export const isWorkplace = (kind: string) => (workplaces ??= new Set(kingdomBuildings().filter(building => building.workplace).map(building => building.kind as string))).has(kind);
export const maxWorkers = (w: World) => w.balance.kingdom.goods.workers.shares.length;
const nameOf = (unit: Unit) => unitDefinition(unit.kind).hud.name;

/** A finished place of work of this seat, at which its builders can have a post. */
export const givesPosts = (producer: Unit | undefined, seat: number): producer is Unit =>
  !!producer && producer.hp > 0 && producer.team === seat && isFinished(producer) && isWorkplace(producer.kind);
/** The builders who have a post there, also those still on their way. */
export const workersOf = (w: World, producer: Unit) => w.units.filter(u => u.post === producer.id && u.hp > 0);
export const freePlaces = (w: World, producer: Unit) => Math.max(0, maxWorkers(w) - workersOf(w, producer).length);
/** The part of its full rate a place of work makes with `count` builders at work. */
export const shareOf = (w: World, count: number) => count > 0 ? w.balance.kingdom.goods.workers.shares[Math.min(count, maxWorkers(w)) - 1] : 0;
/** What a producer makes in a second with `count` builders at work. */
export const rateOf = (w: World, producer: Unit, count: number) => w.balance.kingdom.goods.rate[resourceMadeBy(producer.kind)!] * shareOf(w, count);

/** A builder with nothing to do: no job, plan or post, and standing. */
export const isIdle = (w: World, builder: Unit) => !jobOf(w, builder) && !builder.plan && builder.post === undefined && distance(builder, builder.goal) < ARRIVED;

function toSegment(p: Point, a: Point, b: Point) {
  const dx = b.x - a.x, dz = b.z - a.z, length = dx * dx + dz * dz;
  const t = length ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / length)) : 0;
  return Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t);
}
function rim(box: GroundBox, offset: number): Point[] {
  const round = roundBox(box, offset), spots: Point[] = [];
  for (let s = 0; s < round.length; s += STAND_STEP) spots.push(round.at(s));
  return spots;
}

/** Tells whether a point is out of the way of the Carts, if the building has any: off the side they load at and off their way home. */
function offTheCartsWay(w: World, producer: Unit, box: GroundBox): (at: Point) => boolean {
  if (!resourceMadeBy(producer.kind)) return () => true;
  const radius = statsFor(w, unitDefinitionWithFlag('cart').id).radius, to = home(w, producer.team).heroSpawn;
  const dock = rim(box, radius + w.balance.kingdom.work.standOff).sort((a, b) => distance(a, to) - distance(b, to))
    .find(at => bodyFits(at, radius, w.map, w.structures, w.units) && connectedOnGround(to, at, w.map, w.structures, w.units));
  if (!dock) return () => true;
  const way = [dock, ...route(dock, to, w.map, w.structures, w.units, radius - 0.01)];
  return at => distance(at, dock) >= DOCK_ROOM && way.every((p, i) => !i || toSegment(at, way[i - 1], p) >= WAY_ROOM);
}

/** A worker's own place beside the building: the nearest out of the Carts' way, else the nearest there is. */
function workPlace(w: World, builder: Unit, producer: Unit, box: GroundBox): Point | undefined {
  const radius = statsFor(w, builder.kind).radius, others = workersOf(w, producer).filter(u => u !== builder).map(u => u.goal);
  const spots = rim(box, radius + w.balance.kingdom.work.standOff).filter(at => bodyFits(at, radius, w.map, w.structures, w.units) && connectedOnGround(builder, at, w.map, w.structures, w.units))
    .sort((a, b) => distance(builder, a) - distance(builder, b));
  if (!spots.length) return undefined;
  const own = spots.filter(at => others.every(other => distance(other, at) >= 2 * radius + 0.2));
  return own.find(offTheCartsWay(w, producer, box)) ?? own[0] ?? spots[0];
}

function goToPlace(w: World, builder: Unit, producer: Unit, box: GroundBox) {
  builder.order = 'move';
  builder.goal = copyPoint(workPlace(w, builder, producer, box) ?? builder);
  clearRoute(builder);
}

/** Gives the builder a post at a place of work that has a place for him; whatever he was doing is forgotten. */
export function takePost(w: World, builder: Unit, producer: Unit) {
  dropJob(builder); delete builder.plan; delete builder.postAfter; delete builder.working;
  builder.post = producer.id; builder.tactical = true; builder.target = undefined; builder.navigationStuck = undefined;
  goToPlace(w, builder, producer, buildingBox(w, producer)!);
}

/** Before a new job: a builder `ids` names leaves his post for good, one who was only called keeps it in mind. */
export function leavePost(builder: Unit, ids: readonly number[] | undefined) {
  if (ids?.includes(builder.id)) delete builder.postAfter;
  else if (builder.post !== undefined) builder.postAfter = builder.post;
  delete builder.post;
}

/** Sends a builder whose job is over back to the post he was called from; false, and it is forgotten, when it is gone or taken. */
export function returnToPost(w: World, builder: Unit): boolean {
  const producer = builder.postAfter === undefined ? undefined : w.units.find(u => u.id === builder.postAfter);
  delete builder.postAfter;
  if (!givesPosts(producer, builder.team) || !freePlaces(w, producer)) return false;
  takePost(w, builder, producer);
  return true;
}

/** Walks the builders with a post to their places; those who stand there are at work. */
export function stepPosts(w: World, builders: readonly Unit[]) {
  const reach = w.balance.kingdom.work.reach;
  for (const builder of builders) {
    if (builder.postAfter !== undefined && builder.job === undefined && !builder.plan) returnToPost(w, builder);
    if (builder.post === undefined) continue;
    const producer = w.units.find(u => u.id === builder.post);
    if (!givesPosts(producer, builder.team)) { delete builder.post; delete builder.jobProgress; stop(builder); continue; }
    const box = buildingBox(w, producer)!, beside = boxDistance(builder, box) <= reach;
    if (!beside || builder.order !== 'hold' && distance(builder, builder.goal) > ARRIVED) {
      const radius = statsFor(w, builder.kind).radius, goal = builder.goal;
      // Pushed away, or his place is one no longer.
      if (builder.order === 'hold' || boxDistance(goal, box) > reach || !bodyFits(goal, radius, w.map, w.structures, w.units) || !connectedOnGround(builder, goal, w.map, w.structures, w.units))
        goToPlace(w, builder, producer, box);
      if (!stalled(w, builder)) continue;
      // Somebody stands on his place: he works from where he is. Else he gives up, as with a job.
      if (!beside) {
        delete builder.post; delete builder.jobProgress; stop(builder);
        const staffing = producer.staffing ??= {};
        if (!staffing.cutOff) tellSeat(w, builder.team, `A builder of yours cannot get to the ${nameOf(producer)}.`);
        staffing.cutOff = true;
        continue;
      }
    }
    delete builder.jobProgress;
    builder.order = 'hold';
    if (distance(builder, builder.goal) > 0) stop(builder);
    builder.facing = Math.atan2(producer.x - builder.x, producer.z - builder.z);
    builder.working = true;
  }
}

/** Marks a finished place of work that nobody has a post at, and tells its owner once when it has stood so for a while. */
export function noteStaff(w: World, producer: Unit, posted: number, atWork: number) {
  if (posted) {
    delete producer.noWorkers;
    if (atWork) delete producer.staffing; else if (producer.staffing) delete producer.staffing.since;
    return;
  }
  producer.noWorkers = true;
  const staffing = producer.staffing ??= {};
  staffing.since ??= w.time;
  if (staffing.told || w.time - staffing.since < w.balance.kingdom.goods.workers.noticeSeconds - 1e-6) return;
  staffing.told = true;
  tellSeat(w, producer.team, `Your ${nameOf(producer)} has no workers and makes nothing.`);
}

/** The seat's own place of work, finished or not, that stands on this point: a Rally Point there sends new builders to work. */
export const workplaceAt = (w: World, seat: number, p: Point): Unit | undefined => w.kingdom &&
  w.units.find(u => u.team === seat && u.hp > 0 && isWorkplace(u.kind) && boxDistance(p, buildingBox(w, u)!) === 0);

/** Open ground a little off a place of work, out of its Carts' way where it can be: where recruits go who find no work there. */
export function rallyBeside(w: World, producer: Unit): Point | undefined {
  const box = buildingBox(w, producer)!, from = home(w, producer.team).heroSpawn, radius = Math.max(...troopKinds().map((kind: Kind) => statsFor(w, kind).radius));
  const clear = offTheCartsWay(w, producer, box);
  let any: Point | undefined;
  for (const out of RALLY_OUT) {
    const open = rim(box, radius + out).filter(at => bodyFits(at, radius, w.map, w.structures, w.units) && connectedOnGround(from, at, w.map, w.structures, w.units))
      .sort((a, b) => distance(a, from) - distance(b, from));
    const found = open.find(clear);
    if (found) return found;
    any ??= open[0];
  }
  return any;
}

/** A new builder goes to work where the Keep's Rally Point stands on a place of work: he helps to build it, or takes a place. */
export function recruitToWork(w: World, builder: Unit): boolean {
  const player = w.players[builder.team], producer = player.rallyWork === undefined ? undefined : w.units.find(u => u.id === player.rallyWork && u.hp > 0);
  if (!producer) { delete player.rallyWork; return false; }
  if (!isFinished(producer)) {
    if (w.units.filter(u => u.hp > 0 && isBuilderKind(u.kind) && u.job === producer.id).length >= maxWorkers(w)) return false;
    assignJob(builder, producer);
    return true;
  }
  if (!freePlaces(w, producer)) return false;
  takePost(w, builder, producer);
  return true;
}
