import assert from 'node:assert/strict';
import test from 'node:test';
import { arenaRuinWallPlacements } from '../src/view/cartoon-map.ts';

test('arena ruin walls use six even placements at the specified radius and angle', () => {
  const placements = arenaRuinWallPlacements({ x: 3, z: -4, radius: 20 }, () => false);

  const expectedAngles = [Math.PI / 8, 11 * Math.PI / 24, 19 * Math.PI / 24, 9 * Math.PI / 8, 35 * Math.PI / 24, 43 * Math.PI / 24];
  const expected = [
    { x: 12.56708581, z: 19.09698831 },
    { x: 27.78612154, z: -0.73684519 },
    { x: 18.21903573, z: -23.83383351 },
    { x: -6.56708581, z: -27.09698831 },
    { x: -21.78612154, z: -7.26315481 },
    { x: -12.21903573, z: 15.83383351 },
  ];
  assert.equal(placements.length, 6);
  for (const [index, placement] of placements.entries()) {
    assert.ok(Math.abs(placement.angle - expectedAngles[index]) < 1e-9);
    assert.ok(Math.abs(placement.x - expected[index].x) < 1e-7);
    assert.ok(Math.abs(placement.z - expected[index].z) < 1e-7);
  }
});

test('arena ruin walls skip placements rejected by the near-lane check', () => {
  const placements = arenaRuinWallPlacements({ x: 3, z: -4, radius: 20 }, point => point.x > 20);

  assert.equal(placements.length, 5);
  const expectedAngles = [Math.PI / 8, 19 * Math.PI / 24, 9 * Math.PI / 8, 35 * Math.PI / 24, 43 * Math.PI / 24];
  for (const [index, placement] of placements.entries()) {
    assert.ok(Math.abs(placement.angle - expectedAngles[index]) < 1e-9);
  }
});
