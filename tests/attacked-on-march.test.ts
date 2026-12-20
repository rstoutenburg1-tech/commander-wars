import assert from 'node:assert/strict';
import test from 'node:test';
import { decisionHistory, enableDecisionLog } from '../src/game/behaviour';
import { isEngaged, isRouting } from '../src/game/combat';
import { commandRegiment, createWorld, distance, spawn, step, type Point, type Regiment, type World } from '../src/game/core';
import { statsFor } from '../src/game/units';
import { BALANCES, validateUtility } from '../src/game/balance';

const routingOn = BALANCES.default.utility.switches.routing;

// #217 (ADR 0014, amendment 1): behind `utility.switches.attackedOnMarch` a Regiment under a Move that is attacked (Engaged, ADR 0007) stops and fights back,
// can be routed while it fights, and takes up its Move again when the fight is over. These tests turn the switches on themselves; with them off a Move fights nothing.

const DT = 0.05;
const run = (w: World, steps: number) => { for (let i = 0; i < steps; i++) step(w, DT); };
const seconds = (w: World, s: number) => run(w, Math.round(s / DT));
const regiment = (w: World, team: number) => w.regiments.find(r => r.team === team && r.index === 0)!;

interface Options { marchers?: number; attackers?: number; from?: Point; goal?: Point; attackerAt?: Point; engageHold?: boolean; attackedOnMarch?: boolean; hold?: Point[] }
/** Team 0 marches footmen on a Move; team 1's footmen advance on them. No AI player, no hero, no field troops, as tests/march-flank.test.ts. */
function marchWorld(o: Options = {}) {
  const w = createWorld();
  w.aiEnabled = false;
  for (const p of w.players) p.production.interval = 0;
  for (const p of w.players) p.autoTracking = true; // the default: troops attack what is in reach
  w.units = w.units.filter(u => u.kind === 'base' || u.kind === 'gate');
  w.balance.utility.switches.engageHold = o.engageHold ?? true;
  w.balance.utility.switches.attackedOnMarch = o.attackedOnMarch ?? true;
  enableDecisionLog(w);
  const from = o.from ?? { x: -70, z: 0 }, goal = o.goal ?? { x: 70, z: 0 }, at = o.attackerAt ?? { x: 0, z: 14 };
  const marchers = Array.from({ length: o.marchers ?? 8 }, (_, i) => spawn(w, 0, 'footman', { x: from.x + (i % 4) * 2.5, z: from.z - Math.floor(i / 4) * 2.5 }));
  const attackers = Array.from({ length: o.attackers ?? 6 }, (_, i) => spawn(w, 1, 'footman', { x: at.x + (i % 3) * 2.5, z: at.z + Math.floor(i / 3) * 2.5 }));
  commandRegiment(w, 0, 0, 'move', goal);
  commandRegiment(w, 1, 0, 'advance', goal);
  return { w, marchers, attackers, r: regiment(w, 0), goal };
}
const living = (units: { hp: number }[]) => units.filter(u => u.hp > 0).length;
/** Runs until the Regiment is Engaged, at most `limit` seconds. */
function untilEngaged(w: World, r: Regiment, limit = 60) { for (let t = 0; t < limit / DT && !isEngaged(r, w.time); t++) step(w, DT); assert.ok(isEngaged(r, w.time), 'it was attacked'); }
/** Runs on until the Regiment's decision loop has seen the fight (a decision every 5 steps). */
const settle = (w: World) => run(w, 12);

test('Balance: attackedOnMarch is off by default, needs engageHold, and the Move row while Engaged is Balance data', { skip: BALANCES.default.utility.switches.attackedOnMarch && 'run with the switch on (CW_ATTACKED_ON_MARCH=1 pnpm test:utility)' }, () => {
  const u = BALANCES.default.utility;
  assert.equal(u.switches.attackedOnMarch, false);
  assert.deepEqual(u.stance.moveEngaged, { hold: 'allowed', engage: 'allowed', shoot: 'allowed', rout: 'allowed', rally: 'allowed' });
  assert.equal(u.stance.moveEngaged.march, undefined, 'march is not forced while attacked');
  assert.equal(u.stance.move.march, 'forced', 'the plain Move row is as before');
  const bad = structuredClone(u); bad.switches.attackedOnMarch = true;
  assert.throws(() => validateUtility(bad), /utility\.switches\.attackedOnMarch needs utility\.switches\.engageHold to be on/);
  bad.switches.engageHold = true;
  assert.doesNotThrow(() => validateUtility(bad));
  const noRow = structuredClone(u) as any; delete noRow.stance.moveEngaged;
  assert.throws(() => validateUtility(noRow), /utility\.stance\.moveEngaged must be an object/);
});

test('switch off, or with only engageHold on: a marching Regiment that is attacked goes on marching and fights nothing', () => {
  for (const [engageHold, attackedOnMarch] of [[false, false], [true, false]] as const) {
    const { w, r, attackers } = marchWorld({ engageHold, attackedOnMarch });
    untilEngaged(w, r);
    seconds(w, 3);
    assert.equal(r.movement, 'move', `engageHold ${engageHold}: still under its Move`);
    assert.ok(r.cohesion < 100 || living(attackers) === 6, 'it is being hit');
    assert.equal(living(attackers), 6, 'and strikes nobody back');
    if (engageHold) assert.ok(decisionHistory(w, r).every(e => e.order === 'move' && e.chosen === 'march'));
  }
});

