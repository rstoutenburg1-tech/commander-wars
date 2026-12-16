import assert from 'node:assert/strict';
import test from 'node:test';
import { commandRegiment, createWorld, distance, spawn, step, type Unit, type World } from '../src/game/core';
import { isRouting, ringCount, ringRadius, ringZeroCapacity } from '../src/game/combat';
import { statsFor } from '../src/game/units';
import { meleeWorld } from './fixtures/melee-scenario';

// #118: troops in combat keep their spacing. Units keep apart by their collision radii (hard floor 0.95 of the sum,
// tested at 0.9), melee attackers take distinct slots around a target and the rest queue behind, ranged units hold
// at range in loose ranks, and two regiments meeting form opposing lines.

const TOLERANCE = 0.9;
const fighters = (world: World) => world.units.filter(unit => unit.hp > 0 && unit.kind !== 'base' && unit.kind !== 'gate');
/** The closest pair of fighters, as a share of their radii; with `counts`, only the pairs it counts. */
function worstOverlap(world: World, counts: (a: Unit, b: Unit) => boolean = () => true) {
  const units = fighters(world);
  let worst = Infinity, pair = '';
  for (let a = 0; a < units.length; a++) for (let b = a + 1; b < units.length; b++) {
    if (!counts(units[a], units[b])) continue;
    const ratio = distance(units[a], units[b]) / (statsFor(world, units[a].kind).radius + statsFor(world, units[b].kind).radius);
    if (ratio < worst) { worst = ratio; pair = `${units[a].id}/${units[b].id}`; }
  }
  return { ratio: worst, pair };
}
const routing = (world: World, unit: Unit) => isRouting(world.regiments.find(regiment => regiment.team === unit.team && regiment.index === unit.regiment));
const inFight = (world: World, unit: Unit) => routing(world, unit) || world.units.some(other => other.hp > 0 && other.id === (unit.target ?? unit.autoTarget));
/** A pair in the fight: one of the two has an enemy or is routing, and it is not a routing soldier passing through its own side (ADR 0008). */
const fightPair = (world: World, a: Unit, b: Unit) => (inFight(world, a) || inFight(world, b)) && !(a.team === b.team && (routing(world, a) || routing(world, b)));
const edge = (world: World, a: Unit, b: Unit) => distance(a, b) - statsFor(world, b.kind).radius;

for (const kind of ['footman', 'knight'] as const) {
  test(`a melee between two full ${kind} regiments never overlaps beyond the tolerance, at any tick`, () => {
    const { world } = meleeWorld(kind);
    let fought = false;
    for (let tick = 0; tick < 20 * 75; tick++) {
      step(world, 0.05);
      // Soldiers in the fight keep their spacing: those with an enemy to strike or chase and, since #150, those routing. Once one
      // side breaks, soldiers with no enemy left dress back into formation and marching soldiers flow through one another by
      // design (ADR 0005), and a routing soldier flows through its own side (ADR 0008); such pairs are not counted.
      const { ratio, pair } = worstOverlap(world, (a, b) => fightPair(world, a, b));
      assert.ok(ratio >= TOLERANCE, `units ${pair} overlap to ${(ratio * 100).toFixed(0)} percent of their radii at t=${world.time.toFixed(2)}`);
      fought ||= fighters(world).some(unit => unit.hp < unit.maxHp);
    }
    assert.ok(fought, 'the regiments never fought');
    assert.ok(fighters(world).length > 0);
  });
}

