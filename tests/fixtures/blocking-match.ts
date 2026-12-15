import { parentPort, workerData } from 'node:worker_threads';
import { createWorld, defaultSettings, step, walkable, type Point, type World } from '../../src/game/core';
import { gateSide } from '../../src/game/structures';
import { gateOpeningHalf, terrainKindAt } from '../../src/game/maps';

// One all-AI match on the default Map that records every place a unit stood or stepped where it must not (#117):
// a cell that is not walkable ground (base-wall-free ground, gate walls, cliffs, deep water outside fords and bridges),
// or a step across the opening of a gate that was closed for the whole tick. Run in a worker (tests/blocking-invariant.test.ts).

export interface BlockingResult { alliance: number[]; difficulty: string; time: number; winner: number | null; samples: number; offGround: string[]; gateCrossings: string[]; maxStep: number; jumps: string[] }

/** The fastest unit (a knight, 6.5 m/s) walks 0.33 m in a 0.05 s tick; with aura and retreat bonuses and the separation allowance a step of a metre is already a jump. */
export const JUMP_LIMIT = 1;

export function runBlockingMatch(alliance: number[], difficulty: string, limitSeconds: number): BlockingResult {
  const settings = defaultSettings();
  settings.slots.forEach((slot, index) => { slot.controller = 'ai'; slot.difficulty = difficulty as typeof slot.difficulty; slot.alliance = alliance[index]; });
  const world: World = createWorld(settings), map = world.map;
  // Ground only: no structures and no units, the same query the export's walkableGround uses (gate walls included).
  const ground = (p: Point) => walkable(p, map, [], []);
  const mobile = (w: World) => w.units.filter(unit => unit.hp > 0 && !['base', 'gate'].includes(unit.kind));
  const inTower = new Set<number>(), last = new Map<number, Point>(), gateWasOpen = new Map<number, boolean>(world.gates.map(g => [g.site, g.open]));
  const offGround: string[] = [], gateCrossings: string[] = [], jumps: string[] = [];
  let maxStep = 0;
  let samples = 0;
  for (let tick = 0; tick < 20 * limitSeconds && world.winner === null; tick++) {
    step(world, 0.05);
    const open = new Map(world.gates.map(g => [g.site, g.open || gateWasOpen.get(g.site)!]));
    const gatesAlive = new Set(world.gates.filter(g => world.units.some(u => u.id === g.id && u.hp > 0)).map(g => g.site));
    for (const unit of mobile(world)) {
      samples++;
      const before = last.get(unit.id), now = { x: unit.x, z: unit.z }, wasGarrisoned = inTower.has(unit.id);
      last.set(unit.id, now);
      if (unit.garrison) inTower.add(unit.id); else inTower.delete(unit.id);
      // A garrisoned unit stands in its Gate tower and has no ground position of its own; it is tracked so that its first step out has a start.
      if (unit.garrison) continue;
      const where = `t=${world.time.toFixed(2)} unit ${unit.id} ${unit.kind} team ${unit.team} at (${now.x.toFixed(2)}, ${now.z.toFixed(2)})`;
      if (!ground(now) && offGround.length < 20) offGround.push(`${where} terrain ${terrainKindAt(map, now.x, now.z)}`);
      if (!before) continue;
      // How far a unit moved in one tick, for the "no teleports" check (#118): stepping out of a tower is placement, not walking.
      const stepLength = Math.hypot(now.x - before.x, now.z - before.z);
      if (!wasGarrisoned) {
        maxStep = Math.max(maxStep, stepLength);
        if (stepLength > JUMP_LIMIT && jumps.length < 20) jumps.push(`${where} moved ${stepLength.toFixed(2)} m in one tick from (${before.x.toFixed(2)}, ${before.z.toFixed(2)})`);
      }
      // Stepping out of a Gate tower is placement, not walking: the tower is on the gate line and its owner's.
      const walked = !wasGarrisoned;
      // Points along the step, not only its end.
      // A step of two cells or less is covered by its end point: the nearest-open-cell snap can hop a unit pinned at a rock corner by up to a cell or two, which is not a crossing.
      for (let k = 1; k < 4 && walked && Math.hypot(now.x - before.x, now.z - before.z) > 2; k++) {
        const p = { x: before.x + (now.x - before.x) * k / 4, z: before.z + (now.z - before.z) * k / 4 };
        // A ford or bridge is walkable by definition; the cell grid can disagree with the exact Terrain query by a few centimetres at its edge.
        const kind = terrainKindAt(map, p.x, p.z);
        if (!ground(p) && kind !== 'ford' && kind !== 'bridge' && offGround.length < 20) { offGround.push(`${where} mid-step from (${before.x.toFixed(2)}, ${before.z.toFixed(2)}) terrain ${terrainKindAt(map, p.x, p.z)}`); break; }
      }
      for (const site of gatesAlive) {
        if (open.get(site) || !walked) continue;
        const from = gateSide(site, before, map), to = gateSide(site, now, map);
        if (from >= 0 === to >= 0) continue;
        const t = from / (from - to), cross = { x: before.x + (now.x - before.x) * t, z: before.z + (now.z - before.z) * t };
        const gate = world.units.find(u => u.id === world.gates.find(g => g.site === site)!.id)!;
        if (Math.hypot(cross.x - gate.x, cross.z - gate.z) <= (gateOpeningHalf(map, site) ?? 0) && gateCrossings.length < 20) gateCrossings.push(`${where} crossed closed gate ${site}`);
      }
    }
    for (const g of world.gates) gateWasOpen.set(g.site, g.open);
  }
  return { alliance, difficulty, time: world.time, winner: world.winner, samples, offGround, gateCrossings, maxStep, jumps };
}

if (parentPort) parentPort.postMessage(runBlockingMatch(workerData.alliance, workerData.difficulty, workerData.limitSeconds));
