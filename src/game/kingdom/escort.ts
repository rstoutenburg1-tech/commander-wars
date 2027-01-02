import { clumpRadius, regimentTroops } from '../combat';
import { allied, clearWay, commandRegiment, copyPoint, distance, projectWalkable, route, slotGround, unitFootprint, walkable, type ActionRefusal, type Point, type Regiment, type Unit, type World } from '../core';
import { inSafeArea, yardGround, type MerchantYard } from '../maps';
import { hasUnitFlag, isTroopDefinition, isWorkerKind, statsFor } from '../units';
import { isFinished } from './buildings';
import { inView } from './knowledge';
import { besideGate, outsideMerchant, roundYard } from './merchant-ground';
import { tellSeat } from './notice';
import { isMarket } from './trade';
import { wayOut } from './yard-way';

/**
 * Escorts (ADR 0016): a Regiment under a `follow` order with a `target` goes with that worker of its alliance. It walks
 * behind it, so that it is never in the worker's way; it goes at an enemy who attacks or comes near what it guards, and then
 * back. Numbers in Balance `kingdom.escort`. Nobody escorts a hero (ADR 0017): he calls his troops with Summon.
 *
 * Who escorts a Caravan does so for good (#242): `Regiment.convoy` is its Market. A Caravan that is lost is waited for at the Market,
 * which is the target meanwhile, and the next one is escorted. An order may name the Market in place of its Caravan.
 */

/** Metres an escort may be from its charge for the way between them to be looked for, when a straight line will not do. */
const FIND_WAY = 40;
export const escortable = (kind: string) => isWorkerKind(kind);
export const isEscorting = (w: World, r: Regiment) => !!w.kingdom && r.movement === 'follow' && r.target !== undefined;
const chargeOf = (w: World, team: number, id: unknown) => w.units.find(u => u.id === id && u.hp > 0 && (escortable(u.kind) || isMarket(u) && isFinished(u)) && allied(w, team, u.team));
/** What is guarded for a Market: the Caravan it has, else the Market itself until it has one. Undefined when there is neither. */
const convoyOf = (w: World, team: number, market: number | undefined) => market === undefined ? undefined : w.units.find(u => u.market === market && u.hp > 0 && allied(w, team, u.team)) ?? chargeOf(w, team, market);

/** Why following a hero, by the order without a target or by the `escort` action, is refused (ADR 0017); null in Classic. */
export const followRefusal = (w: World): ActionRefusal | null => w.kingdom ? { reason: 'cannot-follow', message: 'Troops do not follow the hero: Summon them to him' } : null;

/**
 * Why a `follow` order is refused; null when it is accepted, or is no such order. With a target: an enemy, a hero, or no Unit at all,
 * answer alike. Without one it means the hero, which only builders, who do not follow anyway, may be sent.
 */
export function escortRefusal(w: World, seat: number, a: { order?: unknown; target?: unknown; ids?: unknown; regiments?: unknown }): ActionRefusal | null {
  if (!w.kingdom || a.order !== 'follow') return null;
  if (a.target === undefined) {
    const ids = Array.isArray(a.ids) ? a.ids : [];
    const army = Array.isArray(a.regiments) && a.regiments.length > 0 || w.units.some(u => u.team === seat && u.hp > 0 && ids.includes(u.id) && (isTroopDefinition(u.kind) || hasUnitFlag(u.kind, 'hero')));
    return army ? followRefusal(w) : null;
  }
  if (chargeOf(w, seat, a.target)) return null;
  return { reason: 'cannot-escort', message: 'Troops can escort your own or an ally\'s Carts, Caravans and builders' };
}

/** The Regiments listed, and those of the listed troops, escort the target, for a Market its Caravan. False when refused or there is no Regiment among them. */
export function orderEscort(w: World, seat: number, ids: readonly number[], regiments: readonly number[], target: number): boolean {
  if (escortRefusal(w, seat, { order: 'follow', target })) return false;
  const indices = new Set([...regiments, ...w.units.filter(u => ids.includes(u.id) && u.team === seat && u.hp > 0 && isTroopDefinition(u.kind)).map(u => u.regiment)]);
  const charge = convoyOf(w, seat, target)?.id ?? target;
  for (const index of indices) commandRegiment(w, seat, index, 'follow', undefined, charge);
  return indices.size > 0;
}

