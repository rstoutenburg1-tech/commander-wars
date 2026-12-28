import { bodyFits, connectedOnGround, distance, route, type Point, type Unit, type World } from '../core';
import { crossesYard, inSafeArea, lanePoint, lineAt, lineNearest, yardGround, type MerchantYard } from '../maps';
import { statsFor } from '../units';
import { stand, walkTo } from './goods';
import { roundYard } from './merchant-ground';

/**
 * How a Caravan goes through the yard of the trading post (ADR 0016, docs/trading-post-fence.md). It walks to a gate as it walks anywhere, then follows the
 * Map's path to the selling spot and on to a gate. It keeps to the right of the path, so that two who meet pass each other, and waits behind one
 * who stands before it. `Unit.yardWay` holds where it is. Numbers in Balance `kingdom.trade.yard`.
 */

/** How far ahead of itself on the path a Caravan heads for: beyond the distance at which a walker slows down to arrive. */
const LOOK = 2.5;
/** It has reached a place on the path when it is this near to it along the path, and a gate when it is this near to the ground before it. */
const THERE = 0.35, AT_GATE = 1.5;
/** It has gone by a corner of the yard when it is this near to the ground off it. */
const AT_CORNER = 2;
/** So far along the path from where it last was it is looked for: a path may come close to itself. */
const SLIP = 4;

type End = 0 | 1;
const ENDS: readonly End[] = [0, 1];
/** The direction in which one walks the line who comes in at this end of it. */
const inward = (end: End) => end === 0 ? 1 : -1;
const mouth = (yard: MerchantYard, end: End): Point => { const { line } = yardGround(yard); return lineAt(line, end === 0 ? 0 : line.length); };
const alongPath = (yard: MerchantYard, end: End) => { const { line, sell } = yardGround(yard); return end === 0 ? sell : line.length - sell; };

const reachable = (w: World, caravan: Unit, p: Point) => bodyFits(p, statsFor(w, caravan.kind).radius, w.map, w.structures, w.units) && connectedOnGround(caravan, p, w.map, w.structures, w.units);
/** The way from a to b that keeps out of the yard: its length, and the corner of the yard to go by first when the shortest way leads through it. Undefined when there is none. */
function outside(w: World, yard: MerchantYard, caravan: Unit, a: Point, b: Point, corners = 0): { length: number; via?: Point } | undefined {
  const radius = statsFor(w, caravan.kind).radius, way = [a, ...route(a, b, w.map, w.structures, w.units, radius)];
  if (!way.some((p, i) => i > 0 && crossesYard(yard, way[i - 1], p))) return { length: way.reduce((sum, p, i) => i ? sum + distance(way[i - 1], p) : 0, 0) };
  const via = corners < 3 ? roundYard(yard, a, b, radius) : b;
  if (via === b || !reachable(w, caravan, via)) return undefined;
  const on = outside(w, yard, caravan, via, b, corners + 1);
  return on && { length: distance(a, via) + on.length, via };
}
/**
 * The gates to come in and leave by with the least way in all. To drive through is preferred to turning round in the yard, up to `detour` metres of
 * it; and of two ways as long the one that comes in by the nearer gate. `came`: it is inside already, by that gate, and only the way out is chosen.
 */
function gatesFor(w: World, yard: MerchantYard, caravan: Unit, home: Point, came?: End): { in: End; out: End } | undefined {
  const { detour } = w.balance.kingdom.trade.yard;
  const open = ENDS.filter(end => reachable(w, caravan, mouth(yard, end)));
  const going = open.map(end => came === undefined ? outside(w, yard, caravan, caravan, mouth(yard, end))?.length : 0), leaving = open.map(end => outside(w, yard, caravan, mouth(yard, end), home)?.length);
  let best: { in: End; out: End } | undefined, least = Infinity;
  for (const into of came === undefined ? open : [came]) open.forEach((out, i) => {
    // A gate with no way known that keeps out of the yard still counts, as the last choice.
    const there = came === undefined ? going[open.indexOf(into)] ?? 1e4 : 0, back = leaving[i] ?? 1e4;
    const cost = there * 1.5 + alongPath(yard, into) + alongPath(yard, out) + back + (into === out ? detour : 0);
    if (cost < least) { least = cost; best = { in: into, out }; }
  });
  return best;
}

