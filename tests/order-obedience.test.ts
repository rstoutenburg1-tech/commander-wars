import assert from 'node:assert/strict';
import test from 'node:test';
import { decisionHistory, enableDecisionLog } from '../src/game/behaviour';
import { isEngaged, isRouting } from '../src/game/combat';
import { applyAction, commandRegiment, distance, spawn, step, type Point, type Regiment, type Unit, type World } from '../src/game/core';
import { engagementWorld, inReach } from './fixtures/engagement-scenario';
import type { Start } from './fixtures/places';

// ADR 0014 amendment 4 (owner, 2026-12-23): orders work as in The Scouring. A Move is obeyed to the end, a finished Move stands guard, and
// a human player's Regiment does not fall back, pursue or defend on its own.

const DT = 0.05;
const STARTS: Start[] = ['broad', 'loose', 'close'];
const run = (w: World, seconds: number, each?: () => void) => { for (let i = 0; i < Math.round(seconds / DT); i++) { step(w, DT); each?.(); } };
const regiment = (w: World, team: number) => w.regiments.find(r => r.team === team && r.index === 0)!;
const living = (units: Unit[]) => units.filter(u => u.hp > 0);
const centre = (units: Unit[]): Point => ({ x: living(units).reduce((s, u) => s + u.x, 0) / living(units).length, z: living(units).reduce((s, u) => s + u.z, 0) / living(units).length });
const health = (units: Unit[]) => units.reduce((s, u) => s + Math.max(0, u.hp), 0);
function untilContact(w: World, mine: Unit[]) {
  for (let i = 0; i < 40 / DT && !mine.some(u => inReach(w, u)); i++) step(w, DT);
  assert.ok(mine.some(u => inReach(w, u)), 'the sides meet');
}
/** Both sides advance into each other; `after` seconds past contact. */
function fight(start: Start, after = 4, each?: (r: Regiment) => void) {
  const { world: w, sides: [mine, theirs] } = engagementWorld(start, 'footman', 30);
  enableDecisionLog(w);
  const r = regiment(w, 0);
  untilContact(w, mine);
  run(w, after, () => each?.(r));
  return { w, r, mine, theirs };
}
/** 30 footmen Move to a place `gap` metres (front rank to front rank) short of `enemies` held footmen. */
function march(start: Start, gap: number, enemies = 30) {
  const { world: w, sides: [mine, theirs] } = engagementWorld(start, 'footman', 30, 80);
  enableDecisionLog(w);
  const r = regiment(w, 0), foe = regiment(w, 1);
  // The enemy is held where it spawned (40 m up the field), thinned to `enemies`.
  for (const u of theirs.splice(enemies)) u.hp = 0;
  commandRegiment(w, 1, 0, 'hold');
  const front = Math.min(...theirs.map(u => u.z));
  const goal = { x: -40, z: front - gap };
  commandRegiment(w, 0, 0, 'move', goal);
  return { w, r, foe, mine, theirs, goal };
}
/** Steps until the Move is done and the Regiment stands guard; returns the seconds it took. */
function untilStanding(w: World, r: Regiment, limit = 60) {
  const from = w.time;
  for (let i = 0; i < limit / DT && !r.order!.stand; i++) step(w, DT);
  assert.ok(r.order!.stand, 'the Move is done');
  return w.time - from;
}