/** What a Regiment has been told to escort: by its standing order, or by what it is doing. */
const guarded = (r: Regiment) => r.order?.movement === 'follow' && r.order.target !== undefined ? r.order.target : r.movement === 'follow' ? r.target : undefined;

/** True while the Regiment escorts a Caravan, or waits at its Market for the next one. */
export function escortsCaravan(w: World, r: Regiment): boolean {
  const id = guarded(r);
  if (id === undefined) return false;
  const charge = chargeOf(w, r.team, id);
  return r.convoy !== undefined || !!charge && (isMarket(charge) || charge.market !== undefined);
}

/** Gives an escort another Unit to guard without a new order: what it is doing goes on, a rout too. */
function regard(r: Regiment, id: number, to: number) {
  if (r.order?.movement === 'follow' && r.order.target === id) r.order.target = to;
  if (r.movement === 'follow' && r.target === id) r.target = to;
}

/**
 * Whose Caravan is gone go to its Market and take the next one. Those whose escorted Unit is no more otherwise hold where they are, and
 * their owner is told once. Run before the Regiments' step.
 */
export function stepEscorts(w: World) {
  const told = new Set<number>(), lost = new Set<number>();
  for (const r of w.regiments) {
    const id = guarded(r);
    if (id === undefined) { delete r.convoy; continue; }
    const charge = chargeOf(w, r.team, id);
    if (charge) { if (isMarket(charge)) r.convoy = charge.id; else if (charge.market !== undefined) r.convoy = charge.market; else delete r.convoy; }
    const next = charge && !isMarket(charge) ? charge : convoyOf(w, r.team, r.convoy);
    if (next) {
      if (next !== charge) regard(r, id, next.id);
      if (!charge && regimentTroops(w, r).length && !lost.has(r.team)) { lost.add(r.team); tellSeat(w, r.team, 'The Caravan your troops were escorting is lost. They go to its Market for the next one.'); }
      continue;
    }
    delete r.convoy;
    commandRegiment(w, r.team, r.index, 'hold');
    if (!regimentTroops(w, r).length || told.has(r.team)) continue;
    told.add(r.team);
    tellSeat(w, r.team, 'What your troops were escorting is gone. They hold where they are.');
  }
}

/** The nearest enemy seen who is at the charge: within `near` of it, or going for it from within `leash`. */
function threat(w: World, team: number, charge: Unit): Unit | undefined {
  const rules = w.balance.kingdom.escort;
  let best: Unit | undefined, gap = Infinity;
  for (const e of w.units) {
    if (e.hp <= 0 || e.garrison !== undefined || !(isTroopDefinition(e.kind) || hasUnitFlag(e.kind, 'hero')) || allied(w, team, e.team)) continue;
    const d = distance(e, charge);
    if (d >= gap || d > rules.near && !(d <= rules.leash && (e.target ?? e.autoTarget) === charge.id) || !inView(w, team, e)) continue;
    best = e; gap = d;
  }
  return best;
}

/** The point `far` metres along the way from `from` through `points`, or its end when it is shorter. */
function alongWay(from: Point, points: readonly Point[], far: number): Point {
  for (const to of points) {
    const length = distance(from, to);
    if (length >= far) return { x: from.x + (to.x - from.x) * far / length, z: from.z + (to.z - from.z) * far / length };
    far -= length; from = to;
  }
  return copyPoint(from);
}

/** A point by the yard's fence, moved straight out from it until a body of `reach` all round is clear: the Caravan may pass close along it. */
function offFence(yard: MerchantYard, p: Point, reach: number): Point {
  let by = -Infinity, out = p;
  for (const side of yardGround(yard).sides) {
    const d = (p.x - side.from.x) * side.out.x + (p.z - side.from.z) * side.out.z;
    if (d > by) { by = d; out = side.out; }
  }
  const short = reach + 1.01 - by;
  return short <= 0 ? p : { x: p.x + out.x * short, z: p.z + out.z * short };
}

/** A man's spot behind what he escorts, drawn in toward the middle where a fence or a bridge rail lies between: beyond it he would walk all the way round. */
export function escortSpot(w: World, r: Regiment, u: Unit, reach: number): Point {
  // A spot that jostling has moved out of the clump is drawn back into it: nobody trails behind on the strength of it.
  const far = Math.hypot(u.spot!.x, u.spot!.z);
  if (far > reach) u.spot = { x: u.spot!.x * reach / far, z: u.spot!.z * reach / far };
  const ground = (share: number) => slotGround(w, { x: r.goal.x + u.spot!.x * share, z: r.goal.z + u.spot!.z * share }, u);
  const whole = ground(1);
  // The middle itself may be off walkable ground (it is where they stood, on the average): nothing can be told from there.
  if (!walkable(r.goal, w.map, w.structures, w.units)) return whole;
  const clear = (p: Point) => clearWay(r.goal, p, w.map, w.structures, w.units);
  return clear(whole) ? whole : [0.6, 0.3].map(ground).find(clear) ?? whole;
}

