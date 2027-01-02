import assert from 'node:assert/strict';
import test from 'node:test';
import { exportMap, NAVIGATION_CELL_SIZE, walkable, walkableOnMap } from '../src/game/core';
import { cloneMap, MAPS, mapWithObstacles, registerMap, terrainHeightAt, terrainKindAt, TERRAIN_KINDS, type MapDefinition, type Obstacle, type ObstacleFile } from '../src/game/maps';

function terrainMap() {
  const map = cloneMap(MAPS.default);
  map.fortifications = undefined;
  const heights: number[] = [], columns = Math.ceil(map.size.half * 2 / 2);
  for (let j = 0; j <= columns; j++) for (let i = 0; i <= columns; i++) heights.push(Math.round(Math.sin(i / 7) * Math.cos(j / 5) * 40) / 10);
  map.gates[0] = { ...map.gates[0], x: -105, z: 105 };
  map.terrain = {
    cell: 2, heights,
    deepWater: [{ path: [{ x: -80, z: 40 }, { x: -40, z: 80 }], width: 6 }],
    fords: [{ path: [{ x: -60, z: 72 }, { x: -48, z: 60 }], width: 10 }],
    bridges: [{ path: [{ x: -76, z: 56 }, { x: -64, z: 44 }], width: 4 }],
    cliffs: [{ polygon: [{ x: 20, z: 90 }, { x: 30, z: 90 }, { x: 30, z: 100 }, { x: 20, z: 100 }] }],
  };
  return map;
}

function check(name: string) {
  const data = exportMap(name), map = MAPS[name];
  const { grid, walkableGround, walkableAtStart, kinds, heights } = data.terrain;
  assert.equal(grid.walkCell, NAVIGATION_CELL_SIZE);
  assert.equal(walkableGround.length, grid.walkRows);
  assert.equal(walkableAtStart.length, grid.walkRows);
  let groundOnly = 0;
  for (let r = 0; r < grid.walkRows; r++) {
    assert.equal(walkableGround[r].length, grid.walkColumns);
    assert.equal(walkableAtStart[r].length, grid.walkColumns);
    for (let c = 0; c < grid.walkColumns; c++) {
      const p = { x: grid.origin.x + (c + 0.5) * grid.walkCell, z: grid.origin.z + (r + 0.5) * grid.walkCell };
      assert.equal(walkableGround[r][c] === '1', walkable(p, map, [], []), `ground ${c},${r}`);
      assert.equal(walkableAtStart[r][c] === '1', walkableOnMap(p, map), `start ${c},${r}`);
      if (walkableGround[r][c] !== walkableAtStart[r][c]) groundOnly++;
    }
  }
  assert.ok(groundOnly > 0, 'Structure footprints differ from Terrain/geometry grid');
  assert.equal(kinds.length, grid.terrainRows);
  for (let r = 0; r < grid.terrainRows; r++) for (let c = 0; c < grid.terrainColumns; c++) {
    const x = grid.origin.x + (c + 0.5) * grid.terrainCell, z = grid.origin.z + (r + 0.5) * grid.terrainCell;
    assert.equal(TERRAIN_KINDS[Number(kinds[r][c])], terrainKindAt(map, x, z));
  }
  const stride = grid.terrainColumns + 1;
  for (let j = 0; j <= grid.terrainRows; j += 9) for (let i = 0; i <= grid.terrainColumns; i += 9) {
    const x = grid.origin.x + i * grid.terrainCell, z = grid.origin.z + j * grid.terrainCell;
    const h = heights.mode === 'flat' ? 0 : heights.values[j * stride + i];
    assert.equal(h, terrainHeightAt(map, Math.min(x, -grid.origin.x), Math.min(z, -grid.origin.z)) + 0);
  }
  assert.deepEqual(JSON.parse(JSON.stringify(data)), data);
  assert.equal(JSON.stringify(exportMap(name)), JSON.stringify(data));
  assert.deepEqual(data.map, JSON.parse(JSON.stringify(map)));
  assert.equal(data.name, name);
  assert.equal(data.formatVersion, 1);
  return data;
}

test('default Map export agrees with the game walkability query', () => {
  const data = check('default');
  assert.equal(data.terrain.heights.mode, 'samples');
  assert.equal(data.terrain.grid.extent, 625);
  assert.equal(data.terrain.grid.walkColumns, 625);
  assert.equal(data.terrain.heights.values.length, (data.terrain.grid.terrainColumns + 1) * (data.terrain.grid.terrainRows + 1));
  const used = new Set(data.terrain.kinds.join(''));
  for (const k of ['0', '1', '2', '3']) assert.ok(used.has(k), `kind ${k} present`);
  assert.equal(used.has('4'), false, 'the default Map has no bridge cells (#141)');
  assert.equal(data.atmosphere.biome, 'temperate');
});

test('Map with river, ford, bridge, cliff and heights exports cell for cell', () => {
  const off = registerMap('export-terrain', terrainMap());
  try {
    const data = check('export-terrain');
    assert.equal(data.terrain.heights.mode, 'samples');
    const used = new Set(data.terrain.kinds.join(''));
    for (const k of ['1', '2', '3', '4']) assert.ok(used.has(k), `kind ${k} present`);
  } finally { off(); }
});