for (const start of STARTS) {
  test(`${start}: a Move given in the middle of a fight is obeyed at once`, t => {
    const keep = (r: Regiment) => { r.cohesion = 100; };
    const { w, r, mine } = fight(start, 4, keep);
    assert.ok(isEngaged(r, w.time));
    const from = centre(mine), goal = { x: from.x, z: from.z - 40 };
    commandRegiment(w, 0, 0, 'move', goal);
    run(w, 6, () => keep(r));
    const made = from.z - centre(mine).z;
    t.diagnostic(`${made.toFixed(1)} m on its way after 6 s`);
    assert.ok(!isRouting(r));
    assert.ok(made >= 8, `only ${made.toFixed(1)} m`);
    assert.equal(r.movement, 'move');
    assert.equal(r.behaviour, 'march');
  });

  test(`${start}: a Regiment at 0 Cohesion still routs under a Move`, () => {
    const { w, r, mine } = fight(start);
    const from = centre(mine);
    commandRegiment(w, 0, 0, 'move', { x: from.x, z: from.z - 40 });
    r.cohesion = 0;
    run(w, 0.5);
    assert.ok(isRouting(r));
    assert.equal(r.behaviour, 'rout');
  });

  test(`${start}: after a finished Move it fights a held enemy within aggro range`, t => {
    const { w, r, theirs, goal } = march(start, 14);
    const before = health(theirs);
    const took = untilStanding(w, r);
    assert.equal(r.movement, 'advance');
    assert.equal(r.order!.movement, 'move');
    assert.ok(distance(r.goal, goal) < 1, 'it stands at its goal');
    let waited = 0;
    while (health(theirs) === before && waited < 10) { step(w, DT); waited += DT; }
    t.diagnostic(`stood after ${took.toFixed(1)} s, first blow ${waited.toFixed(1)} s later`);
    assert.ok(health(theirs) < before, 'it fights them within 10 s');
    assert.ok(decisionHistory(w, r).every(e => e.chosen !== 'engage'), 'the block is not marched at them');
  });

  for (const gap of [22, 30]) test(`${start}: after a finished Move it stays at its goal with a held enemy ${gap} m off`, t => {
    const { w, r, mine, theirs, goal } = march(start, gap);
    const before = health(theirs);
    untilStanding(w, r);
    run(w, 1);
    const place = centre(mine);
    run(w, 30);
    t.diagnostic(`centre moved ${distance(centre(mine), place).toFixed(2)} m in 30 s`);
    assert.ok(distance(centre(mine), place) < 1);
    assert.ok(distance(r.goal, goal) < 1);
    assert.equal(health(theirs), before);
    assert.equal(r.behaviour, 'march');
  });

  test(`${start}: when the enemies are dead the soldiers return to their places, and a new Move works`, t => {
    const { w, r, mine, theirs, goal } = march(start, 14, 8);
    untilStanding(w, r);
    for (let i = 0; i < 60 / DT && living(theirs).length; i++) step(w, DT);
    assert.equal(living(theirs).length, 0, 'the enemies die');
    run(w, 30);
    const off = Math.max(...living(mine).map(u => distance(u, u.goal)));
    t.diagnostic(`farthest soldier ${off.toFixed(2)} m from its place`);
    assert.ok(off < 2);
    assert.ok(distance(r.goal, goal) < 1);
    const from = centre(mine), back = { x: from.x, z: from.z - 30 };
    commandRegiment(w, 0, 0, 'move', back);
    assert.equal(r.order!.stand, undefined);
    assert.equal(r.movement, 'move');
    // A block at rest ordered back the way it came countermarches (not part of this change), so the new Move is judged by where it ends.
    run(w, 50);
    t.diagnostic(`the new Move took its centre ${(from.z - centre(mine).z).toFixed(1)} m (the goal is 30 m off)`);
    assert.ok(r.order!.stand, 'and it stands again');
    assert.ok(distance(r.goal, back) < 1);
    const places = living(mine).filter(u => distance(u, u.goal) < 2).length;
    assert.ok(places >= 0.9 * living(mine).length, `${places} of ${living(mine).length} in their places`);
  });

  test(`${start}: an Advance in the middle of a Move takes effect within 0.5 s`, () => {
    const { w, r } = march(start, 30);
    run(w, 2);
    assert.equal(r.movement, 'move');
    const goal = { x: -20, z: r.anchor.z };
    commandRegiment(w, 0, 0, 'advance', goal);
    run(w, 0.5);
    assert.equal(r.movement, 'advance');
    assert.equal(r.order!.movement, 'advance');
    assert.ok(distance(r.goal, goal) < 1);
  });

  test(`${start}: a Hold in the middle of a fight takes effect within 0.5 s`, t => {
    const { w, r, mine } = fight(start);
    assert.ok(isEngaged(r, w.time));
    commandRegiment(w, 0, 0, 'hold');
    run(w, 0.5);
    assert.equal(r.movement, 'hold');
    assert.equal(r.behaviour, 'hold');
    assert.ok(living(mine).every(u => u.order === 'hold'));
    const place = centre(mine);
    run(w, 3);
    t.diagnostic(`centre moved ${distance(centre(mine), place).toFixed(2)} m in the next 3 s`);
  });

  test(`${start}: two identical runs agree tick for tick`, () => {
    const make = () => march(start, 14);
    const a = make(), b = make();
    const state = (w: World) => JSON.stringify([w.units.map(u => [u.id, u.x, u.z, u.hp, u.order]), w.regiments.map(r => [r.movement, r.behaviour, r.goal, r.order])]);
    for (let i = 0; i < 60 / DT; i++) {
      step(a.w, DT); step(b.w, DT);
      assert.equal(state(a.w), state(b.w), `tick ${i}`);
    }
    assert.ok(a.r.order!.stand);
  });
}

/** 8 footmen of team 0, shaken, against 30 of team 1, far from home. */
function losing(controller: 'human' | 'ai') {
  const { world: w, sides: [mine, theirs] } = engagementWorld('broad', 'footman', 30, 20);
  w.players[0].controller = controller;
  enableDecisionLog(w);
  const r = regiment(w, 0);
  for (const u of mine.splice(8)) u.hp = 0;
  r.peak = 30;
  run(w, 8, () => { if (!isRouting(r)) r.cohesion = 12; });
  return { w, r, mine, theirs };
}

