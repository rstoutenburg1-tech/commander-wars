import test from 'node:test';
import assert from 'node:assert/strict';
import { command, commandRegiment, createWorld, distance, spawn, step, type Point } from '../src/game/core';
import { gatePosition, gateSide, structureDefinition } from '../src/game/structures';
import { formationSlot } from '../src/game/combat';
import { statsFor } from '../src/game/units';

function marchingWorld(kind: 'footman' | 'archer' | 'musketeer' | 'knight' = 'footman', count = 40) {
  const world = createWorld();
  world.aiEnabled = false;
  for (const player of world.players) player.production.interval = 0;
  world.units = [];
  const structure = { id: 100_000, team: 0, site: 0, siteIndex: 100_000, structure: 'barracks' as const, x: 0, z: 0, level: 1 };
  world.structures.push(structure);
  const spacing = world.balance.formations.line.spacing;
  const troops = Array.from({ length: count }, (_, index) => spawn(world, 0, kind, {
    x: -50 - Math.floor(index / 8) * spacing,
    z: (3.5 - index % 8) * spacing,
  }, 0));
  commandRegiment(world, 0, 0, 'move', { x: 50, z: 0 });
  return { world, troops, structure };
}

function occupiesSlots(troops: ReturnType<typeof spawn>[], slots: Point[], tolerance: number) {
  const unfilled = new Set(slots.map((_, index) => index));
  return troops.every(unit => {
    const nearest = [...unfilled].map(index => ({ index, distance: distance(unit, slots[index]) }))
      .sort((a, b) => a.distance - b.distance || a.index - b.index)[0];
    if (!nearest || nearest.distance >= tolerance) return false;
    unfilled.delete(nearest.index);
    return true;
  });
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
    const reformed = occupiesSlots(troops, slots, 0.75);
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
    .map(({ unit, slot, error }) => `${unit.id}@${unit.x.toFixed(1)},${unit.z.toFixed(1)} -> ${slot.x.toFixed(1)},${slot.z.toFixed(1)} (${error.toFixed(1)}; offset=${unit.marchProgress?.offset.toFixed(1)} stuck=${unit.navigationStuck?.ticks ?? 0})`).join('; ');
  assert.fail(`full ${kind} regiment did not reform after ${limitSeconds}s; path=${JSON.stringify(world.regiments[0].march?.points)} furthest slot error=${furthest.toFixed(2)}; ${laggards}`);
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
  const facing = Math.atan2(-start.x, -start.z), spacing = world.balance.formations.line.spacing;
  const troops = Array.from({ length: count }, (_, index) => {
    const slot = formationSlot('line', index, count, facing, world.balance);
    return spawn(world, 0, 'footman', { x: start.x + slot.x, z: start.z + slot.z }, 0);
  });
  // On the arena side of the Gate and of the river crossing behind it (lane 0 runs from (-240, 240) to the centre).
  commandRegiment(world, 0, 0, 'move', { x: -100, z: 100 });
  return { world, gate, troops };
}

