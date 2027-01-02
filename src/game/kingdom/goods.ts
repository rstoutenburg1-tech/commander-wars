import { bodyFits, boxDistance, clearRoute, connectedOnGround, copyPoint, distance, enemies, freeGroundNear, home, localPlayer, roundBox, spawn, type ActionRefusal, type GroundBox, type Point, type Resource, type Unit, type World } from '../core';
import { hasUnitFlag, statsFor, unitDefinition, unitDefinitionWithFlag, type Kind } from '../units';
import { buildingBox } from './body';
import { isFinished, kingdomBuildings } from './buildings';
import { foodFrom } from './food';
import { tellSeat } from './notice';
import { noteRemoved } from './sight';
import { standPlace } from './work';
import { isWorkplace, maxWorkers, noteStaff, rateOf } from './workers';

/**
 * Goods and Carts (ADR 0016). A finished producer makes its resource into its own store while builders work at it (workers.ts). Its Carts take a load each to the Keep, and
 * the seat has it only when a Cart unloads. Carts walk as builders do: a goal beside a building, and combat moves them there.
 */

/** Metres a Cart must get from where it was to count as getting on. */
const MOVED = 1;
/** Times a Cart picks another place without getting on before it counts as having no way. */
const TRIES = 3;

let makers: Map<string, Resource> | undefined;
/** The resource a Unit of this kind makes, if it is a producer. */
export const resourceMadeBy = (kind: string): Resource | undefined =>
  (makers ??= new Map(kingdomBuildings().flatMap(building => building.makes ? [[building.kind, building.makes] as const] : []))).get(kind);

export interface GoodsInfo {
  /** `rate`: what it makes in a second now, with those of its `workers` who are at work; `workers` counts those on their way too. `full`: the store
   * is at its limit and work has stopped. `carts` are the living ones, `cartsMax` the most there may be. A Farm has no store and no Carts. */
  producer?: { resource: Resource | 'food'; store?: number; limit?: number; full?: true; rate: number; carts?: number; cartsMax?: number; workers: number; workersMax: number };
  carrying?: { resource: Resource; amount: number };
}
/** What the HUD says about a selected producer or Cart; nothing for any other Unit. */
export function goodsInfo(w: World, unit: Unit): GoodsInfo {
  if (!w.kingdom) return {};
  if (unit.carrying) return { carrying: { ...unit.carrying } };
  const resource = resourceMadeBy(unit.kind);
  if (!isWorkplace(unit.kind) || !isFinished(unit)) return {};
  const rules = w.balance.kingdom.goods, carts = w.units.filter(u => u.hp > 0 && u.producer === unit.id).length;
  const workers = w.units.filter(u => u.hp > 0 && u.post === unit.id), atWork = workers.filter(u => u.working).length;
  const rate = Math.round((resource ? rateOf(w, unit, atWork) : foodFrom(w, atWork) / 60) * 1000) / 1000;
  if (!resource) return { producer: { resource: 'food', rate, workers: workers.length, workersMax: maxWorkers(w) } };
  return { producer: { resource, store: Math.floor(unit.store ?? 0), limit: rules.limit, ...unit.storeFull && { full: true as const }, rate: unit.storeFull ? 0 : rate, carts, cartsMax: rules.cartLimit, workers: workers.length, workersMax: maxWorkers(w) } };
}

const HIRE_TEXT: Record<string, string> = {
  'not-kingdom': 'Carts are for Kingdom matches only',
  invalid: 'Name a mine, quarry or mill',
  'not-yours': 'That is not a building of yours',
  'no-carts': 'That building has no Carts',
  unfinished: 'That building is not finished',
};
/** The Carts a producer is to have: the first ones and those hired, also while a lost one is still to be replaced. */
export const fleetOf = (w: World, producer: Unit) => producer.fleet ?? w.balance.kingdom.goods.carts;

