import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorld, spawn, step } from '../src/game/core';

function encounter(separation = 16) {
  const world = createWorld();
  world.aiEnabled = false;
  world.units = [];
  world.structures = [];
  world.gates = [];
  world.movementGroups = [];
  for (const player of world.players) {
    player.autoTracking = true;
    player.production.interval = 0;
  }
  const leftRegiment = world.regiments.find(regiment => regiment.team === 0 && regiment.index === 8)!;
  const rightRegiment = world.regiments.find(regiment => regiment.team === 1 && regiment.index === 8)!;
  Object.assign(leftRegiment, { movement: 'advance', goal: { x: -25, z: 0 }, anchor: { x: -25, z: 0 }, engagement: 'aggressive' as const });
  Object.assign(rightRegiment, { movement: 'advance', goal: { x: -25 + separation, z: 0 }, anchor: { x: -25 + separation, z: 0 }, engagement: 'aggressive' as const });
  const left = spawn(world, 0, 'footman', { x: -25, z: 0 }, 8);
  const right = spawn(world, 1, 'footman', { x: -25 + separation, z: 0 }, 8);
  return { world, left, right };
}

test('regiments acquire an enemy inside their Balance margin without a direct attack order', () => {
  const { world, left, right } = encounter();
  assert.equal(left.target, undefined);
  assert.equal(right.target, undefined);
  const rightHealth = right.hp;

  step(world, 0.05);

  assert.equal(left.autoTarget, right.id);
  assert.equal(right.autoTarget, left.id);
  for (let tick = 0; tick < 100 && right.hp === rightHealth; tick++) step(world, 0.05);
  assert.ok(right.hp < rightHealth, 'the opposing regiment closes and attacks within five seconds');
});

test('a unit chasing an enemy caches only its coordinates as the route target', () => {
  const { world, left, right } = encounter();

  step(world, 0.05);

  assert.equal(left.autoTarget, right.id);
  assert.ok(left.navigationRoute);
  assert.deepEqual(Object.keys(left.navigationRoute.target).sort(), ['x', 'z']);
});

test('a Balance acquisition margin edit changes the acquisition boundary', () => {
  const defaultEncounter = encounter();
  const shortMargin = encounter();
  shortMargin.world.balance.tuning.combat.acquireRangeMargin = 0;

  step(defaultEncounter.world, 0.05);
  step(shortMargin.world, 0.05);

  assert.equal(defaultEncounter.left.autoTarget, defaultEncounter.right.id);
  assert.equal(shortMargin.left.autoTarget, undefined);
});

test('the defensive leash is measured from the regiment slot and changes with Balance', () => {
  const { world, left, right } = encounter(8.5);
  const regiment = world.regiments.find(candidate => candidate.team === 0 && candidate.index === 8)!;
  regiment.engagement = 'defensive';

  step(world, 0.05);
  assert.equal(left.autoTarget, undefined, 'the target is outside the 8 unit defensive leash');

  world.balance.doctrine.defensive.leash = 10;
  step(world, 0.05);
  assert.equal(left.autoTarget, right.id, 'a Balance leash edit admits the target');
});

test('a regiment returns after a target leaves its leash and waits before reacquiring it', () => {
  const { world, left, right } = encounter(7.9);
  const leftRegiment = world.regiments.find(candidate => candidate.team === 0 && candidate.index === 8)!;
  const rightRegiment = world.regiments.find(candidate => candidate.team === 1 && candidate.index === 8)!;
  leftRegiment.engagement = 'defensive';
  rightRegiment.movement = 'hold';
  right.order = 'hold';
  right.goal = { x: right.x, z: right.z };

  step(world, 0.05);
  assert.equal(left.autoTarget, right.id);
  right.x = left.goal.x + 8.2;
  step(world, 0.05);
  assert.equal(left.autoTarget, undefined, 'the target crossed the 8 unit leash');

  right.x = left.goal.x + 6.5;
  for (let tick = 0; tick < 8; tick++) step(world, 0.05);
  assert.equal(left.autoTarget, undefined, 'a return delay prevents boundary oscillation');
  assert.ok(Math.hypot(left.x - left.goal.x, left.z - left.goal.z) < 0.25, 'the soldier returns to its order slot');

  for (let tick = 0; tick < 10; tick++) step(world, 0.05);
  assert.equal(left.autoTarget, right.id, 'the target can be acquired again after the Balance delay');
});

