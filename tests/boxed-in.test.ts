import assert from 'node:assert/strict';
import test from 'node:test';
import { command, commandRegiment, createWorld, distance, spawn, step, type Point, type Unit, type World } from '../src/game/core';
import { moveWithGates } from '../src/game/structures';
import { engagementWorld } from './fixtures/engagement-scenario';
import { jitter } from './fixtures/jitter';

// #224: a soldier boxed in by its own men gets round them. One case for each of the four faults the ticket names.

const DT = 0.05;

/** Frozen bodies neither move, strike nor die. */
const freeze = (unit: Unit) => Object.assign(unit, { speed: 0, attackTimer: 1e9, hp: 1e6, maxHp: 1e6, tactical: true, order: 'hold', goal: { x: unit.x, z: unit.z } });

function empty() {
  const { world } = engagementWorld('broad', 'footman', 1, 50);
  world.units = world.units.filter(unit => unit.kind === 'base' || unit.kind === 'gate');
  return world;
}
const footman = (world: World, team: number, at: Point) => spawn(world, team, 'footman', at);

// Fault 1. He stands 0.27 m out of reach with a friend square in front of him and open ground to one side. In one of the set-ups the deal of places
// finds him none and he waits by that rule (ADR 0014 amendment 5), which is not this fault: every other man strikes.
test('a soldier boxed in less than half a metre out of reach gets round and strikes', t => {
  const ends = [0, 1, 2, 3, 4].map(run => {
    const world = empty(), foe = freeze(footman(world, 1, { x: -40, z: 0 }));
    const friends = [[2.901, -0.332], [-2.337, 0.865], [-0.914, 1.191], [-1.937, -2.348], [1.2, -0.615], [-0.592, -1.498]].map(([x, z]) => footman(world, 0, { x: -40 + x, z }));
    const mine = footman(world, 0, { x: -40.53, z: -2.571 });
    jitter([friends, [mine]], run);
    world.players[0].controller = 'ai';
    commandRegiment(world, 0, 0, 'advance', { x: -40, z: 20 });
    for (const friend of friends) freeze(friend);
    mine.hp = mine.maxHp = 1e6;
    for (let tick = 0; tick < 8 / DT && foe.hp === foe.maxHp; tick++) step(world, DT);
    return foe.hp < foe.maxHp ? 'struck' : mine.commitment?.wait ? 'waits' : 'frozen';
  });
  t.diagnostic(ends.join(', '));
  assert.ok(!ends.includes('frozen') && ends.filter(end => end === 'struck').length >= 4, ends.join(', '));
});

// Fault 2. Every way is shut: he may wait, but he does not change his mind every tick. (The step that did this went with ADR 0014 amendment 5.)
test('a soldier with every way shut by friends keeps to one enemy', () => {
  const world = empty();
  const foes = [-4, 0, 4].map(x => freeze(footman(world, 1, { x: -40 + x, z: 7 })));
  const mine = footman(world, 0, { x: -40, z: 0 });
  for (let i = 0; i < 7; i++) freeze(footman(world, 0, { x: -40 + Math.sin(i / 7 * Math.PI * 2) * 1.2, z: Math.cos(i / 7 * Math.PI * 2) * 1.2 }));
  mine.hp = mine.maxHp = 1e6;
  command(world, new Set([mine.id]), 'attack', foes[1], foes[1].id);
  let changes = 0, last: number | undefined;
  for (let tick = 0; tick < 10 / DT; tick++) {
    step(world, DT);
    const now = mine.autoTarget ?? mine.target;
    if (tick > 20 && now !== last) changes++;
    last = now;
  }
  assert.ok(changes <= 1, `changed enemy ${changes} times`);
});

// Fault 3. The way he walked ends where his goal was; the goal has since moved a little.
test('a unit at the end of its way goes on to a destination that has moved a little', () => {
  for (const moved of [0.3, 0.7, 1.4]) {
    const world = createWorld(), unit = footman(world, 0, { x: -40, z: 0 }), goal = { x: -40, z: 4 };
    for (let tick = 0; tick < 3 / DT; tick++) moveWithGates(world, unit, goal, 0.2);
    assert.ok(distance(unit, goal) < 0.1, `never arrived: ${distance(unit, goal)} m off`);
    const next = { x: goal.x + moved, z: goal.z };
    for (let tick = 0; tick < 1 / DT; tick++) moveWithGates(world, unit, next, 0.2);
    assert.ok(distance(unit, next) < 0.1, `${distance(unit, next).toFixed(2)} m short of a place moved ${moved} m`);
  }
});

// Fault 4. A besieger whose way to the Gate is full of friends: the step to the side is not turned about every few ticks.
test('a soldier going round a crowd does not turn to and fro on the spot', t => {
  const world = empty(), gate = world.units.find(unit => unit.kind === 'gate' && unit.team === 1)!;
  gate.hp = gate.maxHp = 1e7;
  const at = (x: number, z: number) => ({ x: gate.x + x, z: gate.z + z });
  const mine = footman(world, 0, at(0.5772, 8.1515));
  mine.hp = mine.maxHp = 1e6;
  for (const [x, z] of [[-1.204, 3.792], [3.996, 3.055], [-4.245, 6.781], [1.393, 4.564], [2.458, 3.966], [-2.924, 5.341], [-3.231, 6.398], [-1.069, 2.501], [0.621, 5.28], [3.59, 5.586]]) freeze(footman(world, 0, at(x, z)));
  command(world, new Set([mine.id]), 'attack', gate, gate.id);
  const turns: number[] = [];
  let side = 0;
  for (let tick = 0; tick < 15 / DT; tick++) {
    step(world, DT);
    const now = mine.commitment?.side ?? 0;
    if (now && side && now !== side) turns.push(world.time);
    if (now) side = now;
  }
  const quickest = Math.min(Infinity, ...turns.slice(1).map((time, i) => time - turns[i]));
  t.diagnostic(`${turns.length} turns, the quickest ${quickest.toFixed(2)} s after the last; gate struck: ${gate.hp < gate.maxHp}`);
  assert.ok(turns.length <= 6, `changed sides ${turns.length} times in 15 s`);
});
