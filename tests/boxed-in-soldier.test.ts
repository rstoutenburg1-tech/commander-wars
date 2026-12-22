import assert from 'node:assert/strict';
import test from 'node:test';
import { commandRegiment, createWorld, distance, spawn, step, type Unit, type World } from '../src/game/core';
import { moveWithGates } from '../src/game/structures';

// Soldiers of an engaged Regiment whose way to the enemy is shut by their own men (#192): they neither stand frozen just out of reach nor turn to and fro.

/** Open ground with only what the test puts there. */
function field(): World {
  const w = createWorld(); w.aiEnabled = false;
  for (const p of w.players) p.production.interval = 0;
  w.units = w.units.filter(u => u.kind === 'base' || u.kind === 'gate');
  return w;
}
const at = (x: number, z: number) => ({ x: -40 + x, z });
/** A body that stays where it is, neither dies nor strikes. */
const post = (u: Unit) => { Object.assign(u, { speed: 0, hp: 1e6, maxHp: 1e6, attackTimer: 1e6 }); return u; };
const gap = (w: World, a: Unit, b: Unit) => distance(a, b) - w.balance.stats[b.kind].radius;

test('a soldier a hand out of reach, its step shut by a friend, sidesteps and strikes', () => {
  const w = field(), enemy = post(spawn(w, 1, 'hero', at(0, 0)));
  const soldier = spawn(w, 0, 'footman', at(0, -2.92), 0), friend = post(spawn(w, 0, 'footman', at(.75, -2.05), 0));
  commandRegiment(w, 0, 0, 'advance', at(0, 20));
  const reach = soldier.range, start = gap(w, soldier, enemy);
  assert.ok(start > reach && start < reach + .5, `the soldier starts ${start} m from the enemy, reach ${reach}`);
  let struck = false;
  for (let t = 0; t < 20 * 4 && !struck; t++) { const before = soldier.attackTimer; step(w, .05); struck = soldier.attackTimer > before; }
  assert.ok(struck, `after 4 s it stands ${gap(w, soldier, enemy).toFixed(2)} m from the enemy (reach ${reach}) and has not struck`);
  assert.ok(friend.hp > 0);
});

test('a soldier whose every way is shut by its own men keeps its enemy and gets round them, instead of changing it every tick', () => {
  const w = field();
  const foes = [-5, 5].map(x => post(spawn(w, 1, 'footman', at(x, 0), 0)));
  // Archers of another Regiment stand in the way to both; a friend beside the left enemy keeps the soldier's own Regiment engaged.
  for (let i = -2; i <= 2; i++) post(spawn(w, 0, 'archer', at(i * 1.15, -4), 1));
  const soldier = spawn(w, 0, 'footman', at(.1, -5.4), 0);
  commandRegiment(w, 0, 0, 'advance', at(0, 20)); commandRegiment(w, 0, 1, 'hold');
  post(spawn(w, 0, 'footman', at(-6.5, .5), 0));
  let changes = 0, last: number | undefined, struck = false, farthest = 0;
  for (let t = 0; t < 20 * 8 && !struck; t++) {
    const before = soldier.attackTimer; step(w, .05); struck = soldier.attackTimer > before;
    if (last !== undefined && soldier.autoTarget !== last) changes++;
    last = soldier.autoTarget; farthest = Math.max(farthest, Math.min(...foes.map(f => distance(soldier, f))));
  }
  assert.ok(changes <= 3, `it changed its enemy ${changes} times`);
  assert.ok(struck, `it has not struck in 8 s and was up to ${farthest.toFixed(1)} m from the nearer enemy`);
});

test('a unit at the end of its route follows a destination that has moved a little since', () => {
  const w = field(), soldier = spawn(w, 0, 'footman', at(0, 0), 0);
  const walk = (to: { x: number; z: number }) => { for (let t = 0; t < 60; t++) moveWithGates(w, soldier, to, .1, { x: 0, z: 0 }); return distance(soldier, to); };
  assert.ok(walk(at(0, 4)) < .05);
  const left = walk(at(.2, 4.13));
  assert.ok(left < .05, `it stands ${left.toFixed(2)} m from the place it was sent on to`);
});

test('a soldier going round its own men keeps to the side it chose, and lets go of it when it no longer goes round', () => {
  const w = field(), foe = post(spawn(w, 1, 'footman', at(0, 0), 0));
  // Four archers of another Regiment shut the straight way; both ends of their row are open.
  for (let i = 0; i < 4; i++) post(spawn(w, 0, 'archer', at(-1.5 + (i - 1.5) * 1.15, -2), 1));
  const soldier = spawn(w, 0, 'footman', at(0, -5), 0);
  commandRegiment(w, 0, 0, 'attack', at(0, 0), foe.id); commandRegiment(w, 0, 1, 'hold');
  post(spawn(w, 0, 'footman', at(.2, 1.6), 0)); // keeps the Regiment engaged
  let turns = 0, struck = false, chose = false, way: { x: number; z: number } | undefined;
  for (let t = 0; t < 20 * 12 && !struck; t++) {
    const from = { x: soldier.x, z: soldier.z }, before = soldier.attackTimer; step(w, .05); struck = soldier.attackTimer > before;
    chose ||= soldier.sidestep !== undefined;
    const moved = { x: soldier.x - from.x, z: soldier.z - from.z };
    if (Math.hypot(moved.x, moved.z) < .02) continue;
    if (way && way.x * moved.x + way.z * moved.z < 0) turns++;
    way = moved;
  }
  assert.ok(turns <= 3, `it turned back ${turns} times`);
  assert.ok(struck, `it has not struck in 12 s; it stands ${gap(w, soldier, foe).toFixed(1)} m from its target`);
  assert.ok(chose, 'it chose a side');
  step(w, .05);
  assert.equal(soldier.sidestep, undefined, 'in reach: the side is let go');
});
