import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorld, exportMap, routeOnMap, type Point } from '../src/game/core';
import { MAPS, terrainBlocksAt, terrainGrid, validateMap } from '../src/game/maps';

// #141: the default Map has no bridges; every lane crosses its river by the ford alone.
const map = MAPS.default;
const KINDS = ['open', 'cliff', 'deepWater', 'ford', 'bridge'];

test('the default Map has no bridges, in the Map, the grid or the export, and still validates', () => {
  assert.deepEqual(map.terrain!.bridges, []);
  assert.equal(map.terrain!.crossings!.some(c => c.kind === 'bridge'), false);
  assert.equal(map.terrain!.crossings!.filter(c => c.kind === 'ford').length, 4, 'one ford per lane');
  const grid = terrainGrid(map)!;
  assert.equal(grid.kinds.some(code => KINDS[code] === 'bridge'), false, 'no bridge cells');
  const exported = exportMap('default').map as { terrain: { bridges?: unknown[]; crossings: { kind: string }[] } };
  assert.deepEqual(exported.terrain.bridges ?? [], []);
  assert.equal(exported.terrain.crossings.some(c => c.kind === 'bridge'), false);
  assert.deepEqual(validateMap(map), []);
});

test('every pair of Keeps is still connected for the largest unit, by the ford', () => {
  const world = createWorld(), radius = Math.max(...Object.values(world.balance.stats).map(stat => stat.radius).filter(r => r <= 1.5));
  const wide = (p: Point) => [[0, 0], [radius, 0], [-radius, 0], [0, radius], [0, -radius]].every(([dx, dz]) => !terrainBlocksAt(map, p.x + dx, p.z + dz));
  for (const a of map.territories) for (const b of map.territories) {
    if (a === b) continue;
    const route = routeOnMap(a.base, b.base, map);
    assert.ok(route.length > 0, `Territory ${a.site} reaches ${b.site}`);
    let at: Point = a.base;
    for (const next of route) {
      const steps = Math.max(1, Math.ceil(Math.hypot(next.x - at.x, next.z - at.z)));
      for (let i = 0; i <= steps; i++) {
        const p = { x: at.x + (next.x - at.x) * i / steps, z: at.z + (next.z - at.z) * i / steps };
        assert.ok(wide(p), `Territory ${a.site} to ${b.site}: a unit of radius ${radius} is blocked at (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`);
      }
      at = next;
    }
    assert.ok(Math.hypot(at.x - b.base.x, at.z - b.base.z) < 10, `route ends at the Keep of Territory ${b.site}`);
  }
});