test('two regiments meeting form opposing lines: attackers pick distinct nearby enemies rather than converging on one', () => {
  const { world } = meleeWorld('footman');
  for (let tick = 0; tick < 20 * 20; tick++) step(world, 0.05);
  const engaged = fighters(world).filter(unit => unit.team === 0 && unit.autoTarget !== undefined &&
    edge(world, unit, world.units.find(other => other.id === unit.autoTarget)!) <= unit.range + 0.05);
  const targets = new Set(engaged.map(unit => unit.autoTarget));
  assert.ok(engaged.length >= 6, `only ${engaged.length} soldiers were fighting`);
  assert.ok(targets.size >= engaged.length * 0.6, `${engaged.length} attackers share only ${targets.size} targets`);
  // No target has more attackers in reach than there is room around it. Engaged soldiers strike from ring 1 too (ADR 0007: a spear reaches over the shoulder), so the room is rings 0 and 1.
  const tune = { gap: world.balance.tuning.combat.slotGap, pitch: world.balance.tuning.combat.slotPitch, ringSpacing: world.balance.tuning.combat.slotRingSpacing,
    maxRings: world.balance.tuning.combat.slotMaxRings, structureArc: world.balance.tuning.combat.slotStructureArc };
  const footmanRadius = statsFor(world, 'footman').radius;
  const capacity = ringZeroCapacity(footmanRadius, footmanRadius, tune) + ringCount(ringRadius(footmanRadius, footmanRadius, 1, tune), tune);
  const counts = new Map<number, number>();
  for (const unit of fighters(world)) {
    const target = world.units.find(other => other.id === unit.autoTarget);
    if (target && target.hp > 0 && edge(world, unit, target) <= unit.range) counts.set(target.id, (counts.get(target.id) ?? 0) + 1);
  }
  assert.ok(Math.max(...counts.values()) <= capacity, `a target had ${Math.max(...counts.values())} attackers in reach, room for ${capacity}`);
});

function crowdAround(count: number, targetKind: 'footman' | 'knight' = 'footman') {
  const world = createWorld();
  world.aiEnabled = false;
  for (const player of world.players) player.production.interval = 0;
  world.units = world.units.filter(unit => unit.kind === 'base' || unit.kind === 'gate');
  const target = spawn(world, 1, targetKind, { x: -40, z: 0 }, 0);
  target.maxHp = target.hp = 1_000_000;
  target.tactical = true; target.order = 'hold';
  const attackers = Array.from({ length: count }, (_, index) => spawn(world, 0, 'footman', { x: -52 + (index % 6) * 1.9, z: -18 - Math.floor(index / 6) * 1.9 }, 0));
  commandRegiment(world, 0, 0, 'attack', { x: target.x, z: target.z }, target.id);
  return { world, target, attackers };
}

test('slots around a single target are bounded: only the ring swings, the rest queue behind in ranks and nothing overlaps', () => {
  const { world, target, attackers } = crowdAround(30);
  const capacity = ringZeroCapacity(statsFor(world, 'footman').radius, statsFor(world, 'footman').radius, {
    gap: world.balance.tuning.combat.slotGap, pitch: world.balance.tuning.combat.slotPitch, ringSpacing: world.balance.tuning.combat.slotRingSpacing,
    maxRings: world.balance.tuning.combat.slotMaxRings, structureArc: world.balance.tuning.combat.slotStructureArc });
  for (let tick = 0; tick < 20 * 40; tick++) {
    step(world, 0.05);
    const { ratio, pair } = worstOverlap(world);
    assert.ok(ratio >= TOLERANCE, `units ${pair} overlap to ${(ratio * 100).toFixed(0)} percent at t=${world.time.toFixed(2)}`);
  }
  const striking = attackers.filter(unit => edge(world, unit, target) <= unit.range - 0.5);
  assert.ok(striking.length >= 3, `only ${striking.length} attackers reached the target`);
  assert.ok(striking.length <= capacity, `${striking.length} attackers reached a target with room for ${capacity}`);
  const queued = attackers.filter(unit => unit.hp > 0 && edge(world, unit, target) > unit.range - 0.5);
  assert.ok(queued.length >= 15, `only ${queued.length} attackers are queuing`);
  assert.ok(queued.every(unit => edge(world, unit, target) < 12), 'the queue waits close behind the ring, not scattered across the field');
  assert.ok(target.hp < target.maxHp, 'the ring fought');
});

test('when a slot frees, a queued attacker steps up into it', () => {
  const { world, target, attackers } = crowdAround(14);
  for (let tick = 0; tick < 20 * 30; tick++) step(world, 0.05);
  const inReach = () => attackers.filter(unit => unit.hp > 0 && edge(world, unit, target) <= unit.range + 0.05);
  const before = inReach();
  assert.ok(before.length >= 3);
  const gone = before[0];
  gone.hp = 0;
  world.units = world.units.filter(unit => unit.hp > 0);
  for (let tick = 0; tick < 20 * 14; tick++) step(world, 0.05);
  assert.equal(inReach().length, before.length, 'the freed slot was not taken by a queued attacker');
});

