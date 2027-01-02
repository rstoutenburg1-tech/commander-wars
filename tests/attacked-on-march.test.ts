import assert from 'node:assert/strict';
import test from 'node:test';
import { decisionHistory, enableDecisionLog } from '../src/game/behaviour';
import { isEngaged, isRouting } from '../src/game/combat';
import { commandRegiment, createWorld, distance, spawn, step, type Point, type Regiment, type World } from '../src/game/core';
import { statsFor } from '../src/game/units';
import { BALANCES, validateUtility } from '../src/game/balance';

// ADR 0014 amendment 4 (which replaces #217, amendment 1): a Regiment under a Move that is attacked (Engaged, ADR 0007) marches on to its goal without
// turning to fight, can still be routed, and stands guard where it arrives.

const DT = 0.05;
const run = (w: World, steps: number) => { for (let i = 0; i < steps; i++) step(w, DT); };
const seconds = (w: World, s: number) => run(w, Math.round(s / DT));
const regiment = (w: World, team: number) => w.regiments.find(r => r.team === team && r.index === 0)!;

interface Options { marchers?: number; attackers?: number; from?: Point; goal?: Point; attackerAt?: Point; hold?: Point[] }
/** Team 0 marches footmen on a Move; team 1's footmen advance on them. No AI player, no hero, no field troops, as tests/march-flank.test.ts. */
function marchWorld(o: Options = {}) {
  const w = createWorld();
  w.aiEnabled = false;
  for (const p of w.players) p.production.interval = 0;
  for (const p of w.players) p.autoTracking = true; // the default: troops attack what is in reach
  w.units = w.units.filter(u => u.kind === 'base' || u.kind === 'gate');
  enableDecisionLog(w);
  const from = o.from ?? { x: -70, z: 0 }, goal = o.goal ?? { x: 70, z: 0 }, at = o.attackerAt ?? { x: 0, z: 14 };
  const marchers = Array.from({ length: o.marchers ?? 8 }, (_, i) => spawn(w, 0, 'footman', { x: from.x + (i % 4) * 2.5, z: from.z - Math.floor(i / 4) * 2.5 }));
  const attackers = Array.from({ length: o.attackers ?? 6 }, (_, i) => spawn(w, 1, 'footman', { x: at.x + (i % 3) * 2.5, z: at.z + Math.floor(i / 3) * 2.5 }));
  commandRegiment(w, 0, 0, 'move', goal);
  commandRegiment(w, 1, 0, 'advance', goal);
  return { w, marchers, attackers, r: regiment(w, 0), goal };
}
/** Runs until the Regiment is Engaged, at most `limit` seconds. */
function untilEngaged(w: World, r: Regiment, limit = 60) { for (let t = 0; t < limit / DT && !isEngaged(r, w.time); t++) step(w, DT); assert.ok(isEngaged(r, w.time), 'it was attacked'); }
/** Runs on until the Regiment's decision loop has seen the fight (a decision every 5 steps). */
const settle = (w: World) => run(w, 12);

test('Balance: the Move row while Engaged is Balance data', () => {
  const u = BALANCES.default.utility;
  assert.deepEqual(u.stance.moveEngaged, { march: 'allowed', rout: 'allowed', rally: 'allowed' });
  assert.equal(u.stance.move.march, 'forced', 'the plain Move row is as before');
  assert.deepEqual(u.stance.stand, { march: 'allowed', rout: 'allowed', rally: 'allowed' });
  for (const row of ['moveEngaged', 'stand']) {
    const missing = structuredClone(u) as any; delete missing.stance[row];
    assert.throws(() => validateUtility(missing), new RegExp(`utility\\.stance\\.${row} must be an object`));
  }
});

test('a Regiment on a Move that is attacked marches on and does not fight back', () => {
  const { w, r, marchers } = marchWorld();
  assert.equal(r.movement, 'move');
  untilEngaged(w, r);
  settle(w);
  assert.equal(r.behaviour, 'march');
  assert.equal(r.movement, 'move');
  assert.ok(marchers.every(u => u.hp <= 0 || u.order === 'move' && u.autoTarget === undefined), 'no soldier turns to fight');
  const entry = decisionHistory(w, r).at(-1)!;
  assert.equal(entry.order, 'moveEngaged');
  for (const id of ['hold', 'engage', 'shoot']) assert.equal(entry.scores.find(s => s.id === id)!.mark, 'forbidden', id);
  const from = { ...r.anchor };
  seconds(w, 4);
  assert.ok(distance(r.anchor, from) > 4, `it kept going (${distance(r.anchor, from).toFixed(1)} m in 4 s)`);
});

test('it does not seek out an enemy that has not attacked it', () => {
  // Enemy footmen on Hold 35 m off the road (outside the 25 m of Engaged), and nothing else: the Regiment marches on to its goal.
  const { w, r, goal } = marchWorld({ attackers: 4, attackerAt: { x: 0, z: 40 } });
  commandRegiment(w, 1, 0, 'hold');
  seconds(w, 70);
  assert.ok(!decisionHistory(w, r).some(e => e.order === 'moveEngaged'), 'never attacked');
  assert.ok(decisionHistory(w, r).every(e => e.chosen === 'march'));
  assert.ok(distance(r.anchor, goal) < 15, `it reached its goal (${distance(r.anchor, goal).toFixed(1)} m off)`);
});

test('a Regiment that has arrived fights back when attacked, then stays where the fight ended', () => {
  const goal = { x: -50, z: 0 };
  const { w, r, attackers, marchers } = marchWorld({ goal, attackerAt: { x: 30, z: 0 }, attackers: 5 });
  commandRegiment(w, 1, 0, 'hold'); // nobody attacks it while it marches
  seconds(w, 20);
  assert.ok(marchers.every(u => distance(u, u.goal) < w.balance.tuning.regiments.movingDestinationThreshold + 3), 'it has arrived');
  assert.ok(r.order!.stand, 'and stands guard');
  const place = { ...r.anchor };
  commandRegiment(w, 1, 0, 'advance', place);
  untilEngaged(w, r);
  settle(w);
  assert.equal(r.movement, 'advance', 'it fights back');
  seconds(w, 4);
  assert.ok(attackers.some(u => u.hp < statsFor(w, u.kind).hp), 'and hurts them');
  for (const u of attackers) u.hp = 0;
  seconds(w, 0.5);
  const ended = marchers.map(u => ({ x: u.x, z: u.z }));
  seconds(w, 25);
  assert.equal(isEngaged(r, w.time), false);
  assert.equal(r.order!.movement, 'move');
  marchers.forEach((u, i) => assert.ok(u.hp <= 0 || distance(u, ended[i]) < 0.5, `soldier ${u.id} walked ${distance(u, ended[i]).toFixed(1)} m after the fight`));
});
