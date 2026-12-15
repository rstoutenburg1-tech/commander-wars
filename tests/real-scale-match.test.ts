import assert from 'node:assert/strict';
import test from 'node:test';
import { applyAction, createWorld, defaultSettings, spawn, step, type World } from '../src/game/core';
import { terrainBlocksAt, terrainKindAt } from '../src/game/maps';

// Whole matches on the metre-scale default Map (#86), at the rules seam: a World, step() and player actions.
// Whatever happens, nobody may ever stand in a cliff or in deep water.

const STEP = 0.05;
const fighters = (world: World) => world.units.filter(unit => unit.hp > 0 && unit.kind !== 'base' && unit.kind !== 'gate' && unit.kind !== 'boss');

/** Samples every living mobile unit each half second and reports where Terrain was crossed and whether anyone stood in blocked Terrain. */
function terrainWatch(world: World) {
  const crossings = new Set<string>(), blocked: string[] = [];
  return {
    crossings, blocked,
    sample() {
      for (const unit of fighters(world)) {
        const kind = terrainKindAt(world.map, unit.x, unit.z);
        if (kind === 'ford' || kind === 'bridge') crossings.add(kind);
        if (terrainBlocksAt(world.map, unit.x, unit.z)) blocked.push(`${unit.kind} ${unit.id} at ${unit.x.toFixed(1)}, ${unit.z.toFixed(1)} t=${world.time.toFixed(1)}`);
      }
    },
  };
}

/** Gives a human seat an army that cannot die, so the march and the siege (not the opposing AI's luck) decide the result. */
function sendArmy(world: World, seat: number, enemySeat: number) {
  const keep = world.units.find(unit => unit.team === enemySeat && unit.kind === 'base')!;
  // Like the replay fixtures, the siege is compressed: the enemy Keep and Gate start nearly dead. The march, the
  // fords, the Gate (which the AI shuts when attacked) and the capture still run through the real rules.
  keep.hp = 300;
  const gate = world.gates.find(entry => entry.site === enemySeat)!;
  gate.mode = 'heldOpen'; gate.open = true;
  world.units.find(unit => unit.id === gate.id)!.hp = 300;
  const army = Array.from({ length: 12 }, (_, index) => spawn(world, seat, index < 8 ? 'knight' : 'footman', world.map.territories[seat].productionSpawns[index % world.map.territories[seat].productionSpawns.length]));
  for (const unit of army) unit.maxHp = unit.hp = 1_000_000;
  assert.equal(applyAction(world, seat, { type: 'order', ids: army.map(unit => unit.id), order: 'attack', point: { x: keep.x, z: keep.z }, target: keep.id }), true);
  return { army, keep };
}

test('four AI players cross the fords and fight at metre scale without anyone entering blocked Terrain', () => {
  const world = createWorld(), watch = terrainWatch(world), everSeen = new Set<number>();
  for (let tick = 0; tick < 20 * 520 && world.winner === null; tick++) {
    step(world, STEP);
    if (tick % 10 === 0) { watch.sample(); for (const unit of fighters(world)) everSeen.add(unit.id); }
  }
  const alive = new Set(fighters(world).map(unit => unit.id)), deaths = [...everSeen].filter(id => !alive.has(id)).length;
  assert.deepEqual(watch.blocked, [], 'a unit stood in blocked Terrain');
  assert.ok(watch.crossings.has('ford'), 'armies waded a ford');
  assert.ok(deaths >= 10, `the armies met and fought: ${deaths} troops died by t=${world.time.toFixed(0)}`);
});

test('a scripted solo match marches over the ford, takes the enemy Keep and wins', () => {
  const settings = defaultSettings();
  settings.slots[0].controller = 'human'; settings.slots[0].alliance = 0;
  settings.slots[1].controller = 'ai'; settings.slots[1].alliance = 1;
  settings.slots[2].controller = 'closed'; settings.slots[3].controller = 'closed';
  const world = createWorld(settings), watch = terrainWatch(world);
  world.players[0].autoTracking = false;
  sendArmy(world, 0, 1);
  for (let tick = 0; tick < 20 * 400 && world.winner === null; tick++) {
    step(world, STEP);
    if (tick % 10 === 0) watch.sample();
  }
  assert.deepEqual(watch.blocked, [], 'a unit stood in blocked Terrain');
  assert.ok(watch.crossings.size > 0, 'the army crossed the river');
  assert.equal(world.winner, 0, `seat 0 won by t=${world.time.toFixed(0)}`);
  assert.ok(world.time < 400);
});

test('a scripted multiplayer match: two allied humans take both enemy Keeps and win', () => {
  const settings = defaultSettings();
  settings.slots[0].controller = 'human'; settings.slots[0].alliance = 0;
  settings.slots[1].controller = 'human'; settings.slots[1].alliance = 0;
  settings.slots[2].controller = 'ai'; settings.slots[2].alliance = 1;
  settings.slots[3].controller = 'ai'; settings.slots[3].alliance = 1;
  const world = createWorld(settings), watch = terrainWatch(world);
  for (const seat of [0, 1]) world.players[seat].autoTracking = false;
  // Seat 0 crosses the whole Map to the opposite corner; seat 1 takes the neighbour on its own side of the arena.
  sendArmy(world, 0, 2);
  sendArmy(world, 1, 3);
  for (let tick = 0; tick < 20 * 500 && world.winner === null; tick++) {
    step(world, STEP);
    if (tick % 10 === 0) watch.sample();
  }
  assert.deepEqual(watch.blocked, [], 'a unit stood in blocked Terrain');
  assert.ok(watch.crossings.size > 0, 'the armies crossed the river');
  assert.equal(world.players[2].eliminated && world.players[3].eliminated, true, 'both enemy Keeps fell');
  assert.equal(world.winner, 0, `the allied humans won by t=${world.time.toFixed(0)}`);
});