test('ranged units stay out of the melee: archers hold at weapon range and never walk into reach of the enemy line', () => {
  const { world, a: archers, b: footmen } = meleeWorld('archer', 'footman', 24, 60);
  for (const unit of footmen) { unit.order = 'hold'; unit.tactical = true; unit.goal = { x: unit.x, z: unit.z }; }
  commandRegiment(world, 1, 0, 'hold');
  let nearest = Infinity;
  for (let tick = 0; tick < 20 * 30; tick++) {
    step(world, 0.05);
    const living = footmen.filter(unit => unit.hp > 0);
    for (const archer of archers.filter(unit => unit.hp > 0)) for (const foe of living) nearest = Math.min(nearest, edge(world, archer, foe));
  }
  assert.ok(footmen.some(unit => unit.hp < unit.maxHp), 'the archers never fired');
  assert.ok(nearest > world.balance.tuning.combat.meleeReach + 2, `an archer came within ${nearest.toFixed(1)} m of the melee line`);
});

test('ranged troops keep loose ranks: archers do not bunch closer than their spacing while firing', () => {
  const { world, a: archers, b: footmen } = meleeWorld('archer', 'footman', 30, 40);
  for (const unit of footmen) { unit.hp = unit.maxHp = 1_000_000; }
  for (let tick = 0; tick < 20 * 25; tick++) step(world, 0.05);
  const radius = statsFor(world, 'archer').radius, floor = world.balance.tuning.steering.rangedSpacingFactor * radius * 2 * 0.9;
  const living = archers.filter(unit => unit.hp > 0);
  assert.ok(living.length > 10);
  for (let a = 0; a < living.length; a++) for (let b = a + 1; b < living.length; b++) assert.ok(distance(living[a], living[b]) >= floor, `archers ${living[a].id} and ${living[b].id} are ${distance(living[a], living[b]).toFixed(2)} m apart`);
});

test('the melee is deterministic: the same fight twice gives identical positions, and a cloned World predicts it', () => {
  const run = () => {
    const { world } = meleeWorld('footman', 'knight', 30);
    for (let tick = 0; tick < 20 * 30; tick++) step(world, 0.05);
    return world;
  };
  const first = run(), second = run();
  const positions = (world: World) => world.units.map(unit => [unit.id, unit.x, unit.z, unit.hp]);
  assert.deepEqual(positions(first), positions(second));
  const predicted = structuredClone(first);
  for (let tick = 0; tick < 100; tick++) { step(first, 0.05); step(predicted, 0.05); }
  assert.deepEqual(positions(predicted), positions(first));
});

test('troops that attack a closed Gate spread along its face and keep their spacing', () => {
  const world = createWorld();
  world.aiEnabled = false;
  for (const player of world.players) player.production.interval = 0;
  const gate = world.units.find(unit => unit.kind === 'gate' && unit.team === 1)!, base = world.map.territories[1].base;
  world.units = world.units.filter(unit => unit === gate);
  gate.maxHp = gate.hp = 1_000_000;
  const outward = { x: gate.x - base.x, z: gate.z - base.z }, length = Math.hypot(outward.x, outward.z), ux = outward.x / length, uz = outward.z / length;
  const troops = Array.from({ length: 40 }, (_, index) => spawn(world, 0, 'footman', {
    x: gate.x + ux * 22 - uz * (index % 8 - 3.5) * 2 + ux * Math.floor(index / 8) * 2, z: gate.z + uz * 22 + ux * (index % 8 - 3.5) * 2 + uz * Math.floor(index / 8) * 2 }, 0));
  commandRegiment(world, 0, 0, 'attack', { x: gate.x, z: gate.z }, gate.id);
  for (let tick = 0; tick < 20 * 60; tick++) {
    step(world, 0.05);
    if (tick % 10 === 0) assert.ok(worstOverlap(world).ratio >= TOLERANCE, `overlap at t=${world.time.toFixed(1)}`);
  }
  const reaching = troops.filter(unit => edge(world, unit, gate) <= unit.range + 0.05);
  assert.ok(reaching.length >= 6, `only ${reaching.length} of 40 reached the Gate`);
  const across = reaching.map(unit => (unit.x - gate.x) * -uz + (unit.z - gate.z) * ux);
  assert.ok(Math.max(...across) - Math.min(...across) > 3, 'attackers stacked at one point instead of spreading along the face');
});
