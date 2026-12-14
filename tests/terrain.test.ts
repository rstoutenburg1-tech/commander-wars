import assert from 'node:assert/strict';
import test from 'node:test';
import { command, createWorld, defaultSettings, projectWalkable, route, step, walkable, walkableOnMap } from '../src/game/core';
import { cloneMap, MAPS, registerMap, terrainBlocksAt, terrainHeightAt, terrainKindAt, type MapTerrain } from '../src/game/maps';

// Default Map, lane 0 runs (-240, 240) -> (0, 0). The test river replaces the Map's own Terrain and crosses
// that lane between the Keep and the arena, along z = x + 300, 15 wide. Near (Keep) side: z - x > 300.
// Far (arena) side: z - x < 300.
const RIVER = { path: [{ x: -200, z: 100 }, { x: -100, z: 200 }], width: 15 };
const FORD = { path: [{ x: -150, z: 180 }, { x: -120, z: 150 }], width: 15 };
const NEAR = { x: -175, z: 175 }, FAR = { x: -112.5, z: 112.5 };
const side = (p: { x: number; z: number }) => p.z - p.x - 300;

function riverMap(terrain: Partial<MapTerrain>) {
  const map = cloneMap(MAPS.default);
  map.terrain = { cell: 2, deepWater: [RIVER], ...terrain };
  map.fortifications = undefined;
  return map;
}
// Registered Maps are validated (#84): the river must not sit on the Gate, and a river without a ford
// would cut Territory 0 off from the arena, so `detour` adds a lane that goes round the river's end.
function withMap(name: string, terrain: Partial<MapTerrain>, body: (world: ReturnType<typeof createWorld>) => void, detour = false) {
  const map = riverMap(terrain);
  map.gates[0] = { ...map.gates[0], x: -165, z: 165 };
  if (detour) map.lanes.push({ territory: 0, from: { x: -200, z: 200 }, to: { x: -250, z: 70 }, width: 60 }, { territory: 0, from: { x: -250, z: 70 }, to: { x: -60, z: 60 }, width: 60 });
  const off = registerMap(name, map);
  try { body(createWorld({ ...defaultSettings(), map: name })); } finally { off(); }
}
function walkOrder(world: ReturnType<typeof createWorld>, target: { x: number; z: number }, ticks = 3000) {
  world.aiEnabled = false;
  const unit = world.units.find(u => u.team === 0 && u.kind === 'footman')!;
  Object.assign(unit, NEAR);
  world.units = [unit];
  command(world, new Set([unit.id]), 'move', target, undefined, [], 0);
  const visited: { x: number; z: number }[] = [];
  for (let i = 0; i < ticks; i++) { step(world, 0.05); visited.push({ x: unit.x, z: unit.z }); }
  return { unit, visited };
}

test('a unit crosses a river only at the ford and never stands in deep water', () => {
  withMap('terrain-ford', { fords: [FORD] }, world => {
    assert.equal(terrainKindAt(world.map, -150, 150), 'deepWater');
    assert.equal(terrainKindAt(world.map, -135, 165), 'ford');
    const { unit, visited } = walkOrder(world, FAR);
    for (const p of visited) assert.equal(terrainBlocksAt(world.map, p.x, p.z), false, `unit in blocked Terrain at ${p.x}, ${p.z}`);
    assert.ok(Math.hypot(unit.x - FAR.x, unit.z - FAR.z) < 20 && side(unit) < -10, `unit stopped at ${unit.x}, ${unit.z}`);
    assert.ok(visited.some(p => side(p) > 0) && visited.some(p => side(p) < -10));
  });
});

test('without the ford the unit never crosses the river and only reaches the far side by the detour', () => {
  withMap('terrain-no-ford', {}, world => {
    assert.equal(walkable({ x: -150, z: 150 }, world.map, world.structures, world.units), false);
    const { visited } = walkOrder(world, FAR, 4500);
    for (const p of visited) assert.equal(terrainBlocksAt(world.map, p.x, p.z), false);
    const crossing = visited.find(p => side(p) <= 0);
    assert.ok(crossing && crossing.x < -203, `unit first crossed at ${crossing?.x}, ${crossing?.z}, not by the detour`);
  }, true);
});

test('routes and projection respect Terrain', () => {
  const map = riverMap({ fords: [FORD] }), none = riverMap({});
  const path = route(NEAR, FAR, map, [], []);
  assert.ok(path.length >= 2);
  assert.ok(path.some(p => Math.abs(p.x + 135) < 20 && Math.abs(p.z - 165) < 20), 'route goes through the ford');
  for (const p of path) assert.equal(walkable(p, map, [], []), true);
  const projected = projectWalkable({ x: -150, z: 150 }, none, [], []);
  assert.equal(terrainBlocksAt(none, projected.x, projected.z), false);
  assert.equal(walkableOnMap(projected, none), true);
});

test('a bridge over deep water is walkable and a cliff blocks', () => {
  const map = riverMap({ bridges: [FORD], cliffs: [{ polygon: [{ x: -250, z: 225 }, { x: -225, z: 225 }, { x: -225, z: 250 }, { x: -250, z: 250 }] }] });
  assert.equal(terrainKindAt(map, -135, 165), 'bridge');
  assert.equal(walkableOnMap({ x: -135, z: 165 }, map), true);
  assert.equal(walkableOnMap({ x: -150, z: 150 }, map), false);
  assert.equal(terrainKindAt(map, -237.5, 237.5), 'cliff');
  assert.equal(walkableOnMap({ x: -237.5, z: 237.5 }, map), false);
  assert.equal(walkableOnMap({ x: -162, z: 157 }, map), true);
});

test('a crossing wins over a cliff and bridges win over fords', () => {
  const cliff = { polygon: [{ x: -155, z: 145 }, { x: -125, z: 145 }, { x: -125, z: 185 }, { x: -155, z: 185 }] };
  const map = riverMap({ cliffs: [cliff], fords: [FORD], bridges: [{ path: [{ x: -140, z: 160 }, { x: -135, z: 165 }], width: 5 }] });
  assert.equal(terrainKindAt(map, -135, 165), 'bridge');
  assert.equal(terrainKindAt(map, -150, 180), 'ford');
});

test('terrainHeightAt interpolates the height field and is 0 without Terrain', () => {
  const map = cloneMap(MAPS.default);
  map.terrain = undefined;
  assert.equal(terrainHeightAt(map, 10, 10), 0);
  const half = map.size.half, cell = 125, columns = 2 * half / cell, samples = columns + 1;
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

test('the default Map carries Terrain: a ring river with a ford and bridges on each lane, and cliffs beside the lane', () => {
  const map = MAPS.default;
  assert.ok(map.terrain);
  // Lane 3 runs along the diagonal of the (+, +) corner; the river crosses it 196 m from the centre.
  assert.equal(terrainKindAt(map, 138.6, 138.6), 'ford');
  assert.equal(terrainKindAt(map, 149.7, 125.6), 'deepWater', 'water between the ford and the bridge');
  assert.equal(terrainKindAt(map, 153.4, 121.2), 'bridge');
  assert.equal(terrainKindAt(map, 130.8, 95.5), 'cliff');
  assert.equal(terrainBlocksAt(map, 149.7, 125.6), true);
  assert.equal(walkableOnMap({ x: 138.6, z: 138.6 }, map), true, 'the ford is walkable');
  assert.equal(walkableOnMap({ x: 149.7, z: 125.6 }, map), false);
  assert.equal(walkableOnMap({ x: 0, z: 0 }, map), true);
});