test('a human Regiment losing under an Advance does not fall back on its own', () => {
  const { w, r } = losing('human');
  const log = decisionHistory(w, r);
  assert.ok(log.length > 0);
  for (const id of ['fallback', 'stepback', 'pursue', 'defend', 'garrison']) assert.ok(log.every(e => e.chosen !== id && !e.scores.some(s => s.id === id)), `no ${id}`);
  assert.equal(r.order!.movement, 'advance');
  assert.notEqual(r.movement, 'move');
});

test('an AI Regiment losing under an Advance still may fall back', () => {
  const { w, r } = losing('ai');
  assert.ok(decisionHistory(w, r).some(e => e.chosen === 'fallback'));
});

test('a human Regiment under an Advance engages only what is near it, an AI one as before', () => {
  const chose = (controller: 'human' | 'ai') => {
    const { world: w, sides: [, theirs] } = engagementWorld('broad', 'footman', 30, 80);
    w.players[0].controller = controller;
    enableDecisionLog(w);
    const r = regiment(w, 0);
    commandRegiment(w, 1, 0, 'hold');
    // 30 m off: within 3 leashes, outside aggro + margin.
    commandRegiment(w, 0, 0, 'advance', { x: -40, z: Math.min(...theirs.map(u => u.z)) - 30 });
    run(w, 30);
    return decisionHistory(w, r).some(e => e.chosen === 'engage');
  };
  assert.equal(chose('human'), false);
  assert.equal(chose('ai'), true);
});

/** 30 footmen at rest facing +z, ordered 40 m straight ahead (`way` 1) or straight back (-1); no enemy. */
function turn(start: Start, order: 'move' | 'advance', way: 1 | -1, controller: 'human' | 'ai' = 'human', shape: { facing?: number; width?: number } = {}) {
  const { world: w, sides: [mine, theirs] } = engagementWorld(start, 'footman', 30);
  for (const u of theirs) u.hp = 0;
  w.players[0].controller = controller;
  const r = regiment(w, 0);
  commandRegiment(w, 0, 0, 'hold');
  run(w, 1);
  const from = centre(mine), goal = { x: from.x, z: from.z + way * 40 };
  assert.equal(applyAction(w, 0, { type: 'order', ids: [], regiments: [0], order, point: goal, ...shape }), true);
  run(w, 6);
  const made = (centre(mine).z - from.z) * way;
  const arrive = () => { run(w, 50); return living(mine).filter(u => distance(u, u.goal) <= 2).length; };
  return { w, r, mine, goal, made, arrive };
}

for (const start of [...STARTS, 'deep' as const]) for (const order of ['move', 'advance'] as const) for (const controller of ['human', 'ai'] as const) {
  test(`${start}: ${controller === 'ai' ? 'an AI' : 'a human'} ${order} straight back walks off as a ${order} ahead does`, t => {
    const ahead = turn(start, order, 1, controller), back = turn(start, order, -1, controller);
    t.diagnostic(`in 6 s: ${ahead.made.toFixed(1)} m ahead, ${back.made.toFixed(1)} m back (${(100 * back.made / ahead.made).toFixed(0)}%)`);
    assert.ok(back.made >= 0.7 * ahead.made);
    const placed = back.arrive();
    t.diagnostic(`${placed} of 30 in their places`);
    assert.ok(placed >= 0.75 * 30);
    assert.ok(distance(back.r.goal, back.goal) < 1);
    assert.ok(Math.cos(back.r.facing - Math.PI) > 0.99, 'facing the way it went');
  });
}

for (const start of [...STARTS, 'deep' as const]) {
  test(`${start}: a Move back with a facing and a width, which an old client still sends, arrives facing the way it went, and two runs agree`, () => {
    const make = () => turn(start, 'move', -1, 'human', { facing: Math.PI / 2, width: 8 });
    const a = make(), b = make();
    const state = (w: World) => JSON.stringify([w.units.map(u => [u.id, u.x, u.z, u.spot]), w.regiments.map(r => [r.movement, r.goal, r.order])]);
    for (let i = 0; i < 50 / DT; i++) { step(a.w, DT); step(b.w, DT); assert.equal(state(a.w), state(b.w), `tick ${i}`); }
    assert.ok(Math.cos(a.r.facing - Math.PI) > 0.99, 'an order gives no facing');
    const placed = living(a.mine).filter(u => distance(u, u.goal) <= 2).length;
    assert.ok(placed >= 0.75 * 30, `${placed} of 30 in their places`);
  });
}

for (const start of [...STARTS, 'deep' as const]) {
  test(`${start}: a Move back given on the march is obeyed at once`, t => {
    const { w, mine } = turn(start, 'move', 1);
    const from = centre(mine);
    commandRegiment(w, 0, 0, 'move', { x: from.x, z: from.z - 40 });
    run(w, 6);
    t.diagnostic(`${(from.z - centre(mine).z).toFixed(1)} m back in 6 s`);
    assert.ok(from.z - centre(mine).z >= 0.7 * 14.4);
  });
}