test('a Balance return-cooldown edit changes when a dropped target is reacquired', () => {
  const { world, left, right } = encounter(7.9);
  const leftRegiment = world.regiments.find(candidate => candidate.team === 0 && candidate.index === 8)!;
  const rightRegiment = world.regiments.find(candidate => candidate.team === 1 && candidate.index === 8)!;
  leftRegiment.engagement = 'defensive';
  rightRegiment.movement = 'hold';
  right.order = 'hold';
  right.goal = { x: right.x, z: right.z };
  world.balance.tuning.combat.returnCooldown = 0;

  step(world, 0.05);
  right.x = left.goal.x + 8.2;
  step(world, 0.05);
  assert.equal(left.autoTarget, undefined);
  right.x = left.goal.x + 6.5;
  step(world, 0.05);
  assert.equal(left.autoTarget, right.id, 'a zero return delay permits immediate re-acquisition');
});

test('priority selects the preferred kind while engagement controls acquisition and chase distance', () => {
  const prioritized = encounter(8);
  const regiment = prioritized.world.regiments.find(candidate => candidate.team === 0 && candidate.index === 8)!;
  regiment.priority = 'archer';
  const footman = spawn(prioritized.world, 1, 'footman', { x: -22, z: 0 }, 7);
  const archer = spawn(prioritized.world, 1, 'archer', { x: -20, z: 0 }, 7);
  footman.order = 'hold';
  archer.order = 'hold';
  step(prioritized.world, 0.05);
  assert.equal(prioritized.left.autoTarget, archer.id);

  const aggressive = encounter(15.5);
  const defensive = encounter(10);
  const charge = encounter(20);
  aggressive.world.regiments.find(candidate => candidate.team === 0 && candidate.index === 8)!.engagement = 'aggressive';
  defensive.world.regiments.find(candidate => candidate.team === 0 && candidate.index === 8)!.engagement = 'defensive';
  charge.world.regiments.find(candidate => candidate.team === 0 && candidate.index === 8)!.engagement = 'charge';
  step(aggressive.world, 0.05);
  step(defensive.world, 0.05);
  step(charge.world, 0.05);
  assert.equal(aggressive.left.autoTarget, aggressive.right.id, 'aggressive doctrine keeps its wider aggro and leash');
  assert.equal(defensive.left.autoTarget, undefined, 'defensive doctrine keeps its short leash');
  assert.equal(charge.left.autoTarget, charge.right.id, 'charge doctrine keeps its wider aggro and leash');
});

test('held regiments engage every opposing unit already within weapon range', () => {
  const world = createWorld();
  world.aiEnabled = false;
  world.units = [];
  world.structures = [];
  world.gates = [];
  world.movementGroups = [];
  for (const player of world.players) {
    player.autoTracking = true;
    player.production.interval = 0;
  }
  const soldiers = [0, 1].flatMap(team => {
    const regiment = world.regiments.find(candidate => candidate.team === team && candidate.index === 8)!;
    regiment.movement = 'hold';
    return [-1.5, -0.5, 0.5, 1.5].map(z => spawn(world, team, 'footman', { x: team === 0 ? -25 : -22.7, z }, 8));
  });
  const sources = new Set<number>();
  for (let tick = 0; tick < 20; tick++) {
    step(world, 0.05);
    for (const effect of world.effects) if (effect.source !== undefined && effect.kind === 'melee') sources.add(effect.source);
  }

  assert.deepEqual(soldiers.filter(unit => unit.autoTarget === undefined).map(unit => unit.id), []);
  assert.deepEqual(soldiers.filter(unit => !sources.has(unit.id)).map(unit => unit.id), [], 'each held soldier attacks during the first second');
});

test('a cloned mid-battle World produces identical combat over the next 120 ticks', () => {
  const original = encounter(16).world;
  for (let tick = 0; tick < 30; tick++) step(original, 0.05);
  const clone = structuredClone(original);

  for (let tick = 0; tick < 120; tick++) {
    step(original, 0.05);
    step(clone, 0.05);
  }

  assert.deepEqual(clone, original);
});