/** Why the seat cannot hire a Cart for this building now; null when it can. */
export function hireCartRefusal(w: World, seat: number, id: unknown): ActionRefusal | null {
  const refused = (reason: string, message = HIRE_TEXT[reason]): ActionRefusal => ({ reason, message }), rules = w.balance.kingdom.goods;
  if (!w.kingdom) return refused('not-kingdom');
  if (!Number.isSafeInteger(id)) return refused('invalid');
  const building = w.units.find(u => u.id === id && u.team === seat && u.hp > 0);
  if (!building) return refused('not-yours');
  if (!resourceMadeBy(building.kind)) return refused('no-carts');
  if (!isFinished(building)) return refused('unfinished');
  if (fleetOf(w, building) >= rules.cartLimit) return refused('cart-limit', `It has all ${rules.cartLimit} Carts it can have`);
  const player = w.players[seat], { gold, wood, ore } = rules.cartPrice;
  return player.gold < gold || player.wood < wood || player.ore < ore ? refused('cost', `Need ${gold} gold, ${wood} wood and ${ore} ore`) : null;
}

/** One more Cart for the own producer, paid now; it comes out in the next step. */
export function hireCart(w: World, seat: number, id: unknown): boolean {
  if (hireCartRefusal(w, seat, id)) return false;
  const producer = w.units.find(u => u.id === id)!;
  const player = w.players[seat], { gold, wood, ore } = w.balance.kingdom.goods.cartPrice;
  player.gold -= gold; player.wood -= wood; player.ore -= ore;
  firstCarts(w, producer).unshift(w.time);
  producer.fleet = fleetOf(w, producer) + 1;
  return true;
}

/** A Cart or Caravan was hit: its owner is told, not more often than the Balance says (each of the two on its own). */
export function cartAttacked(w: World, cart: Unit) {
  const player = w.players[cart.team], warned = unitDefinition(cart.kind).flags.caravan ? 'caravanWarnedAt' : 'cartWarnedAt';
  if (!player || player[warned] !== undefined && w.time - player[warned] < w.balance.kingdom.goods.attackedNotice) return;
  player[warned] = w.time;
  tellSeat(w, cart.team, `Your ${unitDefinition(cart.kind).hud.name} is under attack.`);
}

/** Open ground beside a producer for a new Cart: the side toward home, clear of other bodies. */
export function beside(w: World, producer: Unit, radius: number): Point {
  const box = buildingBox(w, producer)!, round = roundBox(box, radius + w.balance.kingdom.work.standOff), toward = home(w, producer.team).heroSpawn;
  const spots: Point[] = [];
  for (let s = 0; s < round.length; s += 2 * radius) spots.push(round.at(s));
  spots.sort((a, b) => distance(a, toward) - distance(b, toward));
  const open = spots.find(at => bodyFits(at, radius, w.map, w.structures, w.units) && connectedOnGround(toward, at, w.map, w.structures, w.units) &&
    w.units.every(u => u.hp <= 0 || distance(u, at) >= radius + statsFor(w, u.kind).radius));
  return open ?? freeGroundNear(w, spots[0], radius) ?? spots[0];
}

/** When its next Carts come: at first the ones it starts with, a moment apart. */
function firstCarts(w: World, producer: Unit): number[] {
  const rules = w.balance.kingdom.goods;
  return producer.cartsDue ??= Array.from({ length: rules.carts }, (_, i) => w.time + i * rules.cartStagger);
}

/** Marks a store that is full, and tells its owner once until it has been under half full again. */
function noteStore(w: World, producer: Unit) {
  const rules = w.balance.kingdom.goods, store = producer.store!;
  if (store < rules.limit) { delete producer.storeFull; if (store < rules.limit / 2) delete producer.fullTold; return; }
  producer.storeFull = true;
  if (producer.fullTold) return;
  producer.fullTold = true;
  tellSeat(w, producer.team, `The store of your ${unitDefinition(producer.kind).hud.name} is full and work has stopped.${fleetOf(w, producer) < rules.cartLimit ? ' Hire another Cart.' : ''}`);
}

