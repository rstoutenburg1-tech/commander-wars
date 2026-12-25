import { bodyFits, clearRoute, connectedOnGround, distance, home, roundBox, spawn, type Unit, type World } from '../../src/game/core';
import { buildingBox, maxWorkers } from '../../src/game/kingdom';
import { statsFor } from '../../src/game/units';

/**
 * Puts `count` new builders to work at a finished place of work of the tests' own making (ADR 0016: with none it makes nothing). They stand
 * at their places at once, on the side away from the Keep, where no Cart loads. For set-up only.
 */
export function staff(w: World, producer: Unit, count = maxWorkers(w)): Unit[] {
  const radius = statsFor(w, 'builder').radius, round = roundBox(buildingBox(w, producer)!, radius + w.balance.kingdom.work.standOff), spots = [];
  const from = home(w, producer.team).heroSpawn;
  for (let s = 0; s < round.length; s += 0.5) {
    const at = round.at(s);
    if (bodyFits(at, radius, w.map, w.structures, w.units) && connectedOnGround(from, at, w.map, w.structures, w.units)) spots.push(at);
  }
  spots.sort((a, b) => distance(b, from) - distance(a, from));
  return Array.from({ length: count }, () => {
    const at = spots.find(p => w.units.every(u => u.hp <= 0 || u === producer || distance(u, p) > 1.3));
    if (!at) throw new Error(`no place for a worker beside ${producer.kind} ${producer.id}`);
    const worker = spawn(w, producer.team, 'builder', at, -1);
    worker.post = producer.id; worker.order = 'hold'; worker.tactical = true; worker.goal = { x: worker.x, z: worker.z }; clearRoute(worker);
    return worker;
  });
}