/** Where an escorting Regiment goes now. Undefined while there is nothing to guard. */
export function escortGoal(w: World, r: Regiment, troops: readonly Unit[]): Point | undefined {
  const charge = chargeOf(w, r.team, r.target);
  if (!charge || !troops.length) return undefined;
  // A Market stands on ground nobody walks on: the way is looked for from the troops.
  const on = (p: Point) => projectWalkable(p, w.map, w.structures, w.units, isMarket(charge) ? troops[0] : charge);
  const enemy = threat(w, r.team, charge);
  if (enemy) return on(enemy);
  const together = w.regiments.filter(group => group.team === r.team && group.movement === 'follow' && group.target === r.target).map(group => ({ group, men: regimentTroops(w, group) })).filter(({ men }) => men.length);
  const at = Math.max(0, together.findIndex(({ group }) => group === r)), radii = together.map(({ men }) => clumpRadius(w, men));
  // Behind a worker: the place is drawn after it and never pushed, so a Cart that waits, or turns round in a yard or a Gate, is left be.
  const rules = w.balance.kingdom.escort, box = isMarket(charge) ? unitFootprint(charge)! : undefined;
  // Two walk side by side, so that none trails far back; more follow in the same way behind them.
  const row = at - at % 2, pair = together.length > row + 1;
  const gap = Math.max(rules.gap, radii[at] + rules.room / 2) + (box ? Math.hypot(box.halfWidth, box.halfDepth) : 0) + radii.slice(0, row).reduce((sum, reach) => sum + reach, 0) * 2;
  // Beside the other of its pair it stands off the line: the hold and the line behind are reckoned from where that puts it.
  const aside = pair ? (at % 2 ? 1 : -1) * radii[at] : 0, turn = Math.atan2(aside, gap), stand = Math.hypot(gap, aside);
  const away = distance(r.goal, charge), { merchant } = w.map, { yard } = merchant, trading = charge.market !== undefined && inSafeArea(merchant, charge);
  // The place behind: on the line from the Caravan to where they were bound, beside the other Regiment of the pair. Where a bridge rail or
  // the like lies across that line, it is as far back along the way there instead.
  const behind = (): Point => {
    const clear = (from: Point, to: Point) => clearWay(from, to, w.map, w.structures, w.units);
    const bearing = Math.atan2(r.goal.z - charge.z, r.goal.x - charge.x) - turn, back = { x: Math.cos(bearing), z: Math.sin(bearing) }, middle = { x: charge.x + back.x * gap, z: charge.z + back.z * gap };
    // Only from near by: a way over half the Map would be looked for at every step, and they walk to the line's place by their own ways.
    if (away <= FIND_WAY && !clear(charge, middle)) return alongWay(charge, route(charge, r.goal, w.map, w.structures, w.units, statsFor(w, charge.kind).radius), gap);
    const place = { x: middle.x - back.z * aside, z: middle.z + back.x * aside };
    return !aside || clear(middle, place) ? place : middle;
  };
  if (yard && charge.market !== undefined) {
    // It may leave by another gate than it came in by: its escort goes round to that one, and never through the yard.
    // Beside that gate on the side of the selling spot, the nearest place to the Caravan while it sells.
    const to = trading ? besideGate(w, wayOut(yard, charge), yard.sellingSpot, radii[at]) : away <= stand + 1 ? r.goal : offFence(yard, behind(), radii[at]);
    const middle = { x: troops.reduce((sum, u) => sum + u.x, 0) / troops.length, z: troops.reduce((sum, u) => sum + u.z, 0) / troops.length }, next = roundYard(yard, middle, to, radii[at]);
    return next === r.goal ? copyPoint(next) : on(next);
  }
  if (away <= stand + 1) return copyPoint(r.goal);
  // While a Caravan trades nobody can hurt it: its escort waits outside the merchant's fence, beside the opening.
  if (trading) return on(outsideMerchant(w, r.goal, radii[at]));
  return on(behind());
}
