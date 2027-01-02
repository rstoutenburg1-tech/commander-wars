import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, spawn, commandRegiment, distance } from '../src/game/core';
import { cloneMap } from '../src/game/maps';
import { statsFor } from '../src/game/units';
import { stepRegiments, stepCombat } from '../src/game/combat';

// #174 (cut from #172: wire facing was the Regiment's goal bearing, the walk went toward the troop's own place, up to 70 degrees off).
const dt = 0.05, SMALL = 20 * Math.PI / 180;
const angleBetween = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

function field() {
  const w = createWorld();
  w.aiEnabled = false;
  for (const p of w.players) { p.production.interval = 0; p.autoTracking = false; }
  w.units = w.units.filter(u => u.team === 0 && u.kind === 'footman');
  const troops = [...w.units], r = w.regiments[0];
  troops.forEach((u, i) => Object.assign(u, { x: -30 + i * 8, z: -20 + (i % 3) * 6, goal: { x: -30 + i * 8, z: -20 + (i % 3) * 6 }, order: 'hold' }));
  r.movement = 'hold'; r.goal = { x: 0, z: 0 };
  return { w, troops, r };
}

test('a Regiment ordered across the field: every troop away from its place faces the way it walks (#174)', () => {
  const { w, troops, r } = field(), destination = { x: 40, z: 45 };
  commandRegiment(w, 0, 0, 'move', destination);
  const arrival = w.balance.tuning.regiments.movingDestinationThreshold;
  let checked = 0, worst = 0;
  for (let tick = 0; tick < 1200; tick++) {
    const before = troops.map(u => ({ x: u.x, z: u.z }));
    stepRegiments(w, dt); stepCombat(w, dt);
    if (tick < 60) continue; // a second of turning to the order
    troops.forEach((u, i) => {
      const moved = distance(u, before[i]);
      if (distance(u, u.goal) <= arrival + 0.5 || moved < 0.4 * u.speed * dt) return;
      const off = angleBetween(u.facing, Math.atan2(u.x - before[i].x, u.z - before[i].z));
      checked++; worst = Math.max(worst, off);
      assert.ok(off <= SMALL, `tick ${tick} troop ${u.id} faces ${(off * 180 / Math.PI).toFixed(0)} degrees off its travel`);
    });
  }
  assert.ok(checked > 500, `only ${checked} samples of troops marching`);
  void worst; void r;
});

test('on arrival every troop faces the Regiment facing (#174)', () => {
  const { w, troops, r } = field();
  commandRegiment(w, 0, 0, 'move', { x: 20, z: 30 });
  for (let tick = 0; tick < 1600; tick++) { stepRegiments(w, dt); stepCombat(w, dt); }
  for (const u of troops) {
    assert.ok(distance(u, u.goal) <= w.balance.tuning.regiments.movingDestinationThreshold, `troop ${u.id} did not arrive`);
    assert.ok(angleBetween(u.facing, r.facing) < 0.05, `troop ${u.id} faces ${u.facing} not ${r.facing}`);
  }
});

test('a troop in a fight still faces its enemy, whatever the way its Regiment was ordered (#174)', () => {
  const { w, troops } = field(), me = troops[0], foe = spawn(w, 1, 'footman', { x: me.x + 1.2, z: me.z });
  foe.hp = foe.maxHp = 1e9; foe.attackTimer = 1e9; foe.order = 'hold'; foe.speed = 0;
  w.units.push(foe);
  commandRegiment(w, 0, 0, 'attack', foe, foe.id);
  for (let tick = 0; tick < 60; tick++) { stepRegiments(w, dt); stepCombat(w, dt); }
  assert.ok(angleBetween(me.facing, Math.atan2(foe.x - me.x, foe.z - me.z)) < 0.05, `faces the enemy it strikes: ${me.facing} order ${me.order} target ${me.target} autoTarget ${me.autoTarget} at ${me.x},${me.z} foe ${foe.x},${foe.z}`);
});

// The soak's "troops move sideways": with an enemy a walking soldier turned to the enemy's bearing while his way led round something.
test('a soldier sent round a wall at a distant enemy faces the way he walks, and faces the enemy when he arrives', () => {
  const { w, troops } = field(), me = troops[0];
  w.units = [me];
  w.map = cloneMap(w.map);
  // A wall across the straight line, long enough that the way round it runs nearly at right angles to the enemy's bearing.
  w.map.obstacles = [[{ x: -12, z: -1 }, { x: 12, z: -1 }, { x: 12, z: 1 }, { x: -12, z: 1 }]];
  Object.assign(me, { x: 0, z: -8, goal: { x: 0, z: -8 } });
  const foe = spawn(w, 1, 'footman', { x: 0, z: 8 });
  foe.hp = foe.maxHp = 1e9; foe.attackTimer = 1e9; foe.order = 'hold'; foe.speed = 0;
  commandRegiment(w, 0, 0, 'attack', foe, foe.id);
  const near = me.range + w.balance.tuning.steering.fightFaceDistance;
  const toFoe = () => Math.atan2(foe.x - me.x, foe.z - me.z);
  let walking = 0, sideways = 0, arrived = false, turns = 0, turn = 0;
  for (let tick = 0; tick < 600 && !arrived; tick++) {
    const before = { x: me.x, z: me.z }, faced = me.facing;
    stepRegiments(w, dt); stepCombat(w, dt);
    const gap = distance(me, foe) - statsFor(w, foe.kind).radius, moved = distance(me, before), travel = Math.atan2(me.x - before.x, me.z - before.z);
    // The turns he makes one way and then back: none is to be seen at the border, where he stops looking along his way and looks at the enemy.
    const now = Math.atan2(Math.sin(me.facing - faced), Math.cos(me.facing - faced));
    if (tick >= 30 && Math.abs(now) > 0.05) { if (turn && Math.sign(now) !== turn) turns++; turn = Math.sign(now); }
    if (tick >= 30 && gap > near && moved > 0.5 * me.speed * dt) {
      walking++;
      if (angleBetween(travel, toFoe()) > Math.PI / 3) sideways++;
      assert.ok(angleBetween(me.facing, travel) <= Math.PI / 3, `tick ${tick}: ${(angleBetween(me.facing, travel) * 180 / Math.PI).toFixed(0)} degrees off his way, ${gap.toFixed(1)} m from the enemy`);
    }
    arrived = gap <= me.range;
  }
  assert.ok(walking > 40 && sideways > 20, `the way round was walked: ${walking} ticks, ${sideways} of them across the enemy's bearing`);
  assert.ok(arrived, 'he got to the enemy');
  for (let tick = 0; tick < 20; tick++) { stepRegiments(w, dt); stepCombat(w, dt); }
  assert.ok(angleBetween(me.facing, toFoe()) < 0.05, 'and faces him there');
  assert.ok(turns <= 2, `his facing turned back and forth ${turns} times`);
});
