import { clumpRadius, regimentArrived } from '../combat';
import { copyPoint, distance, projectWalkable, slotGround, type Regiment, type Unit, type World } from '../core';
import { isHeroKind } from '../units';
import { dropForcedTargets } from './gate-tower';
import { quarryOf } from './knowledge';

/**
 * Chasing an enemy who has gone out of sight (ADR 0016, fog of war): those ordered to attack him go to where he was last seen,
 * and the chase goes on if he is seen again. If he is not, they stand there as after an advance. Nobody's way follows him.
 */

/** Metres beyond its clump's radius a Regiment's middle may be from the place and count as there. */
const THERE = 3;
/** Metres from his own goal at which a lone man is there. */
const ARRIVED = 2;

/** A Regiment whose named target is out of sight. Called by `updateRegimentGoals` in place of following him. */
export function chaseLost(w: World, r: Regiment, troops: readonly Unit[]) {
  if (r.movement !== 'attack') return;
  const order = r.order?.movement === 'attack' && r.order.target === r.target ? r.order : undefined, last = order?.lastSeen;
  if (last) {
    // #227: a computer player's Regiment, having seen him further than the chase may go from the place of the order, goes to that place.
    if (w.players[r.team]?.controller !== 'human' && distance(last, order.goal) > w.balance.utility.attackChaseLimit) { r.goal = copyPoint(order.goal); r.target = undefined; return; }
    r.goal = projectWalkable(last, w.map, w.structures, w.units, last);
  }
  if (!regimentArrived(troops) || distance(r.anchor, r.goal) > clumpRadius(w, troops) + THERE) return;
  r.target = undefined; r.movement = 'advance';
  if (order) r.order = { movement: 'advance', goal: copyPoint(r.goal), facing: order.facing };
}

/** The same for the hero and for soldiers ordered on their own; run before the breaches and the fighting. */
export function stepQuarry(w: World) {
  if (w.fogged) return;
  dropForcedTargets(w);
  for (const u of w.units) {
    if (u.target === undefined || u.hp <= 0 || !(u.tactical || isHeroKind(u.kind))) continue;
    const state = quarryOf(w, u.team, u.target);
    if (state === 'seen') { const named = w.units.find(other => other.id === u.target)!; u.lastSeen = { x: named.x, z: named.z }; continue; }
    if (state === 'gone') { delete u.lastSeen; continue; }
    if (u.order !== 'attack' && u.order !== 'advance') continue;
    const last = u.lastSeen, spot = { dx: u.aim?.dx ?? 0, dz: u.aim?.dz ?? 0 };
    if (last && (u.aim?.x !== last.x || u.aim.z !== last.z)) {
      u.aim = { x: last.x, z: last.z, ...spot, fight: true };
      u.goal = slotGround(w, { x: last.x + spot.dx, z: last.z + spot.dz }, u);
    } else if (!u.breach && distance(u, u.goal) <= ARRIVED) {
      u.target = undefined; u.order = 'advance';
      delete u.lastSeen;
    }
  }
}
