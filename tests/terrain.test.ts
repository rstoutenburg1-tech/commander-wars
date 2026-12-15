import assert from 'node:assert/strict';
import test from 'node:test';
import { command, createWorld, defaultSettings, projectWalkable, route, step, walkable, walkableOnMap } from '../src/game/core';
import { cloneMap, MAPS, registerMap, terrainBlocksAt, terrainHeightAt, terrainKindAt, type MapTerrain } from '../src/game/maps';

// Default Map, lane 0 runs (-240, 240) -> (0, 0). The test river replaces the Map's own Terrain and crosses
// that lane between the Keep and the arena, along z = x + 257 (centred on (-128.5, 128.5)), 15 wide and clear of the
// Gate (validateMap keeps water 30 m from Gates and base walls). Near (Keep) side: z - x > 257. Far (arena) side: z - x < 257.
const RIVER = { path: [{ x: -170, z: 87 }, { x: -87, z: 170 }], width: 15 };
// A river that stops 12 m short of the lane's far edge, so units walk round its end.
const SHORT_RIVER = { path: [{ x: -185.1, z: 71.9 }, { x: -121.4, z: 135.6 }], width: 15 };
const FORD = { path: [{ x: -135, z: 135 }, { x: -122, z: 122 }], width: 15 };
const MIDDLE = { x: -128.5, z: 128.5 }, WATER = { x: -116.5, z: 140.5 };
const NEAR = { x: -175, z: 175 }, FAR = { x: -112.5, z: 112.5 };
const side = (p: { x: number; z: number }) => p.z - p.x - 257;

function riverMap(terrain: Partial<MapTerrain>) {
  const map = cloneMap(MAPS.default);
  map.terrain = { cell: 2, deepWater: [RIVER], ...terrain };
  map.fortifications = undefined;
  return map;
}
// Registered Maps are validated (#84, #120): the river must not sit on the Gate, and a river across the lane needs a ford.
function withMap(name: string, terrain: Partial<MapTerrain>, body: (world: ReturnType<typeof createWorld>) => void) {
  const map = riverMap(terrain);
  map.gates[0] = { ...map.gates[0], x: -165, z: 165 };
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
    assert.equal(terrainKindAt(world.map, WATER.x, WATER.z), 'deepWater');
    assert.equal(terrainKindAt(world.map, MIDDLE.x, MIDDLE.z), 'ford');
    const { unit, visited } = walkOrder(world, FAR);
    for (const p of visited) assert.equal(terrainBlocksAt(world.map, p.x, p.z), false, `unit in blocked Terrain at ${p.x}, ${p.z}`);
    assert.ok(Math.hypot(unit.x - FAR.x, unit.z - FAR.z) < 20 && side(unit) < -10, `unit stopped at ${unit.x}, ${unit.z}`);
    assert.ok(visited.some(p => side(p) > 0) && visited.some(p => side(p) < -10));
  });
});

test('without a ford the unit never wades the river and reaches the far side only round its end', () => {
  withMap('terrain-short-river', { deepWater: [SHORT_RIVER] }, world => {
    assert.equal(walkable(WATER, world.map, world.structures, world.units), true, 'the lane is open beside the river\'s end');
    assert.equal(walkable({ x: -140, z: 117 }, world.map, world.structures, world.units), false);
    const { visited } = walkOrder(world, FAR, 4500);
    for (const p of visited) assert.equal(terrainBlocksAt(world.map, p.x, p.z), false);
    const crossing = visited.find(p => side(p) <= 0);
    assert.ok(crossing && (crossing.x - MIDDLE.x + crossing.z - MIDDLE.z) / Math.SQRT2 > 12, `unit first crossed at ${crossing?.x}, ${crossing?.z}, not round the river's end`);
  });
});

test('routes and projection respect Terrain', () => {
  const map = riverMap({ fords: [FORD] }), none = riverMap({});
  const path = route(NEAR, FAR, map, [], []);
  assert.ok(path.length >= 1);
  // The lane runs straight through the ford, so the route is one straight leg that wades only the ford.
  let forded = false, at = NEAR;
  for (const p of path) {
    for (let k = 0; k <= 100; k++) {
      const x = at.x + (p.x - at.x) * k / 100, z = at.z + (p.z - at.z) * k / 100;
      assert.equal(terrainBlocksAt(map, x, z), false, `route wades deep water at ${x}, ${z}`);
      if (terrainKindAt(map, x, z) === 'ford') forded = true;
    }
    at = p;
  }
  assert.ok(forded, 'route goes through the ford');
  for (const p of path) assert.equal(walkable(p, map, [], []), true);
  const projected = projectWalkable(MIDDLE, none, [], []);
  assert.equal(terrainBlocksAt(none, projected.x, projected.z), false);
  assert.equal(walkableOnMap(projected, none), true);
});

test('a bridge over deep water is walkable and a cliff blocks', () => {
  const map = riverMap({ bridges: [FORD], cliffs: [{ polygon: [{ x: -250, z: 225 }, { x: -225, z: 225 }, { x: -225, z: 250 }, { x: -250, z: 250 }] }] });
  assert.equal(terrainKindAt(map, MIDDLE.x, MIDDLE.z), 'bridge');
  assert.equal(walkableOnMap(MIDDLE, map), true);
  assert.equal(walkableOnMap(WATER, map), false);
  assert.equal(terrainKindAt(map, -237.5, 237.5), 'cliff');
  assert.equal(walkableOnMap({ x: -237.5, z: 237.5 }, map), false);
  assert.equal(walkableOnMap({ x: -162, z: 157 }, map), true);
});

test('a crossing wins over a cliff and bridges win over fords', () => {
  const cliff = { polygon: [{ x: -140, z: 118 }, { x: -117, z: 118 }, { x: -117, z: 140 }, { x: -140, z: 140 }] };
  const map = riverMap({ cliffs: [cliff], fords: [FORD], bridges: [{ path: [{ x: -131, z: 131 }, { x: -126, z: 126 }], width: 5 }] });
  assert.equal(terrainKindAt(map, MIDDLE.x, MIDDLE.z), 'bridge');
  assert.equal(terrainKindAt(map, -120, 120), 'ford');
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

test('the default Map carries Terrain: a river loop with feeder streams, a ford and two bridges on each lane, and cliffs beside the lane', () => {
  const map = MAPS.default;
  assert.ok(map.terrain);
  // Lane 3 runs along the diagonal of the (+, +) corner; the river loop crosses it 133 m from the centre, far from the Gate (217 m).
  assert.equal(terrainKindAt(map, 94.05, 94.05), 'ford');
  assert.equal(terrainKindAt(map, 103.9, 84.1), 'deepWater', 'water between the ford and the bridge');
  const bridge = map.terrain.crossings!.find(c => c.kind === 'bridge' && c.territory === 3)!;
  assert.equal(terrainKindAt(map, (bridge.start.x + bridge.end.x) / 2, (bridge.start.z + bridge.end.z) / 2), 'bridge');
  assert.equal(terrainKindAt(map, 147.1, 107.5), 'cliff');
  assert.equal(terrainBlocksAt(map, 103.9, 84.1), true);
  assert.equal(walkableOnMap({ x: 94.05, z: 94.05 }, map), true, 'the ford is walkable');
  assert.equal(walkableOnMap({ x: 103.9, z: 84.1 }, map), false);
  assert.equal(walkableOnMap({ x: 0, z: 0 }, map), true);
});