test('a Regiment on a Move that is attacked stops marching and fights its attackers', () => {
  const { w, r, attackers, marchers } = marchWorld();
  assert.equal(r.movement, 'move');
  untilEngaged(w, r);
  settle(w);
  assert.ok(['engage', 'hold'].includes(r.behaviour!), `it chose ${r.behaviour}`);
  assert.equal(r.movement, 'advance', 'the effective order is no longer a Move');
  assert.equal(r.order!.movement, 'move', 'the standing order is kept');
  assert.ok(distance(r.goal, r.anchor) < 3, 'it stands about where it is');
  assert.ok(marchers.every(u => u.hp <= 0 || u.order === 'advance'), 'its troops fight on their own');
  const entry = decisionHistory(w, r).at(-1)!;
  assert.equal(entry.order, 'moveEngaged');
  const march = entry.scores.find(s => s.id === 'march')!;
  assert.equal(march.mark, 'forbidden');
  const before = attackers.reduce((sum, u) => sum + u.hp, 0);
  seconds(w, 4);
  assert.ok(attackers.reduce((sum, u) => sum + u.hp, 0) < before, 'the attackers are hurt: it fights back');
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

test('the Move row while Engaged is data: with no Behaviour allowed in it, the Regiment goes on marching', () => {
  const { w, r } = marchWorld();
  w.balance.utility.stance.moveEngaged = { rout: 'allowed', rally: 'allowed' };
  untilEngaged(w, r);
  settle(w);
  assert.equal(r.movement, 'move');
});

test('while it fights it loses Cohesion and routs as any Regiment does, by the old Routing code', { skip: routingOn && 'with routing on the loop decides a Routing Regiment (#188); tests/behaviour-routing.test.ts has the rout of a Move under the moveEngaged row' }, () => {
  const { w, r, marchers } = marchWorld({ marchers: 8, attackers: 12, attackerAt: { x: -45, z: 6 } });
  let fought = false, lowest = 100, routedAt: number | undefined, movementWhenRouted: string | undefined, decisionsWhenRouted = 0;
  for (let t = 0; t < 60 / DT && routedAt === undefined; t++) {
    step(w, DT);
    if (isEngaged(r, w.time) && r.movement === 'advance' && r.order!.movement === 'move') fought = true;
    lowest = Math.min(lowest, r.cohesion);
    if (isRouting(r)) { routedAt = w.time; movementWhenRouted = r.movement; decisionsWhenRouted = decisionHistory(w, r).length; }
  }
  assert.ok(fought, 'it stopped marching and fought first');
  assert.ok(lowest <= 0, `its Cohesion fell to ${lowest}`);
  assert.ok(routedAt !== undefined, 'it routed');
  assert.equal(movementWhenRouted, 'retreat', 'Routing gave it a Retreat, as ever');
  assert.ok(living(marchers) > 0, 'with troops left to run');
  seconds(w, 2);
  assert.equal(decisionHistory(w, r).length, decisionsWhenRouted, 'the loop leaves a Routing Regiment to the Routing code');
});

test('when the fight is over it takes up its Move again and reaches its goal', () => {
  const { w, r, attackers, goal } = marchWorld();
  untilEngaged(w, r);
  settle(w);
  assert.equal(r.movement, 'advance');
  for (const u of attackers) u.hp = 0;
  seconds(w, 5);
  assert.equal(r.movement, 'move', 'back under its Move');
  assert.equal(r.behaviour, 'march');
  assert.ok(!isEngaged(r, w.time));
  seconds(w, 60);
  assert.ok(distance(r.anchor, goal) < 15, `it reached its goal (${distance(r.anchor, goal).toFixed(1)} m off)`);
  assert.equal(r.movement, 'move');
});

test('a Regiment that had already arrived fights back when attacked, then returns to its place', () => {
  const goal = { x: -50, z: 0 };
  const { w, r, attackers, marchers } = marchWorld({ goal, attackerAt: { x: 30, z: 0 }, attackers: 5 });
  commandRegiment(w, 1, 0, 'hold'); // nobody attacks it while it marches
  seconds(w, 20);
  assert.ok(marchers.every(u => distance(u, u.goal) < w.balance.tuning.formations.movingDestinationThreshold + 3), 'it has arrived');
  assert.equal(decisionHistory(w, r).at(-1)!.chosen, 'march');
  const place = { ...r.anchor };
  commandRegiment(w, 1, 0, 'advance', place);
  untilEngaged(w, r);
  settle(w);
  assert.equal(r.movement, 'advance', 'it fights back');
  seconds(w, 4);
  assert.ok(attackers.some(u => u.hp < statsFor(w, u.kind).hp), 'and hurts them');
  for (const u of attackers) u.hp = 0;
  seconds(w, 20);
  assert.equal(r.movement, 'move');
  assert.ok(distance(r.anchor, goal) < 10, `back at its place (${distance(r.anchor, goal).toFixed(1)} m off)`);
});
