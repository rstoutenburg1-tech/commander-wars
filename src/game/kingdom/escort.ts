import { clumpRadius, escortOffset, regimentTroops } from '../combat';
import { allied, commandRegiment, copyPoint, distance, projectWalkable, unitFootprint, type ActionRefusal, type Point, type Regiment, type Unit, type World } from '../core';
import { inSafeArea } from '../maps';
import { hasUnitFlag, isHeroKind, isTroopDefinition, isWorkerKind } from '../units';
import { isFinished } from './buildings';
import { inView } from './knowledge';
import { besideGate, outsideMerchant, roundYard } from './merchant-ground';
import { tellSeat } from './notice';
import { isMarket } from './trade';
import { wayOut } from './yard-way';

/**
 * Escorts (ADR 0016): a Regiment under a `follow` order with a `target` goes with that worker or hero of its alliance. It walks
 * round a hero as it does round its own, and behind a worker, so that it is never in the worker's way; it goes at an enemy who
 * attacks or comes near what it guards, and then back. Numbers in Balance `kingdom.escort`.
 *
 * Who escorts a Caravan does so for good (#242): `Regiment.convoy` is its Market. A Caravan that is lost is waited for at the Market,
 * which is the target meanwhile, and the next one is escorted. An order may name the Market in place of its Caravan.
 */

export const escortable = (kind: string) => isWorkerKind(kind) || isHeroKind(kind);
export const isEscorting = (w: World, r: Regiment) => !!w.kingdom && r.movement === 'follow' && r.target !== undefined;
const chargeOf = (w: World, team: number, id: unknown) => w.units.find(u => u.id === id && u.hp > 0 && (escortable(u.kind) || isMarket(u) && isFinished(u)) && allied(w, team, u.team));
/** What is guarded for a Market: the Caravan it has, else the Market itself until it has one. Undefined when there is neither. */
const convoyOf = (w: World, team: number, market: number | undefined) => market === undefined ? undefined : w.units.find(u => u.market === market && u.hp > 0 && allied(w, team, u.team)) ?? chargeOf(w, team, market);

/** Why a `follow` order with a target is refused; null when it is accepted, or is no such order. An enemy, or no Unit at all, answer alike. */
export function escortRefusal(w: World, seat: number, a: { order?: unknown; target?: unknown }): ActionRefusal | null {
  if (!w.kingdom || a.order !== 'follow' || a.target === undefined || chargeOf(w, seat, a.target)) return null;
  return { reason: 'cannot-escort', message: 'Troops can escort your own or an ally\'s Carts, Caravans, builders and hero' };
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
    // A routing Regiment takes no order; it is only let off its charge.
    if (r.order?.movement === 'follow') { delete r.order.target; r.order.movement = 'hold'; }
    if (r.movement === 'follow') { r.movement = 'hold'; r.target = undefined; }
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
  if (hasUnitFlag(charge.kind, 'hero')) {
    const offset = escortOffset(w.players[charge.team].escortLayout, at, together.length, charge.facing, radii);
    return on({ x: charge.x + offset.x, z: charge.z + offset.z });
  }
  // Behind a worker: the place is drawn after it and never pushed, so a Cart that waits, or turns round in a yard or a Gate, is left be.
  const rules = w.balance.kingdom.escort, box = isMarket(charge) ? unitFootprint(charge)! : undefined;
  const gap = Math.max(rules.gap, radii[at] + rules.room) + (box ? Math.hypot(box.halfWidth, box.halfDepth) : 0) + radii.slice(0, at).reduce((sum, reach) => sum + 2 * reach, 0);
  const away = distance(r.goal, charge), { merchant } = w.map, { yard } = merchant, trading = charge.market !== undefined && inSafeArea(merchant, charge);
  if (yard && charge.market !== undefined) {
    // It may leave by another gate than it came in by: its escort goes round to that one, and never through the yard.
    const to = trading ? besideGate(w, wayOut(yard, charge), r.goal, radii[at]) : away <= gap + 1 ? r.goal : outsideMerchant(w, { x: charge.x + (r.goal.x - charge.x) * gap / away, z: charge.z + (r.goal.z - charge.z) * gap / away }, radii[at]);
    const middle = { x: troops.reduce((sum, u) => sum + u.x, 0) / troops.length, z: troops.reduce((sum, u) => sum + u.z, 0) / troops.length }, next = roundYard(yard, middle, to, radii[at]);
    return next === r.goal ? copyPoint(next) : on(next);
  }
  if (away <= gap + 1) return copyPoint(r.goal);
  // While a Caravan trades nobody can hurt it: its escort waits outside the merchant's fence, beside the opening.
  if (trading) return on(outsideMerchant(w, r.goal, radii[at]));
  return on({ x: charge.x + (r.goal.x - charge.x) * gap / away, z: charge.z + (r.goal.z - charge.z) * gap / away });
}