test('a full regiment passes through an open gate and reforms at the destination', () => {
  const { world, gate, troops } = gateMarchingWorld(true, 40), slots = troops.map(unit => ({ ...unit.goal }));
  let arrived = false;
  for (let tick = 0; tick < 90 * 20; tick++) {
    step(world, 0.05);
    if (troops.every(unit => gateSide(gate.site, unit, world.map) < 0) && occupiesSlots(troops, slots, 0.75)) {
      arrived = true;
      break;
    }
  }
  assert.ok(arrived, 'full regiment did not pass the open gate and reform within 90s');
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

test('a unit that stalls at a closed gate clears its route after the tuned stuck interval', () => {
  const { world, troops } = gateMarchingWorld(false, 1), [troop] = troops;
  world.balance.tuning.steering.gateSlideFraction = 0;
  let cached = false, rerouted = false;
  for (let tick = 0; tick < 90 * 20; tick++) {
    step(world, 0.05);
    cached ||= troop.navigationRoute !== undefined;
    if (cached && troop.navigationRoute === undefined && !troop.navigationStuck) { rerouted = true; break; }
  }
  assert.ok(rerouted, 'stuck troop did not clear its route after making no progress');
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
  const spacing = world.balance.formations.line.spacing;
  const troops = Array.from({ length: 8 }, (_, index) => spawn(world, 0, index < 4 ? 'footman' : 'archer', {
    x: -50,
    z: (3.5 - index) * spacing,
  }, index < 4 ? 0 : 1));
  command(world, new Set(troops.map(unit => unit.id)), 'move', { x: 50, z: 0 });
  return { world, troops, structure };
}

test('a mixed selection follows one group route and reforms into distinct destination slots', () => {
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
    if (occupiesSlots(troops, slots, 0.75)) { arrived = true; break; }
  }
  assert.ok(arrived, 'mixed selection did not re-form within 90s');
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

test('a charging knight ordered against a holding wall regiment stays braced at the attack threshold', () => {
  const world = createWorld();
  world.aiEnabled = false;
  for (const player of world.players) player.autoTracking = false;
  world.units = world.units.filter(unit => unit.kind === 'base' || unit.kind === 'gate' || unit.kind === 'hero');
  world.effects = [];
  const addFighter = (team: 0 | 1, kind: 'footman' | 'knight', regiment: number, x: number, z: number) => {
    const unit = spawn(world, team, kind, { x, z }, regiment);
    unit.tactical = true;
    unit.order = 'hold';
    unit.goal = { x, z };
    return unit;
  };
  const wallFront = addFighter(0, 'footman', 1, 10, 45);
  const wallProbe = addFighter(0, 'footman', 1, 10, 49);
  const wall = world.regiments.find(regiment => regiment.team === 0 && regiment.index === 1)!;
  wall.formation = 'wall';
  wall.cohesion = 100;
  const attacker = addFighter(1, 'knight', 1, 21, 47.5);
  addFighter(1, 'knight', 1, 23, 50);
  const angle = world.map.territories[0].facingDegrees * Math.PI / 180 - Math.acos(0.455);
  const probe = addFighter(1, 'knight', 4, wallProbe.x + Math.sin(angle) * 2.75, wallProbe.z + Math.cos(angle) * 2.75);
  probe.travel = 9;
  world.regiments.find(regiment => regiment.team === 1 && regiment.index === 1)!.formation = 'wall';
  world.regiments.find(regiment => regiment.team === 1 && regiment.index === 1)!.engagement = 'charge';
  world.regiments.find(regiment => regiment.team === 1 && regiment.index === 4)!.engagement = 'charge';
  commandRegiment(world, 1, 1, 'move', { x: 12.5, z: 45.8 });
  for (let tick = 0; tick < 20 * 20; tick++) step(world, 0.05);
  commandRegiment(world, 1, 4, 'attack', { x: wallProbe.x, z: wallProbe.z }, wallProbe.id);
  for (let tick = 0; tick < 20; tick++) step(world, 0.05);

  assert.equal(world.effects.some(effect => effect.kind === 'charge' && effect.source === probe.id), false,
    'the near-threshold frontal probe must not escape the wall brace after group movement');
  assert.equal(wall.formation, 'wall');
  assert.equal(wall.facing, world.map.territories[0].facingDegrees * Math.PI / 180,
    'a holding wall regiment keeps its facing during another regiment’s march');
  const attackBearing = Math.atan2(probe.x - wallProbe.x, probe.z - wallProbe.z);
  const frontalCosine = Math.cos(attackBearing - wall.facing);
  assert.ok(frontalCosine > world.balance.tuning.combat.frontalCosThreshold,
    `the attack remained frontal (cosine ${frontalCosine.toFixed(3)})`);
  assert.ok(wallProbe.hp < wallProbe.maxHp, 'the charging knight reached the wall and attacked');
  assert.ok(attacker.x < 21 && wallFront.hp <= wallFront.maxHp, 'the attacking regiment completed its approach');
});
