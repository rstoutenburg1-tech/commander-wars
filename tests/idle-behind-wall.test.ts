import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorld, defaultSettings, type Unit, type World } from '../src/game/core';
import { gatePosition, gateSide } from '../src/game/structures';
import { enemyOnThisSide, wallBetween } from './fixtures/ai-fights';

// Owner decision 2026-12-21: a soldier whose enemies are all behind a shut Gate or a wall is not held to the idle limit of the large-fights test.

/** Two enemy footmen and nobody else, 4 m either side of the first Gate's line and `along` metres from the Gate's centre. */
function acrossTheGateLine(along: number): { world: World; inside: Unit; outside: Unit } {
  const world = createWorld(defaultSettings()), site = world.gates[0].site, centre = gatePosition(site, world.map);
  const facing = world.map.gates.find(gate => gate.territory === site)!.facingDegrees * Math.PI / 180, normal = { x: Math.sin(facing), z: Math.cos(facing) };
  const at = (across: number) => ({ x: centre.x + normal.x * across + normal.z * along, z: centre.z + normal.z * across - normal.x * along });
  const soldiers = world.units.filter(unit => unit.kind === 'footman'), a = soldiers[0], b = soldiers.find(unit => world.players[unit.team].alliance !== world.players[a.team].alliance)!;
  Object.assign(a, at(-4)); Object.assign(b, at(4));
  world.units = world.units.filter(unit => unit === a || unit === b || unit.kind === 'gate');
  assert.notEqual(gateSide(site, a, world.map) > 0, gateSide(site, b, world.map) > 0);
  return { world, inside: a, outside: b };
}

test('across a shut Gate neither soldier has an enemy to fight; with the Gate open both have', () => {
  const { world, inside, outside } = acrossTheGateLine(0);
  world.gates[0].open = false;
  assert.equal(enemyOnThisSide(world, inside), false); assert.equal(enemyOnThisSide(world, outside), false);
  world.gates[0].open = true;
  assert.equal(enemyOnThisSide(world, inside), true); assert.equal(enemyOnThisSide(world, outside), true);
});

test('a gate wall stands between them although the Gate is open', () => {
  const { world, inside, outside } = acrossTheGateLine(9);
  world.gates[0].open = true;
  assert.equal(wallBetween(world, inside, outside), true);
  assert.equal(enemyOnThisSide(world, inside), false);
});

test('one enemy on the soldier\'s own side and the idle limit holds', () => {
  const { world, inside, outside } = acrossTheGateLine(0);
  world.gates[0].open = false;
  world.units.push({ ...outside, id: 999999, x: inside.x + 1, z: inside.z });
  assert.equal(enemyOnThisSide(world, inside), true);
});
