import assert from 'node:assert/strict';
import test from 'node:test';
import { applyAction, createWorld, distance, spawn, step, type Unit, type World } from '../src/game/core';
import { statsFor } from '../src/game/units';
import { freeRingZeroPlace } from './fixtures/ring-zero';

// #212: a soldier sent to strike a locked Gate, or a Keep, never stands stuck behind a striking friend. Found in a seeded AI match (0011 at about
// 480 s): a footman stood 75 s, 2.16 m from a Gate with a reach of 1.8 m, its dealt place beyond a friend that was striking. Fixed by dealing it a way round the striking friend
// (a waypoint), not by counting a siege as engagement (ADR 0007) and not by a sidestep. A soldier waiting behind a full ring 0 is in the queue, not stuck.

/** Three footmen in a row, one behind the other, running out from the target toward the middle of the Map. */
function siege(find: (w: World) => Unit) {
  const w: World = createWorld();
  w.aiEnabled = false;
  for (const p of w.players) p.production.interval = 0;
  w.units = w.units.filter(u => u.kind === 'base' || u.kind === 'gate' || u.kind === 'hero');
  const target = find(w);
  Object.assign(target, { hp: 1e9, maxHp: 1e9 });
  const gate = w.gates.find(g => g.id === target.id);
  if (gate) gate.mode = 'locked';
  const radius = statsFor(w, target.kind).radius, len = Math.hypot(target.x, target.z), dir = { x: -target.x / len, z: -target.z / len };
  const troops = [1, 2.15, 3.4].map((out, i) => Object.assign(spawn(w, 0, 'footman', { x: target.x + dir.x * (radius + out), z: target.z + dir.z * (radius + out) + i * 0.1 }, 0)));
  // After the last spawn: spawning refreshes the Team's stats and would give the hit points back.
  for (const t of troops) Object.assign(t, { hp: 1e9, maxHp: 1e9 });
  assert.equal(applyAction(w, 0, { type: 'order', ids: troops.map(t => t.id), regiments: [0], order: 'advance', point: { x: target.x * 1.5, z: target.z * 1.5 } }), true);
  return { w, target, troops };
}

function run(find: (w: World) => Unit) {
  const { w, target, troops } = siege(find);
  const struck = new Set<number>(), prev = new Map<number, number>(), place = new Map<number, { x: number; z: number }>(), idle = new Map<number, number>();
  let worst = 0, worstUnit: Unit | undefined;
  for (let tick = 0; tick < 20 * 40; tick++) {
    step(w, 0.05);
    for (const u of troops) {
      const hit = u.attackTimer > (prev.get(u.id) ?? 0) + 1e-6; prev.set(u.id, u.attackTimer); if (hit) struck.add(u.id);
      const last = place.get(u.id), moved = !last || Math.hypot(u.x - last.x, u.z - last.z) > 0.02; place.set(u.id, { x: u.x, z: u.z });
      const v = hit || moved || u.autoTarget !== target.id || !freeRingZeroPlace(w, u, target) ? 0 : (idle.get(u.id) ?? 0) + 0.05; idle.set(u.id, v);
      if (v > worst) { worst = v; worstUnit = u; }
    }
  }
  const regiment = w.regiments.find(r => r.team === 0 && r.index === 0)!;
  assert.equal(regiment.engagedUntil, undefined, 'a siege must not engage the Regiment (ADR 0007)');
  assert.ok(target.hp < 1e9, 'nobody struck the target');
  assert.ok(worst <= 20, `a soldier with a free ring 0 place stood neither moving nor striking for ${worst.toFixed(1)} s at ${worstUnit?.x.toFixed(1)}, ${worstUnit?.z.toFixed(1)}, ${worstUnit ? distance(worstUnit, target).toFixed(1) : '-'} m from the target`);
  assert.equal(struck.size, troops.length, `only ${struck.size} of ${troops.length} footmen struck`);
}

test('#212: three footmen before a locked Gate all reach a place and strike', () => run(w => w.units.find(u => u.kind === 'gate' && u.team === 3)!));
test('#212: three footmen before another locked Gate all strike', () => run(w => w.units.find(u => u.kind === 'gate' && u.team === 1)!));
test('#212: three footmen before a Keep all strike', () => run(w => w.units.find(u => u.kind === 'base' && u.team === 3)!));
