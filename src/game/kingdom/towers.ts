import { clearRoute, distance, freeGroundNear, home, placeBeside, stationUnit, type Unit, type World } from '../core';
import { statsFor } from '../units';
import { canGarrison } from '../structures';
import { isTower } from './defences';

/** Troops in a Tower (ADR 0016): the rules of a classic Gate tower, with no record of its own: a man is in the Tower his `garrison` names. */

/** Where the men stand in a Tower, in metres from its middle. */
const PLACES = [[-1.1, -1.1], [1.1, -1.1], [-1.1, 1.1], [1.1, 1.1]] as const;

const inTower = (w: World, tower: Unit) => w.units.filter(u => u.hp > 0 && u.garrison === tower.id);

export function garrisonTower(w: World, seat: number, towerId: number, unitId: number): boolean {
  if (!w.kingdom) return false;
  const tower = w.units.find(u => u.id === towerId && u.team === seat && u.hp > 0 && !u.build && isTower(u)), u = w.units.find(u => u.id === unitId && u.team === seat && u.hp > 0);
  if (!tower || !u || w.players[seat].eliminated || !canGarrison(u) || u.garrison !== undefined) return false;
  const men = inTower(w, tower);
  if (men.length >= w.balance.kingdom.towers.capacity || distance(u, tower) > w.balance.tuning.gates.garrisonDistance) return false;
  const taken = new Set(men.map(man => PLACES.findIndex(([x, z]) => man.x === tower.x + x && man.z === tower.z + z)));
  const [x, z] = PLACES.find((_, i) => !taken.has(i)) ?? PLACES[0];
  u.garrison = tower.id; u.order = 'hold'; u.target = undefined; u.autoTarget = undefined; u.autoTargetAnchor = undefined; u.reacquireAfter = undefined; u.commitment = undefined; u.tactical = true;
  clearRoute(u);
  stationUnit(u, { x: tower.x + x, z: tower.z + z }); u.goal = { x: u.x, z: u.z };
  return true;
}

/** Puts a man of a Tower on free ground on its inner side, toward home. The caller clears his `garrison`. */
export function stepOutOfTower(w: World, u: Unit) {
  const tower = w.units.find(entry => entry.id === u.garrison);
  if (!tower) return;
  const base = home(w, u.team).base, gap = distance(tower, base) || 1, inward = { x: (base.x - tower.x) / gap, z: (base.z - tower.z) / gap };
  const radius = statsFor(w, u.kind).radius, out = w.balance.kingdom.towers.size / 2 + radius + 0.5, side = (u.id % 4 - 1.5) * radius * 2.2;
  const at = { x: tower.x + inward.x * out - inward.z * side, z: tower.z + inward.z * out + inward.x * side };
  const from = { x: tower.x + inward.x * (out + 3), z: tower.z + inward.z * (out + 3) };
  placeBeside(w, u, at, freeGroundNear(w, from, radius, from) ?? from);
}
