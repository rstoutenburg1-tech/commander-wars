import assert from 'node:assert/strict';
import test from 'node:test';
import { decisionHistory, enableDecisionLog, lastDecision } from '../src/game/behaviour';
import { formationBlow, isRouting, kill } from '../src/game/combat';
import { commandRegiment, distance, spawn, step, type Regiment, type World } from '../src/game/core';
import { BALANCES } from '../src/game/balance';
import { engagementWorld } from './fixtures/engagement-scenario';

// #186 (ADR 0014): the decision loop with the `engageHold` switch on. Tests state a situation and check the Behaviour a player would see.

const on = (w: World) => { w.balance.utility.switches.engageHold = true; return w; };
const regiment = (w: World, team: number, index = 0) => w.regiments.find(r => r.team === team && r.index === index)!;
const run = (w: World, steps: number) => { for (let i = 0; i < steps; i++) step(w, 0.05); };
/** Two Regiments `gap` metres apart on open ground; the switch is on and both are ordered again so their standing orders are recorded. */
function duel(gap: number, order: 'advance' | 'hold' = 'advance') {
  const { world, sides } = engagementWorld('line', 'footman', 10, gap);
  on(world);
  enableDecisionLog(world);
  commandRegiment(world, 0, 0, order, order === 'advance' ? { x: -40, z: gap * 2 } : undefined);
  commandRegiment(world, 1, 0, 'hold');
  return { world, sides, r0: regiment(world, 0), r1: regiment(world, 1) };
}

test('with every switch off nothing is scored and no decision state is written', { skip: BALANCES.default.utility.switches.engageHold && 'run with the switch on (pnpm test:utility)' }, () => {
  const { world } = engagementWorld('line', 'footman', 10, 40);
  world.balance.utility.switches.engageHold = false;
  const log = enableDecisionLog(world);
  run(world, 60);
  assert.equal(world.step, undefined);
  assert.equal(log.size, 0);
  for (const r of world.regiments) for (const key of ['order', 'behaviour', 'behaviourSince', 'peak', 'redecide'] as const) assert.equal(key in r, false, `${key} on Regiment ${r.team}:${r.index}`);
});

test('Regiments decide every decisionTicks steps, staggered by their place in w.regiments, and on their first turn', () => {
  const { world, r0 } = duel(60);
  const ticks = world.balance.utility.decisionTicks;
  run(world, 60);
  const history = decisionHistory(world, r0);
  assert.ok(history.length >= 10, `only ${history.length} decisions in 60 steps`);
  const slot = world.regiments.indexOf(r0);
  for (const entry of history.slice(1)) assert.equal((entry.step + slot) % ticks, 0, `step ${entry.step} is not on slot ${slot}'s beat`);
  const second = decisionHistory(world, regiment(world, 1));
  const other = world.regiments.indexOf(regiment(world, 1));
  assert.notEqual(slot % ticks, other % ticks, 'the two Regiments are staggered');
  for (const entry of second.slice(1)) assert.equal((entry.step + other) % ticks, 0);
  // Between two decisions a Regiment carries on: no decision on the off beats.
  const steps = history.map(e => e.step);
  assert.equal(new Set(steps).size, steps.length);
});

/** Runs on until the next step is not on the Regiment's own beat, so only a trigger can make it decide. */
const offBeat = (w: World, r: Regiment) => { while (((w.step ?? 0) + 1 + w.regiments.indexOf(r)) % w.balance.utility.decisionTicks === 0) run(w, 1); };

test('a new order makes a Regiment decide on the next step, off its beat, with no commit time', () => {
  const { world, r0 } = duel(80);
  run(world, 12);
  offBeat(world, r0);
  const before = decisionHistory(world, r0).length;
  commandRegiment(world, 0, 0, 'advance', { x: -40, z: 100 });
  assert.equal(r0.redecide, true);
  run(world, 1);
  assert.equal(decisionHistory(world, r0).length, before + 1);
  assert.equal(r0.redecide, undefined);
});

test('the hero\'s death makes the Team\'s Regiments decide on the next step', () => {
  const { world, r0, r1 } = duel(80);
  const hero = spawn(world, 0, 'hero', { x: -40, z: 0 }, 5), killer = spawn(world, 1, 'footman', { x: -40, z: 1 }, 1);
  run(world, 12);
  offBeat(world, r0); offBeat(world, r1);
  const before = [decisionHistory(world, r0).length, decisionHistory(world, r1).length];
  kill(world, hero, killer);
  assert.equal(r0.redecide, true);
  assert.equal(r1.redecide, undefined, 'the other Team\'s Regiment is not asked');
  run(world, 1);
  assert.equal(decisionHistory(world, r0).length, before[0] + 1);
});

test('the first blow to the rear makes a Regiment decide on the next step; a blow to the front does not', () => {
  const { world, r0 } = duel(80);
  run(world, 12);
  offBeat(world, r0);
  const victim = world.units.find(u => u.team === 0 && u.regiment === 0 && u.kind === 'footman')!;
  r0.facing = 0;
  formationBlow(world, r0, victim, { x: victim.x, z: victim.z + 2 });
  assert.equal(r0.redecide, undefined, 'a blow from the front');
  formationBlow(world, r0, victim, { x: victim.x, z: victim.z - 2 });
  assert.equal(r0.redecide, true);
  const before = decisionHistory(world, r0).length;
  run(world, 1);
  assert.equal(decisionHistory(world, r0).length, before + 1);
});