test('unknown Map name throws', () => assert.throws(() => exportMap('nope-missing')));

/** A small Map, 80 m across, with Structure footprints and a Gate wall: small enough to bake point by point. */
function smallMap(): MapDefinition {
  const map = cloneMap(MAPS.default), territory = map.territories[0];
  return {
    ...map, terrain: undefined, size: { half: 40 }, arena: { x: 0, z: 0, half: 36 }, lanes: [], gates: [], ravines: [[{ x: 20, z: -30 }, { x: 26, z: -30 }, { x: 23, z: -10 }]],
    fortifications: [{ territory: 0, baseWall: [], baseTowers: [], gateWall: [[{ x: -30, z: 20 }, { x: -6, z: 26 }]] }],
    territories: [{ ...territory, base: { x: -20, z: -20, half: 12 }, structures: [{ structure: 'barracks', x: -20, z: -20 }, { structure: 'quarry', x: 12, z: 14 }] }],
  };
}

test('the walk grids of an export with obstacles are those of the point by point bake (#215)', () => {
  const obstacles: Obstacle[] = Array.from({ length: 120 }, (_, i) => {
    const x = (i * 37 % 71) - 35 + (i % 5) * 0.17, z = (i * 53 % 67) - 33 + (i % 3) * 0.31, tier = i % 7 === 0 ? { territory: 0, minTier: 2 } : {};
    return i % 2 ? { id: `o${i}`, shape: 'circle', x, z, r: 0.3 + (i % 4) * 0.35, ...tier } : { id: `o${i}`, shape: 'box', x, z, hx: 0.4 + (i % 3) * 0.6, hz: 0.25, yaw: i * 0.4, ...tier };
  });
  const file: ObstacleFile = { version: 1, map: 'export-small', obstacles };
  MAPS['export-small'] = smallMap();
  try {
    const { grid, walkableGround, walkableAtStart } = exportMap('export-small', file).terrain;
    // The reference: every point asked on its own, as the export did before.
    const ground = mapWithObstacles(MAPS['export-small'], file), start = mapWithObstacles(MAPS['export-small'], file, () => 1);
    const rows = (test: (p: { x: number; z: number }) => boolean) => Array.from({ length: grid.walkRows }, (_, r) =>
      Array.from({ length: grid.walkColumns }, (_, c) => test({ x: grid.origin.x + (c + 0.5) * grid.walkCell, z: grid.origin.z + (r + 0.5) * grid.walkCell }) ? '1' : '0').join(''));
    assert.deepEqual(walkableGround, rows(p => walkable(p, ground, [], [])));
    assert.deepEqual(walkableAtStart, rows(p => walkableOnMap(p, start)));
    assert.notDeepEqual(walkableGround, walkableAtStart, 'footprints and the tiered obstacles tell the two apart');
  } finally { delete MAPS['export-small']; }
});

test('the solid shapes of an export, with the Terrain kinds, answer its walkable ground (Unreal soak, #226)', () => {
  const file = exportMap('default'), { grid, kinds, solid, walkableGround } = file.terrain;
  const blockedKind = new Set(['cliff', 'deepWater'].map(kind => TERRAIN_KINDS.indexOf(kind as typeof TERRAIN_KINDS[number])));
  assert.ok(solid.polygons.length && solid.squares.length === 5 && solid.lanes.length, 'the default Map has all three');
  const inside = (p: { x: number; z: number }, polygon: { x: number; z: number }[]) => polygon.reduce((odd, a, i) => {
    const b = polygon[(i + polygon.length - 1) % polygon.length];
    return (a.z > p.z) !== (b.z > p.z) && p.x < (b.x - a.x) * (p.z - a.z) / (b.z - a.z) + a.x ? !odd : odd;
  }, false);
  const onLane = (p: { x: number; z: number }) => solid.lanes.some(({ from, to, width }) => {
    const dx = to.x - from.x, dz = to.z - from.z, t = Math.max(0, Math.min(1, ((p.x - from.x) * dx + (p.z - from.z) * dz) / (dx * dx + dz * dz)));
    return Math.hypot(p.x - from.x - dx * t, p.z - from.z - dz * t) <= width / 2;
  });
  let compared = 0, wrong = 0;
  for (let r = 0; r < grid.walkRows; r += 3) for (let c = 0; c < grid.walkColumns; c += 3) {
    const p = { x: grid.origin.x + (c + 0.5) * grid.walkCell, z: grid.origin.z + (r + 0.5) * grid.walkCell };
    const ground = (solid.squares.some(s => Math.abs(p.x - s.x) <= s.half && Math.abs(p.z - s.z) <= s.half) || onLane(p)) && !solid.polygons.some(polygon => inside(p, polygon))
      && !blockedKind.has(TERRAIN_KINDS.indexOf(terrainKindAt(MAPS.default, p.x, p.z)));
    compared++;
    if (ground !== (walkableGround[r][c] === '1')) wrong++;
  }
  assert.ok(kinds.length && compared > 10_000);
  assert.equal(wrong, 0, `${wrong} of ${compared} cells differ`);
});
