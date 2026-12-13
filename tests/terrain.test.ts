import assert from 'node:assert/strict';
import test from 'node:test';
import { command, createWorld, defaultSettings, projectWalkable, route, step, walkable, walkableOnMap } from '../src/game/core';
import { cloneMap, MAPS, registerMap, terrainBlocksAt, terrainHeightAt, terrainKindAt, type MapTerrain } from '../src/game/maps';

// Default Map, lane 0 runs (-96, 96) -> (0, 0). The river crosses it between the Keep and the arena,
// along z = x + 120, six wide. Near (Keep) side: z - x > 120. Far (arena) side: z - x < 120.
const RIVER = { path: [{ x: -80, z: 40 }, { x: -40, z: 80 }], width: 6 };
const FORD = { path: [{ x: -60, z: 72 }, { x: -48, z: 60 }], width: 6 };
const NEAR = { x: -70, z: 70 }, FAR = { x: -45, z: 45 };
const side = (p: { x: number; z: number }) => p.z - p.x - 120;

function riverMap(terrain: Partial<MapTerrain>) {
  const map = cloneMap(MAPS.default);
  map.terrain = { cell: 2, deepWater: [RIVER], ...terrain };
  return map;
}
// Registered Maps are validated (#84): the river must not sit on the Gate, and a river without a ford
// would cut Territory 0 off from the arena, so `detour` adds a lane that goes round the river's end.
function withMap(name: string, terrain: Partial<MapTerrain>, body: (world: ReturnType<typeof createWorld>) => void, detour = false) {
  const map = riverMap(terrain);
  map.gates[0] = { ...map.gates[0], x: -66, z: 66 };
  if (detour) map.lanes.push({ territory: 0, from: { x: -96, z: 96 }, to: { x: -96, z: 10 }, width: 24 }, { territory: 0, from: { x: -96, z: 10 }, to: { x: -40, z: 10 }, width: 24 });
  const off = registerMap(name, map);
  try { body(createWorld({ ...defaultSettings(), map: name })); } finally { off(); }
}
function walkOrder(world: ReturnType<typeof createWorld>, target: { x: number; z: number }) {
  world.aiEnabled = false;
  const unit = world.units.find(u => u.team === 0 && u.kind === 'footman')!;
  Object.assign(unit, NEAR);
  world.units = [unit];
  command(world, new Set([unit.id]), 'move', target, undefined, [], 0);
  const visited: { x: number; z: number }[] = [];
  for (let i = 0; i < 1500; i++) { step(world, 0.05); visited.push({ x: unit.x, z: unit.z }); }
  return { unit, visited };
}

test('a unit crosses a river only at the ford and never stands in deep water', () => {
  withMap('terrain-ford', { fords: [FORD] }, world => {
    assert.equal(terrainKindAt(world.map, -60, 60), 'deepWater');
    assert.equal(terrainKindAt(world.map, -54, 66), 'ford');
    const { unit, visited } = walkOrder(world, FAR);
    for (const p of visited) assert.equal(terrainBlocksAt(world.map, p.x, p.z), false, `unit in blocked Terrain at ${p.x}, ${p.z}`);
    assert.ok(Math.hypot(unit.x - FAR.x, unit.z - FAR.z) < 8 && side(unit) < -4, `unit stopped at ${unit.x}, ${unit.z}`);
    assert.ok(visited.some(p => side(p) > 0) && visited.some(p => side(p) < -4));
  });
});

test('without the ford the unit never crosses the river and only reaches the far side by the detour', () => {
  withMap('terrain-no-ford', {}, world => {
    assert.equal(walkable({ x: -60, z: 60 }, world.map, world.structures, world.units), false);
    const { visited } = walkOrder(world, FAR);
    for (const p of visited) assert.equal(terrainBlocksAt(world.map, p.x, p.z), false);
    const crossing = visited.find(p => side(p) <= 0);
    assert.ok(crossing && crossing.x < -83, `unit first crossed at ${crossing?.x}, ${crossing?.z}, not by the detour`);
  }, true);
});

test('routes and projection respect Terrain', () => {
  const map = riverMap({ fords: [FORD] }), none = riverMap({});
  const path = route(NEAR, FAR, map, [], []);
  assert.ok(path.length >= 2);
  assert.ok(path.some(p => Math.abs(p.x + 54) < 8 && Math.abs(p.z - 66) < 8), 'route goes through the ford');
  for (const p of path) assert.equal(walkable(p, map, [], []), true);
  const projected = projectWalkable({ x: -60, z: 60 }, none, [], []);
  assert.equal(terrainBlocksAt(none, projected.x, projected.z), false);
  assert.equal(walkableOnMap(projected, none), true);
});

test('a bridge over deep water is walkable and a cliff blocks', () => {
  const map = riverMap({ bridges: [FORD], cliffs: [{ polygon: [{ x: -100, z: 90 }, { x: -90, z: 90 }, { x: -90, z: 100 }, { x: -100, z: 100 }] }] });
  assert.equal(terrainKindAt(map, -54, 66), 'bridge');
  assert.equal(walkableOnMap({ x: -54, z: 66 }, map), true);
  assert.equal(walkableOnMap({ x: -60, z: 60 }, map), false);
  assert.equal(terrainKindAt(map, -95, 95), 'cliff');
  assert.equal(walkableOnMap({ x: -95, z: 95 }, map), false);
  assert.equal(walkableOnMap({ x: -65, z: 63 }, map), true);
});

test('a crossing wins over a cliff and bridges win over fords', () => {
  const cliff = { polygon: [{ x: -62, z: 58 }, { x: -50, z: 58 }, { x: -50, z: 74 }, { x: -62, z: 74 }] };
  const map = riverMap({ cliffs: [cliff], fords: [FORD], bridges: [{ path: [{ x: -56, z: 64 }, { x: -54, z: 66 }], width: 2 }] });
  assert.equal(terrainKindAt(map, -54, 66), 'bridge');
  assert.equal(terrainKindAt(map, -60, 72), 'ford');
});

test('terrainHeightAt interpolates the height field and is 0 without Terrain', () => {
  const map = cloneMap(MAPS.default);
  assert.equal(terrainHeightAt(map, 10, 10), 0);
  const half = map.size.half, cell = 50, columns = 2 * half / cell, samples = columns + 1;
  const heights: number[] = [];
  for (let j = 0; j < samples; j++) for (let i = 0; i < samples; i++) heights.push(i * 10 + j * 100);
  map.terrain = { cell, heights };
  assert.equal(terrainHeightAt(map, -half, -half), 0);
  assert.equal(terrainHeightAt(map, -half + cell, -half), 10);
  assert.equal(terrainHeightAt(map, -half + cell, -half + 2 * cell), 210);
  assert.equal(terrainHeightAt(map, -half + cell / 2, -half + cell / 2), 55);
  assert.equal(terrainHeightAt(map, 9999, 9999), 50 + 500);
  assert.equal(terrainKindAt(map, 0, 0), 'open');
  assert.equal(riverMap({}).terrain!.heights, undefined);
  assert.equal(terrainHeightAt(riverMap({}), 5, 5), 0);
});

test('the default Map carries no Terrain and its walkability is unchanged', () => {
  assert.equal(MAPS.default.terrain, undefined);
  assert.equal(terrainKindAt(MAPS.default, -60, 60), 'open');
  assert.equal(walkableOnMap({ x: -60, z: 60 }, MAPS.default), true);
});