/** One step along the path to the metre `to` of it. True once it is there. */
function follow(w: World, caravan: Unit, yard: MerchantYard, to: number, direction: number, caravans: readonly Unit[]): boolean {
  const { line } = yardGround(yard), way = caravan.yardWay!, tune = w.balance.kingdom.trade.yard, radius = statsFor(w, caravan.kind).radius;
  const at = way.at = lineNearest(line, caravan, way.at - SLIP, way.at + SLIP), left = (to - at) * direction;
  if (left <= THERE) { stand(caravan); delete way.since; delete way.side; return true; }
  if (way.since === undefined || Math.hypot(caravan.x - way.x!, caravan.z - way.z!) >= 1) {
    way.x = caravan.x; way.z = caravan.z; way.since = w.time;
    // Past what it went round, it keeps to the right again.
    if (way.side && ++way.side.gone > 3) delete way.side;
  }
  const held = w.time - way.since, room = 2 * radius + tune.room;
  // One who turns round in the yard first lets those on the other side of the path by.
  const turning = way.heading !== undefined && way.heading !== direction;
  const ahead = caravans.some(other => {
    const its = other.yardWay;
    if (other === caravan || !its?.inside || its.heading !== direction) return false;
    const gap = (its.at - at) * direction;
    return gap < room && (gap > 0 || gap === 0 && other.id < caravan.id || turning && gap > -room);
  });
  if (ahead && held < tune.patience) { if (caravan.order !== 'hold') stand(caravan); return false; }
  way.heading = direction;
  // Somebody stands in its way: it tries the middle of the path and then the other side.
  if (!ahead && held >= w.balance.kingdom.goods.stuckSeconds) { way.side = { lane: ((way.side?.lane ?? 0) + 1) % 3, gone: 0 }; way.since = w.time; }
  const s = at + direction * Math.min(LOOK, left), lane = tune.lane * (1 - (way.side?.lane ?? 0));
  const fits = (p: Point) => bodyFits(p, radius, w.map, w.structures, w.units);
  let goal = lanePoint(line, s, direction, lane);
  if (!fits(goal)) goal = lineAt(line, s);
  caravan.order = 'move'; caravan.goal = goal;
  return false;
}

/** A Caravan that is in the yard and has no note of its way (a client's picture has none): it came in by the nearer gate and goes on by the other. */
function noted(w: World, yard: MerchantYard, caravan: Unit) {
  if (caravan.yardWay || !inSafeArea(w.map.merchant, caravan)) return;
  const { line, sell } = yardGround(yard), at = lineNearest(line, caravan), first = at < sell === (caravan.carrying?.resource !== 'gold');
  caravan.yardWay = { in: first ? 0 : 1, out: first ? 1 : 0, inside: true, at };
}

/** Walks to p outside the yard as it walks anywhere. True when it is within `near` of it. */
function walkBy(w: World, caravan: Unit, p: Point, near: number, workers: readonly Unit[]): boolean {
  if (distance(caravan, p) <= near) { delete caravan.cartRun; return true; }
  walkTo(w, caravan, { face: p, arrived: at => distance(at, p) <= near - 0.1, place: () => reachable(w, caravan, p) ? p : undefined }, workers);
  return false;
}

/** On to the selling spot by way of a gate. True once it stands there. `home` is where it will take the gold. */
export function toSellingSpot(w: World, yard: MerchantYard, caravan: Unit, home: Point, workers: readonly Unit[]): boolean {
  noted(w, yard, caravan);
  if (!caravan.yardWay) {
    // One that has found no way looks again only now and then, as walkTo has it.
    if (caravan.cartRun?.look !== undefined && w.time < caravan.cartRun.look) return false;
    const gates = gatesFor(w, yard, caravan, home), { line } = yardGround(yard), into = gates?.in ?? 0;
    caravan.yardWay = { in: into, out: gates?.out ?? 1, at: into === 0 ? 0 : line.length, via: outside(w, yard, caravan, caravan, mouth(yard, into))?.via };
  }
  const way = caravan.yardWay, { sell } = yardGround(yard);
  if (!way.inside) {
    const before = mouth(yard, way.in);
    if (way.via) { if (walkBy(w, caravan, way.via, AT_CORNER, workers)) way.via = outside(w, yard, caravan, caravan, before)?.via; }
    else if (walkBy(w, caravan, before, AT_GATE, workers)) way.inside = true;
    if (!way.inside) {
      // With its gate shut, or no way on, it chooses again.
      if (caravan.cartRun?.tries || caravan.cartRun?.blocked || !reachable(w, caravan, before)) delete caravan.yardWay;
      return false;
    }
  }
  return follow(w, caravan, yard, sell, inward(way.in), workers);
}

/** Out of the yard with the gold, by the gate that is best for the way home, and round the yard when that leads past it. True once it is on its way home, or was not in the yard. */
export function outOfYard(w: World, yard: MerchantYard, caravan: Unit, home: Point | undefined, workers: readonly Unit[]): boolean {
  noted(w, yard, caravan);
  const way = caravan.yardWay;
  if (!way?.inside) {
    if (!way?.via || !home || caravan.cartRun?.tries || caravan.cartRun?.blocked) { delete caravan.yardWay; return true; }
    if (walkBy(w, caravan, way.via, AT_CORNER, workers)) way.via = outside(w, yard, caravan, caravan, home)?.via;
    return false;
  }
  if (!way.leaving) { way.leaving = true; if (home) way.out = gatesFor(w, yard, caravan, home, way.in)?.out ?? way.out; }
  const { line } = yardGround(yard);
  if (!follow(w, caravan, yard, way.out === 0 ? 0 : line.length, -inward(way.out), workers)) return false;
  const via = home && outside(w, yard, caravan, caravan, home)?.via;
  if (!via) { delete caravan.yardWay; return true; }
  delete way.inside; way.via = via;
  return false;
}

/** The gate by which a Caravan in the yard will leave it, as an index of the yard's own gates. */
export const wayOut = (yard: MerchantYard, caravan: Unit) => yardGround(yard).ends[caravan.yardWay?.out ?? 1];