/** Makes goods, and the Carts a producer lacks: the first ones a moment apart, a hired one at once, a lost one after the Balance delay. */
function produce(w: World, producer: Unit, atWork: number, carts: number, dt: number) {
  const rules = w.balance.kingdom.goods;
  producer.store = Math.min(rules.limit, (producer.store ?? 0) + rateOf(w, producer, atWork) * dt);
  noteStore(w, producer);
  producer.fleet ??= rules.carts;
  const due = firstCarts(w, producer);
  for (let lacking = producer.fleet - carts - due.length; lacking > 0; lacking--) due.push(w.time + rules.replaceSeconds);
  while (due.length && due[0] <= w.time + 1e-9) {
    due.shift();
    const kind = unitDefinitionWithFlag('cart').id as Kind;
    const cart = spawn(w, producer.team, kind, beside(w, producer, statsFor(w, kind).radius), -1);
    cart.producer = producer.id; cart.haul = 'returning';
  }
}

/** The Cart stops where it is. */
export function stand(cart: Unit) { cart.order = 'hold'; cart.goal = { x: cart.x, z: cart.z }; clearRoute(cart); }

/** A Cart with no way waits, looks again later, and its owner hears of it once for as long as any Cart of his has none. */
function noWay(w: World, cart: Unit) {
  const run = cart.cartRun!;
  if (!run.blocked && !w.units.some(u => u.team === cart.team && u.kind === cart.kind && u.hp > 0 && u.cartRun?.blocked)) tellSeat(w, cart.team, `A ${unitDefinition(cart.kind).hud.name} of yours can find no way and is waiting.`);
  run.blocked = true; run.look = w.time + w.balance.kingdom.goods.lookSeconds;
  delete run.since; delete run.tries;
  cart.haul = 'waiting';
  stand(cart);
}

/** Where a Cart or Caravan is going: what it turns to once there, whether a point is there, and a place to walk to that is none of `others`. */
export interface Destination { face: Point; arrived(p: Point): boolean; place(others: readonly Point[]): Point | undefined }

/** A place beside a building. */
export function besideBuilding(w: World, mover: Unit, building: Unit): Destination {
  const box = buildingBox(w, building) as GroundBox;
  return { face: building, arrived: p => boxDistance(p, box) <= w.balance.kingdom.goods.reach, place: others => standPlace(w, mover, box, others) };
}

/** Sends the Cart on toward its destination. True once it is there. */
export function walkTo(w: World, cart: Unit, to: Destination, workers: readonly Unit[]): boolean {
  const rules = w.balance.kingdom.goods;
  if (to.arrived(cart)) {
    delete cart.cartRun;
    if (distance(cart, cart.goal) > 0 || cart.order !== 'hold') stand(cart);
    cart.facing = Math.atan2(to.face.x - cart.x, to.face.z - cart.z);
    return true;
  }
  const run = cart.cartRun ??= {};
  if (run.look !== undefined && w.time < run.look) { cart.haul = 'waiting'; if (cart.order !== 'hold') stand(cart); return false; }
  if (run.since === undefined || Math.hypot(cart.x - run.x!, cart.z - run.z!) >= MOVED) {
    // It has got on since the last look.
    if (run.since !== undefined) { delete run.tries; delete run.blocked; }
    run.x = cart.x; run.z = cart.z; run.since = w.time;
  }
  const stuck = w.time - run.since >= rules.stuckSeconds;
  const radius = statsFor(w, cart.kind).radius;
  const good = !stuck && cart.order === 'move' && to.arrived(cart.goal) && bodyFits(cart.goal, radius, w.map, w.structures, w.units) &&
    connectedOnGround(cart, cart.goal, w.map, w.structures, w.units);
  if (!good) {
    if (stuck) { run.since = w.time; run.tries = (run.tries ?? 0) + 1; if (run.tries >= TRIES) { noWay(w, cart); return false; } }
    const others = workers.filter(u => u !== cart).map(u => u.goal);
    // Stuck on the way to one place, it tries another.
    if (stuck) others.push(copyPoint(cart.goal));
    const place = to.place(others);
    if (!place) { noWay(w, cart); return false; }
    delete run.look;
    cart.order = 'move'; cart.goal = copyPoint(place); clearRoute(cart);
  }
  return false;
}

