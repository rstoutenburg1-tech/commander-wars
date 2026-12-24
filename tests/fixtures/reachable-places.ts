import { distance, enemies, type Unit, type World } from '../../src/game/core';
import { ringCount, ringRadius, slotPoint } from '../../src/game/combat';
import { statsFor } from '../../src/game/units';

const CELL = 0.25, REACH = 25, BODY = 0.9;

/**
 * Which of `men` could walk to a free place to swing from at an enemy troop within 25 m, going between the bodies as they stand now: a flood over
 * a fine grid from every free ring 0 place. Independent of the rules' own way of choosing a place, so it can judge it.
 */
export function canReachPlace(world: World, men: readonly Unit[]) {
  const t = world.balance.tuning.combat, tune = { gap: t.slotGap, pitch: t.slotPitch, ringSpacing: t.slotRingSpacing, maxRings: t.slotMaxRings, structureArc: t.slotStructureArc };
  const bodies = world.units.filter(u => u.hp > 0 && u.kind !== 'base' && u.kind !== 'gate');
  const answer = new Set<Unit>();
  for (const man of men) {
    const radius = statsFor(world, man.kind).radius, half = REACH + 3, side = Math.ceil(half * 2 / CELL), x0 = man.x - half, z0 = man.z - half;
    const shut = new Uint8Array(side * side), seen = new Uint8Array(side * side);
    const cell = (x: number, z: number) => { const i = Math.floor((x - x0) / CELL), j = Math.floor((z - z0) / CELL); return i < 0 || j < 0 || i >= side || j >= side ? -1 : j * side + i; };
    for (const other of bodies) {
      if (other === man) continue;
      const min = (radius + statsFor(world, other.kind).radius) * BODY;
      for (let x = other.x - min; x <= other.x + min; x += CELL) for (let z = other.z - min; z <= other.z + min; z += CELL) {
        const k = cell(x, z);
        if (k >= 0 && Math.hypot(x - other.x, z - other.z) < min) shut[k] = 1;
      }
    }
    const queue: number[] = [];
    for (const enemy of bodies) {
      if (!enemies(world, man.team, enemy.team) || distance(man, enemy) > REACH) continue;
      const ring = ringRadius(statsFor(world, enemy.kind).radius, radius, 0, tune), count = ringCount(ring, tune);
      for (let index = 0; index < count; index++) {
        const k = cell(slotPoint(enemy, ring, index, count).x, slotPoint(enemy, ring, index, count).z);
        if (k >= 0 && !shut[k] && !seen[k]) { seen[k] = 1; queue.push(k); }
      }
    }
    // The man stands against his neighbours: the walk may start from any open cell within a step of him.
    const start = new Set<number>();
    for (let x = man.x - 0.6; x <= man.x + 0.6; x += CELL) for (let z = man.z - 0.6; z <= man.z + 0.6; z += CELL) if (Math.hypot(x - man.x, z - man.z) <= 0.6) start.add(cell(x, z));
    for (let head = 0; head < queue.length; head++) {
      const k = queue[head];
      if (start.has(k)) { answer.add(man); break; }
      for (const next of [k - 1, k + 1, k - side, k + side]) if (next >= 0 && next < side * side && !seen[next] && !shut[next]) { seen[next] = 1; queue.push(next); }
    }
  }
  return answer;
}