test('a Hold order never advances, whatever comes near', () => {
  const { world, r0, sides } = duel(30, 'hold');
  run(world, 20 * 6);
  for (const entry of decisionHistory(world, r0)) {
    assert.equal(entry.chosen, 'hold', `step ${entry.step} chose ${entry.chosen}`);
    assert.equal(entry.scores.find(s => s.id === 'engage')!.mark, 'forbidden');
  }
  assert.equal(r0.movement, 'hold');
  assert.equal(r0.behaviour, 'hold');
  assert.ok(sides[0].every(u => u.order === 'hold'));
});

test('an Advance order engages an enemy that comes near and returns to the order when it is gone', () => {
  const { world, r0, sides } = duel(30);
  const goal = { ...r0.order!.goal };
  assert.equal(r0.order!.movement, 'advance');
  run(world, 8);
  assert.equal(r0.behaviour, 'engage', 'an enemy 30 m off: it engages');
  assert.equal(r0.movement, 'advance');
  assert.ok(distance(r0.goal, { x: sides[1][0].x, z: sides[1][0].z }) < 15, 'its goal went to the enemy');
  assert.deepEqual(r0.order!.goal, goal, 'the standing order is kept');
  assert.equal(r0.order!.movement, 'advance');
  for (const unit of sides[1]) unit.hp = 0;
  run(world, 20 * 3);
  assert.equal(r0.behaviour, 'march', 'with no enemy it carries out its order again');
  assert.ok(distance(r0.goal, goal) < 1, 'back on the order\'s goal');
});

test('a Move order marches and fights nothing on the way; an Attack stays on its target', () => {
  const { world, r0, sides } = duel(30);
  commandRegiment(world, 0, 0, 'move', { x: -40, z: 100 });
  run(world, 20 * 3);
  const history = decisionHistory(world, r0);
  const since = history.filter(e => e.order === 'move');
  assert.ok(since.length >= 5);
  assert.ok(since.every(e => e.chosen === 'march' && e.reason === 'forced'));
  assert.equal(r0.movement, 'move');
  commandRegiment(world, 0, 0, 'attack', undefined, sides[1][0].id);
  run(world, 20);
  assert.equal(r0.movement, 'attack');
  assert.equal(r0.target, sides[1][0].id);
  assert.ok(decisionHistory(world, r0).filter(e => e.order === 'attack').every(e => e.chosen === 'march'));
});

test('the debug read-out gives every scored Behaviour its last score and its Consideration values', { skip: (BALANCES.default.utility.switches.shoot || BALANCES.default.utility.switches.routing || BALANCES.default.utility.switches.defendBase || BALANCES.default.utility.switches.pursue || BALANCES.default.utility.switches.regroupGarrison) && 'it lists the Behaviours of engageHold only; with shoot, routing, defendBase, pursue or regroupGarrison on, their Behaviours are scored too (#187, #188, #189, #190)' }, () => {
  const { world, r0 } = duel(30);
  assert.equal(lastDecision(world, r0), undefined, 'nothing before the first decision');
  run(world, 4);
  const d = lastDecision(world, r0)!;
  assert.deepEqual(d.scores.map(s => s.id), ['hold', 'march', 'engage'], 'the Behaviours of the group, in table order');
  const engage = d.scores.find(s => s.id === 'engage')!;
  assert.deepEqual(engage.values.map(v => v.consideration), ['enemyProximity', 'forceRatio', 'cohesion']);
  for (const v of engage.values) assert.ok(v.raw >= 0 && v.raw <= 1 && v.curved >= 0 && v.curved <= 1);
  assert.ok(Object.keys(d.considerations).sort().join() === 'cohesion,enemyProximity,forceRatio');
  assert.equal(d.scores.find(s => s.id === 'hold')!.score, world.balance.utility.behaviours[0].weight * (world.balance.utility.doctrineFit.aggressive.hold ?? 1));
  assert.ok(typeof d.time === 'number' && d.step > 0);
});

test('the peak strength is kept in the Regiment and strength left reads it', () => {
  const { world, r0 } = duel(60);
  run(world, 6);
  assert.equal(r0.peak, 10 + (world.units.some(u => u.team === 0 && u.kind === 'hero' && u.regiment === 0 && !u.tactical) ? 0 : 0));
});

test('a Routing Regiment is left to the old Routing code: the loop never overrides its Retreat', { skip: BALANCES.default.utility.switches.routing && 'with routing on the loop decides a Routing Regiment every step (#188); tests/behaviour-routing.test.ts' }, () => {
  const { world, r0 } = duel(60);
  run(world, 6);
  r0.cohesion = 0;
  run(world, 2);
  assert.ok(isRouting(r0), 'it broke');
  const history = decisionHistory(world, r0).length;
  run(world, 20 * 2);
  assert.equal(decisionHistory(world, r0).length, history, 'no decision while Routing');
  assert.equal(r0.movement, 'retreat');
});

test('a scripted fight run twice gives the same decisions, tick for tick', () => {
  const play = () => {
    const { world } = duel(40);
    for (let i = 0; i < 20 * 25; i++) {
      step(world, 0.05);
      if (i === 100) commandRegiment(world, 0, 0, 'advance', { x: -40, z: 90 });
      if (i === 200) commandRegiment(world, 1, 0, 'advance', { x: -40, z: -30 });
    }
    return [...world.decisionLog!.entries()].map(([key, list]) => [key, JSON.stringify(list)] as const);
  };
  const a = play(), b = play();
  assert.ok(a.some(([, text]) => text.length > 1000), 'there were decisions');
  assert.deepEqual(a, b);
});
