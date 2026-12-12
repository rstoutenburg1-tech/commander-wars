import assert from 'node:assert/strict';
import test from 'node:test';
import { TEAM_BEASTS, TEAM_HEXES } from '../src/view/team-palette';

test('view team palette matches the approved cloth colours and heraldic beasts', () => {
  assert.deepEqual(TEAM_HEXES, ['#3FA9F5', '#D7263D', '#F2B630', '#8E3FD9']);
  assert.deepEqual(TEAM_BEASTS, ['hawk', 'wolf', 'lion', 'stag']);
});
