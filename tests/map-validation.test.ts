import assert from 'node:assert/strict';
import test from 'node:test';
import { cloneMap, MAPS, registerMap, validateMap, type MapDefinition, type MapTerrain } from '../src/game/maps';

const withTerrain = (terrain: MapTerrain, edit?: (map: MapDefinition) => void) => {
  const map = cloneMap(MAPS.default);
  map.terrain = terrain;
  map.fortifications = undefined;
  edit?.(map);
  return map;
};
const rejects = (map: MapDefinition, pattern: RegExp) => {
  assert.match(validateMap(map).join('\n'), pattern);
  let off: (() => void) | undefined;
  try { off = registerMap('invalid-test-map', map); } catch (error) { assert.match((error as Error).message, pattern); return; }
  off();
  assert.fail('invalid Map was registered');
};
// Lane 0 runs (-240, 240) -> (0, 0), 60 wide; a barrier across it 180 m from the centre (8 m thick, clear of the Gate and the base walls) cuts it.
const BARRIER = { path: [{ x: -152.7, z: 101.8 }, { x: -101.8, z: 152.7 }], width: 8 };

test('the default Map and a Map with a ford crossing the river pass', () => {
  assert.deepEqual(validateMap(MAPS.default), []);
  const ford = { path: [{ x: -124.5, z: 124.5 }, { x: -113, z: 113 }], width: 20 };
  assert.deepEqual(validateMap(withTerrain({ cell: 2, deepWater: [BARRIER], fords: [ford] })), []);
  const off = registerMap('valid-ford-map', withTerrain({ cell: 2, deepWater: [BARRIER], bridges: [ford] }));
  off();
});

test('a base cut off by a river without a crossing is rejected', () => {
  rejects(withTerrain({ cell: 2, deepWater: [BARRIER] }), /Territory 0 base cannot reach the arena: blocked by Terrain/);
});

test('a base cut off by a cliff is rejected', () => {
  rejects(withTerrain({ cell: 2, cliffs: [BARRIER] }), /Territory 0 base cannot reach .*blocked by Terrain/);
});

test('Structure Sites, gates and spawns on blocked Terrain are rejected by name and place', () => {
  const lake = (x: number, z: number) => ({ polygon: [{ x: x - 2, z: z - 2 }, { x: x + 2, z: z - 2 }, { x: x + 2, z: z + 2 }, { x: x - 2, z: z + 2 }] });
  rejects(withTerrain({ cell: 1, deepWater: [lake(-147, 228)] }), /Structure Site 2 of Territory 0 at \(-147, 228\) is on deep water/);
  rejects(withTerrain({ cell: 1, cliffs: [lake(-153.6, 153.6)] }), /Gate of Territory 0 at \(-153.6, 153.6\) is on a cliff/);
  rejects(withTerrain({ cell: 1, cliffs: [lake(-220.8, 220.8)] }), /Hero spawn of Territory 0 at \(-220.8, 220.8\) is on a cliff/);
  rejects(withTerrain({ cell: 1, deepWater: [lake(196.8, -196.8)] }), /Troop spawn of Territory 2 at \(196.8, -196.8\) is on deep water/);
  rejects(withTerrain({ cell: 1, deepWater: [lake(196.8, 196.8)] }), /Regiment anchor of Territory 3 at \(196.8, 196.8\) is on deep water/);
});
