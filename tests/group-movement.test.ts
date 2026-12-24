import test from 'node:test';
import assert from 'node:assert/strict';
import { command, commandRegiment, createWorld, distance, spawn, step, type Point } from '../src/game/core';
import { gatePosition, gateSide, structureDefinition } from '../src/game/structures';
import { startPlaces } from './fixtures/places';
import { statsFor } from '../src/game/units';

function marchingWorld(kind: 'footman' | 'archer' | 'musketeer' | 'knight' = 'footman', count = 40) {
  const world = createWorld();
  world.aiEnabled = false;
  for (const player of world.players) player.production.interval = 0;
  world.units = [];
  const structure = { id: 100_000, team: 0, site: 0, siteIndex: 100_000, structure: 'barracks' as const, x: 0, z: 0, level: 1 };
  world.structures.push(structure);
  const spacing = 1.9;
  const troops = Array.from({ length: count }, (_, index) => spawn(world, 0, kind, {
    x: -50 - Math.floor(index / 8) * spacing,
    z: (3.5 - index % 8) * spacing,
  }, 0));
  commandRegiment(world, 0, 0, 'move', { x: 50, z: 0 });
  return { world, troops, structure };
}

/** Everybody stands, each on a place of his own within `tolerance` of one that was dealt: one who finds friends in his way stops beside them (ADR 0015). */
function occupiesSlots(troops: ReturnType<typeof spawn>[], slots: Point[], tolerance: number) {
  return troops.every((unit, index) => distance(unit, unit.goal) <= 0.1 && distance(unit, slots[index]) < tolerance);
}

function assertRegimentPassesStructure(kind: 'footman' | 'archer' | 'musketeer' | 'knight') {
  const { world, troops, structure } = marchingWorld(kind, 40);
  const footprint = structureDefinition(structure.structure).footprint;
  const slots = troops.map(unit => ({ ...unit.goal }));
  const radii = troops.map(unit => statsFor(world, unit.kind).radius);
  const limitSeconds = 90;

  for (let tick = 0; tick < limitSeconds * 20; tick++) {
    step(world, 0.05);
    for (const unit of troops) {
      const edgeX = Math.max(0, Math.abs(unit.x - structure.x) - footprint.halfWidth);
      const edgeZ = Math.max(0, Math.abs(unit.z - structure.z) - footprint.halfDepth);
      assert.ok(Math.hypot(edgeX, edgeZ) >= statsFor(world, unit.kind).radius,
        `unit ${unit.id} entered the barracks footprint at ${unit.x.toFixed(2)},${unit.z.toFixed(2)}`);
    }
    const reformed = occupiesSlots(troops, slots, 2);
    if (reformed) {
      for (let i = 0; i < troops.length; i++) for (let j = i + 1; j < troops.length; j++) {
        assert.ok(distance(troops[i], troops[j]) >= (radii[i] + radii[j]) * 0.75,
          `units ${troops[i].id} and ${troops[j].id} overlap at arrival`);
      }
      return;
    }
  }
  const furthest = Math.max(...troops.map(unit => Math.min(...slots.map(slot => distance(unit, slot)))));
  const laggards = troops.map((unit, index) => ({ unit, slot: slots[index], error: distance(unit, slots[index]) }))
    .sort((a, b) => b.error - a.error).slice(0, 5)
    .map(({ unit, slot, error }) => `${unit.id}@${unit.x.toFixed(1)},${unit.z.toFixed(1)} -> ${slot.x.toFixed(1)},${slot.z.toFixed(1)} (${error.toFixed(1)}; stuck=${unit.navigationStuck?.ticks ?? 0})`).join('; ');
  assert.fail(`full ${kind} regiment did not arrive after ${limitSeconds}s; furthest slot error=${furthest.toFixed(2)}; ${laggards}`);
}

for (const kind of ['footman', 'archer', 'musketeer', 'knight'] as const) {
  test(`a full ${kind} regiment passes a Structure corner without entering its footprint or overlapping at arrival`, () => {
    assertRegimentPassesStructure(kind);
  });
}

function gateMarchingWorld(open: boolean, count: number) {
  const world = createWorld();
  world.aiEnabled = false;
  for (const player of world.players) player.production.interval = 0;
  const gate = world.gates[0], gateUnit = world.units.find(unit => unit.id === gate.id)!;
  world.units = [gateUnit];
  world.structures = [];
  for (const other of world.gates) { other.mode = 'heldOpen'; other.open = true; }
  gate.mode = open ? 'heldOpen' : 'locked'; gate.open = open;
  const gatePoint = gatePosition(0, world.map), territory = world.map.territories[0];
  const toBase = Math.hypot(territory.base.x - gatePoint.x, territory.base.z - gatePoint.z);
  const outward = { x: (territory.base.x - gatePoint.x) / toBase, z: (territory.base.z - gatePoint.z) / toBase };
  const start = { x: gatePoint.x + outward.x * 40, z: gatePoint.z + outward.z * 40 };
  const places = startPlaces('broad', count, Math.atan2(-start.x, -start.z));
  const troops = Array.from({ length: count }, (_, index) => {
    const slot = places[index];
    return spawn(world, 0, 'footman', { x: start.x + slot.x, z: start.z + slot.z }, 0);
  });
  // On the arena side of the Gate and of the river crossing behind it (lane 0 runs from (-240, 240) to the centre).
  commandRegiment(world, 0, 0, 'move', { x: -100, z: 100 });
  return { world, gate, troops };
}

