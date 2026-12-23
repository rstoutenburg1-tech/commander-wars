import { bodyFits, distance, walkable, type Unit, type World } from '../../src/game/core';
import { ringCount, ringRadius, slotPoint } from '../../src/game/combat';
import { statsFor } from '../../src/game/units';

/** Places either side of the soldier's own bearing that count as its places: farther round the ring (across a wall, or the far side of a Gate) is not a place it can be sent to. */
const NEAR = 3;

/**
 * #212: is there a free place on ring 0 of `target` for `unit`? A place is free when a body fits on it and no other living unit stands within `clear` metres of it.
 * Only the NEAR places either side of the unit's bearing count. A soldier that waits while this is
 * false is in the queue behind a full ring 0, which is not stuck.
 */
export function freeRingZeroPlace(w: World, unit: Unit, target: Unit, clear = 1.4): boolean {
  const t = w.balance.tuning.combat, tune = { gap: t.slotGap, pitch: t.slotPitch, ringSpacing: t.slotRingSpacing, maxRings: t.slotMaxRings, structureArc: t.slotStructureArc };
  const radius = ringRadius(statsFor(w, target.kind).radius, statsFor(w, unit.kind).radius, 0, tune), count = ringCount(radius, tune);
  const bearing = Math.atan2(unit.x - target.x, unit.z - target.z), here = Math.round(((bearing / (Math.PI * 2)) % 1 + 1) % 1 * count) % count;
  const reach = Math.min(Math.floor(count / 2), Math.ceil(count * tune.structureArc), NEAR);
  for (let offset = -reach; offset <= reach; offset++) {
    const point = slotPoint(target, radius, ((here + offset) % count + count) % count, count);
    if (!walkable(point, w.map, w.structures, w.units) || !bodyFits(point, statsFor(w, unit.kind).radius, w.map, w.structures, w.units)) continue;
    if (!w.units.some(o => o.id !== unit.id && o.hp > 0 && distance(o, point) < clear)) return true;
  }
  return false;
}
