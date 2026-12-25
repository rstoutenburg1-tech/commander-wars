import { clumpRadius, escortOffset, regimentTroops } from '../combat';
import { allied, commandRegiment, copyPoint, distance, projectWalkable, type ActionRefusal, type Point, type Regiment, type Unit, type World } from '../core';
import { hasUnitFlag, isHeroKind, isTroopDefinition, isWorkerKind } from '../units';
import { inView } from './knowledge';
import { tellSeat } from './notice';

/**
 * Escorts (ADR 0016): a Regiment under a `follow` order with a `target` goes with that worker or hero of its alliance. It walks
 * round a hero as it does round its own, and behind a worker, so that it is never in the worker's way; it goes at an enemy who
 * attacks or comes near what it guards, and then back. Numbers in Balance `kingdom.escort`.
 */

export const escortable = (kind: string) => isWorkerKind(kind) || isHeroKind(kind);
export const isEscorting = (w: World, r: Regiment) => !!w.kingdom && r.movement === 'follow' && r.target !== undefined;
const chargeOf = (w: World, team: number, id: unknown) => w.units.find(u => u.id === id && u.hp > 0 && escortable(u.kind) && allied(w, team, u.team));

/** Why a `follow` order with a target is refused; null when it is accepted, or is no such order. An enemy, or no Unit at all, answer alike. */
export function escortRefusal(w: World, seat: number, a: { order?: unknown; target?: unknown }): ActionRefusal | null {
  if (!w.kingdom || a.order !== 'follow' || a.target === undefined || chargeOf(w, seat, a.target)) return null;
  return { reason: 'cannot-escort', message: 'Troops can escort your own or an ally\'s Carts, builders and hero' };
}

/** The Regiments listed, and those of the listed troops, escort the target. False when refused or there is no Regiment among them. */
export function orderEscort(w: World, seat: number, ids: readonly number[], regiments: readonly number[], target: number): boolean {
  if (escortRefusal(w, seat, { order: 'follow', target })) return false;
  const indices = new Set([...regiments, ...w.units.filter(u => ids.includes(u.id) && u.team === seat && u.hp > 0 && isTroopDefinition(u.kind)).map(u => u.regiment)]);
  for (const index of indices) commandRegiment(w, seat, index, 'follow', undefined, target);
  return indices.size > 0;
}

/** What a Regiment has been told to escort: by its standing order, or by what it is doing. */
const guarded = (r: Regiment) => r.order?.movement === 'follow' && r.order.target !== undefined ? r.order.target : r.movement === 'follow' ? r.target : undefined;

/** Those whose escorted Unit is no more hold where they are, and their owner is told once. Run before the Regiments' step. */
export function stepEscorts(w: World) {
  const told = new Set<number>();
  for (const r of w.regiments) {
    const id = guarded(r);
    if (id === undefined || chargeOf(w, r.team, id)) continue;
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
  const on = (p: Point) => projectWalkable(p, w.map, w.structures, w.units, charge);
  const enemy = threat(w, r.team, charge);
  if (enemy) return on(enemy);
  const together = w.regiments.filter(group => group.team === r.team && group.movement === 'follow' && group.target === r.target).map(group => ({ group, men: regimentTroops(w, group) })).filter(({ men }) => men.length);
  const at = Math.max(0, together.findIndex(({ group }) => group === r)), radii = together.map(({ men }) => clumpRadius(w, men));
  if (hasUnitFlag(charge.kind, 'hero')) {
    const offset = escortOffset(w.players[charge.team].escortLayout, at, together.length, charge.facing, radii);
    return on({ x: charge.x + offset.x, z: charge.z + offset.z });
  }
  // Behind a worker: the place is drawn after it and never pushed, so a Cart that waits, or turns round in a yard or a Gate, is left be.
  const rules = w.balance.kingdom.escort, gap = Math.max(rules.gap, radii[at] + rules.room) + radii.slice(0, at).reduce((sum, reach) => sum + 2 * reach, 0);
  const away = distance(r.goal, charge);
  if (away <= gap + 1) return copyPoint(r.goal);
  return on({ x: charge.x + (r.goal.x - charge.x) * gap / away, z: charge.z + (r.goal.z - charge.z) * gap / away });
}