test('a full regiment passes through an open gate and stands at the destination', () => {
  const { world, gate, troops } = gateMarchingWorld(true, 40), slots = troops.map(unit => ({ ...unit.goal }));
  let arrived = false;
  for (let tick = 0; tick < 90 * 20; tick++) {
    step(world, 0.05);
    if (troops.every(unit => gateSide(gate.site, unit, world.map) < 0) && occupiesSlots(troops, slots, 2)) {
      arrived = true;
      break;
    }
  }
  assert.ok(arrived, 'full regiment did not pass the open gate and arrive within 90s');
  for (let first = 0; first < troops.length; first++) for (let second = first + 1; second < troops.length; second++) {
    const radii = statsFor(world, troops[first].kind).radius + statsFor(world, troops[second].kind).radius;
    assert.ok(distance(troops[first], troops[second]) >= radii * 0.75, `units ${troops[first].id} and ${troops[second].id} overlap at arrival`);
  }
});

test('a closed gate still blocks regiment movement across its lane', () => {
  const { world, gate, troops } = gateMarchingWorld(false, 8);
  for (let tick = 0; tick < 20 * 20; tick++) step(world, 0.05);
  assert.ok(troops.every(unit => gateSide(gate.site, unit, world.map) >= 0), 'troop crossed the closed gate');
});

test('a unit that stalls at a closed gate takes a fresh route after the tuned stuck interval', () => {
  const { world, troops } = gateMarchingWorld(false, 1), [troop] = troops;
  world.balance.tuning.steering.gateSlideFraction = 0;
  let stalled: typeof troop.navigationRoute, rerouted = false;
  for (let tick = 0; tick < 90 * 20; tick++) {
    step(world, 0.05);
    if (troop.navigationStuck) stalled = troop.navigationRoute; else if (stalled && troop.navigationRoute !== stalled) { rerouted = true; break; }
  }
  assert.ok(rerouted, 'stuck troop did not take a fresh route after making no progress');
  step(world, 0.05);
  assert.ok(troop.navigationRoute, 'troop did not build a fresh route from its current cell');
});

function mixedSelectionWorld() {
  const world = createWorld();
  world.aiEnabled = false;
  for (const player of world.players) player.production.interval = 0;
  world.units = [];
  const structure = { id: 100_001, team: 0, site: 0, siteIndex: 100_001, structure: 'barracks' as const, x: 0, z: 0, level: 1 };
  world.structures.push(structure);
  const spacing = 1.9;
  const troops = Array.from({ length: 8 }, (_, index) => spawn(world, 0, index < 4 ? 'footman' : 'archer', {
    x: -50,
    z: (3.5 - index) * spacing,
  }, index < 4 ? 0 : 1));
  command(world, new Set(troops.map(unit => unit.id)), 'move', { x: 50, z: 0 });
  return { world, troops, structure };
}

test('a mixed selection goes round a Structure and stands on distinct spots', () => {
  const { world, troops, structure } = mixedSelectionWorld();
  const slots = troops.map(unit => ({ ...unit.goal }));
  for (let first = 0; first < troops.length; first++) for (let second = first + 1; second < troops.length; second++) {
    const radii = statsFor(world, troops[first].kind).radius + statsFor(world, troops[second].kind).radius;
    assert.ok(distance(slots[first], slots[second]) >= radii * 0.75, 'mixed selection assigned overlapping destination slots');
  }
  const footprint = structureDefinition(structure.structure).footprint;
  let arrived = false;
  for (let tick = 0; tick < 90 * 20; tick++) {
    step(world, 0.05);
    for (const unit of troops) {
      const edgeX = Math.max(0, Math.abs(unit.x - structure.x) - footprint.halfWidth);
      const edgeZ = Math.max(0, Math.abs(unit.z - structure.z) - footprint.halfDepth);
      assert.ok(Math.hypot(edgeX, edgeZ) >= statsFor(world, unit.kind).radius, `unit ${unit.id} entered the barracks footprint`);
    }
    if (occupiesSlots(troops, slots, 2)) { arrived = true; break; }
  }
  assert.ok(arrived, 'mixed selection did not arrive within 90s');
  for (let first = 0; first < troops.length; first++) for (let second = first + 1; second < troops.length; second++) {
    const radii = statsFor(world, troops[first].kind).radius + statsFor(world, troops[second].kind).radius;
    assert.ok(distance(troops[first], troops[second]) >= radii * 0.75, `units ${troops[first].id} and ${troops[second].id} overlap at arrival`);
  }
});

test('a cloned mixed-selection march predicts the same unit positions', () => {
  const { world } = mixedSelectionWorld();
  for (let tick = 0; tick < 60; tick++) step(world, 0.05);
  const predicted = structuredClone(world);
  for (let tick = 0; tick < 100; tick++) {
    step(world, 0.05);
    step(predicted, 0.05);
  }
  assert.deepEqual(
    predicted.units.map(unit => ({ id: unit.id, x: unit.x, z: unit.z })),
    world.units.map(unit => ({ id: unit.id, x: unit.x, z: unit.z })),
  );
});

test('a cloned World mid-march predicts the same unit positions for both simulations', () => {
  const { world } = marchingWorld('footman', 40);
  for (let tick = 0; tick < 80; tick++) step(world, 0.05);
  const predicted = structuredClone(world);
  for (let tick = 0; tick < 120; tick++) {
    step(world, 0.05);
    step(predicted, 0.05);
  }
  assert.deepEqual(
    predicted.units.map(unit => ({ id: unit.id, x: unit.x, z: unit.z })),
    world.units.map(unit => ({ id: unit.id, x: unit.x, z: unit.z })),
  );
});

