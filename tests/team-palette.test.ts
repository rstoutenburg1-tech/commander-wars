import assert from 'node:assert/strict';
import test from 'node:test';
import { TEAMS } from '../src/game/core';
import { BONE_TRIM, INSET_BLACK, NEUTRAL_STEEL, TEAM_BEASTS, TEAM_HEXES, TEAM_PALETTE, teamBeast, teamClothColor, teamHex, relativeLuminance } from '../src/view/team-palette';

test('view team palette matches the approved cloth colours and heraldic beasts', () => {
  assert.deepEqual(TEAM_HEXES, ['#3FA9F5', '#D7263D', '#F2B630', '#8E3FD9']);
  assert.deepEqual(TEAM_BEASTS, ['hawk', 'wolf', 'lion', 'stag']);
  assert.equal(BONE_TRIM, '#E8E2D4');
  assert.equal(INSET_BLACK, '#16181B');
  assert.deepEqual(TEAM_PALETTE, [
    { name: 'Azure', cloth: '#3FA9F5', trim: '#E8E2D4', beast: 'hawk' },
    { name: 'Crimson', cloth: '#D7263D', trim: '#E8E2D4', beast: 'wolf' },
    { name: 'Amber', cloth: '#F2B630', trim: '#E8E2D4', beast: 'lion' },
    { name: 'Violet', cloth: '#8E3FD9', trim: '#E8E2D4', beast: 'stag' },
  ]);
  assert.deepEqual([0, 1, 2, 3].map(teamBeast), TEAM_BEASTS);
  assert.deepEqual([0, 1, 2, 3].map(teamHex), TEAM_HEXES);
  assert.equal(NEUTRAL_STEEL, '#9AA3AD');
  assert.equal(teamClothColor(null), NEUTRAL_STEEL);
  assert.equal(teamClothColor(undefined), NEUTRAL_STEEL);
  assert.equal(teamClothColor(-1), TEAM_HEXES[0]);
  assert.equal(teamClothColor(99), TEAM_HEXES[0]);
});

test('team cloth luminance follows the art bible and preserves grayscale separation', () => {
  const lightness = TEAM_HEXES.map(relativeLuminance);
  const expected = [0.36, 0.16, 0.53, 0.14];
  lightness.forEach((value, index) => assert.ok(Math.abs(value - expected[index]) <= 0.02, `${TEAM_PALETTE[index].name}: ${value}`));
  assert.ok(lightness[2] > lightness[0] && lightness[0] > lightness[1] && lightness[1] > lightness[3]);
  assert.ok(lightness[0] - lightness[3] >= 0.15, 'Azure and Violet are separated');
  assert.ok(lightness[2] - lightness[1] >= 0.15, 'Amber and Crimson are separated');
});

test('gameplay team colours remain unchanged', () => {
  assert.deepEqual(TEAMS.map(team => team.color), ['#55d8db', '#ef6b68', '#e9b75e', '#b596eb']);
});
