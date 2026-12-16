import assert from 'node:assert/strict';
import test from 'node:test';
import { exportMap, NAVIGATION_CELL_SIZE, walkable, walkableOnMap } from '../src/game/core';
import { cloneMap, MAPS, registerMap, terrainHeightAt, terrainKindAt, TERRAIN_KINDS } from '../src/game/maps';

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