const reach = (w: World, cart: Unit, building: Unit, workers: readonly Unit[]) => walkTo(w, cart, besideBuilding(w, cart, building), workers);

/** One step of one Cart's round. */
function haul(w: World, cart: Unit, producer: Unit | undefined, keep: Unit | undefined, workers: readonly Unit[]) {
  const rules = w.balance.kingdom.goods, load = cart.carrying;
  if (!load) {
    // A Cart with nothing to carry and nowhere to get it is gone: no killer, no experience, nothing said.
    if (!producer) { cart.hp = 0; noteRemoved(w, cart); return; }
    if (!reach(w, cart, producer, workers)) { if (!cart.cartRun?.blocked) cart.haul = 'returning'; return; }
    if ((producer.store ?? 0) < rules.load - 1e-6) { cart.haul = 'waiting'; return; }
    producer.store = Math.max(0, producer.store! - rules.load);
    cart.carrying = { resource: resourceMadeBy(producer.kind)!, amount: rules.load };
    cart.haul = 'loading'; cart.haulUntil = w.time + rules.loadSeconds;
    return;
  }
  if (cart.haul === 'loading' && producer && w.time < cart.haulUntil! - 1e-9) return;
  if (!keep) return;
  if (!reach(w, cart, keep, workers)) { delete cart.haulUntil; if (!cart.cartRun?.blocked) cart.haul = 'toKeep'; return; }
  if (cart.haul !== 'unloading') { cart.haul = 'unloading'; cart.haulUntil = w.time + rules.unloadSeconds; return; }
  if (w.time < cart.haulUntil! - 1e-9) return;
  w.players[cart.team][load.resource] += load.amount;
  delete cart.carrying; delete cart.haulUntil;
  if (producer) cart.haul = 'returning'; else { cart.hp = 0; noteRemoved(w, cart); }
}

export function stepGoods(w: World, dt: number) {
  const producers = new Map<number, Unit>(), workplaces: Unit[] = [], keeps: (Unit | undefined)[] = [], workers: Unit[] = [], carts: Unit[] = [], fleet = new Map<number, number>(), posted = new Map<number, number>(), atWork = new Map<number, number>();
  const count = (map: Map<number, number>, id: number) => map.set(id, (map.get(id) ?? 0) + 1);
  for (const u of w.units) {
    // A client's picture knows nothing of an enemy's goods, and makes none up.
    if (u.hp <= 0 || w.fogged && enemies(w, localPlayer(w), u.team)) continue;
    if (u.producer !== undefined) { carts.push(u); workers.push(u); count(fleet, u.producer); }
    else if (unitDefinition(u.kind).category === 'worker') { workers.push(u); if (u.post !== undefined) { count(posted, u.post); if (u.working) count(atWork, u.post); } }
    else if (!isFinished(u)) continue;
    else if (hasUnitFlag(u.kind, 'keep')) keeps[u.team] ??= u;
    else if (isWorkplace(u.kind)) { workplaces.push(u); if (resourceMadeBy(u.kind)) producers.set(u.id, u); }
  }
  for (const place of workplaces) {
    const working = atWork.get(place.id) ?? 0;
    noteStaff(w, place, posted.get(place.id) ?? 0, working);
    if (producers.has(place.id)) produce(w, place, working, fleet.get(place.id) ?? 0, dt);
  }
  for (const cart of carts) haul(w, cart, producers.get(cart.producer!), keeps[cart.team], workers);
}
