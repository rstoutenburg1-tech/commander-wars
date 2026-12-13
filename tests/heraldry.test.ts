import assert from 'node:assert/strict';
import test from 'node:test';
import { BONE_TRIM, TEAM_BEASTS, TEAM_HEXES, type TeamIndex } from '../src/view/team-palette';
import { beastEmblemPaths, flattenSvgPath, rasterizeEmblem, type HeraldicBeast } from '../src/view/heraldry';

function meanAbsoluteDifference(a: Float32Array, b: Float32Array) {
  return a.reduce((sum, value, index) => sum + Math.abs(value - b[index]), 0) / a.length;
}

function intersectionOverUnion(a: Float32Array, b: Float32Array) {
  let intersection = 0, union = 0;
  for (let i = 0; i < a.length; i++) {
    const inA = a[i] >= 0.5, inB = b[i] >= 0.5;
    if (inA && inB) intersection++;
    if (inA || inB) union++;
  }
  return union ? intersection / union : 1;
}

function srgbChannelToLinear(value: number) {
  const encoded = value / 255;
  return encoded <= 0.04045 ? encoded / 12.92 : ((encoded + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string) {
  const [red, green, blue] = hex.match(/[\da-f]{2}/gi)!.map(value => parseInt(value, 16));
  return 0.2126 * srgbChannelToLinear(red) + 0.7152 * srgbChannelToLinear(green) + 0.0722 * srgbChannelToLinear(blue);
}

function compositeLuminance(beast: HeraldicBeast, team: TeamIndex, variant: 'full' | 'minimap') {
  const coverage = rasterizeEmblem(beast, 16, variant), cloth = TEAM_HEXES[team];
  const boneRgb = BONE_TRIM.match(/[\da-f]{2}/gi)!.map(value => parseInt(value, 16));
  const clothRgb = cloth.match(/[\da-f]{2}/gi)!.map(value => parseInt(value, 16));
  return Float32Array.from(coverage, amount => luminance(`#${boneRgb.map((bone, index) => Math.round(clothRgb[index] * (1 - amount) + bone * amount).toString(16).padStart(2, '0')).join('')}`));
}

test('SVG flattener handles repeated coordinates, Bezier curves, and closed outlines', () => {
  assert.deepEqual(flattenSvgPath('M0 0 10 0 10 10 Z'), [[{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 0 }]]);
  const cubic = flattenSvgPath('M0 0 C0 10 10 10 10 0', 2);
  assert.equal(cubic[0].length, 3);
  assert.deepEqual(cubic[0][1], { x: 5, y: 7.5 });
  const repeatedCurves = flattenSvgPath('M0 0 C0 10 10 10 10 0 12 -2 14 -2 16 0 Q18 4 20 0 22 -4 24 0', 1);
  assert.deepEqual(repeatedCurves[0].slice(1), [{ x: 10, y: 0 }, { x: 16, y: 0 }, { x: 20, y: 0 }, { x: 24, y: 0 }]);
  const quadratic = flattenSvgPath('M0 0 Q5 10 10 0 L0 0 Z', 2);
  assert.equal(quadratic[0].length, 4);
  assert.deepEqual(quadratic[0][1], { x: 5, y: 5 });
});

test('the four beasts are distinct at 16 px in both full and minimap silhouettes', () => {
  for (const variant of ['full', 'minimap'] as const) {
    const coverages = TEAM_BEASTS.map(beast => rasterizeEmblem(beast, 16, variant));
    for (const [index, coverage] of coverages.entries()) {
      const area = coverage.reduce((sum, value) => sum + value, 0) / coverage.length;
      assert.ok(area >= 0.2 && area <= 0.75, `${TEAM_BEASTS[index]} ${variant} area=${area}`);
    }
    for (let a = 0; a < coverages.length; a++) for (let b = a + 1; b < coverages.length; b++) {
      const difference = meanAbsoluteDifference(coverages[a], coverages[b]);
      const iou = intersectionOverUnion(coverages[a], coverages[b]);
      assert.ok(difference >= 0.12, `${TEAM_BEASTS[a]}/${TEAM_BEASTS[b]} ${variant} mean difference=${difference}`);
      assert.ok(iou <= 0.7, `${TEAM_BEASTS[a]}/${TEAM_BEASTS[b]} ${variant} IoU=${iou}`);
    }
  }
});

test('bone beasts on each team cloth remain distinct in grayscale', () => {
  for (const variant of ['full', 'minimap'] as const) {
    const composites = TEAM_BEASTS.map((beast, team) => compositeLuminance(beast, team as TeamIndex, variant));
    for (let a = 0; a < composites.length; a++) for (let b = a + 1; b < composites.length; b++) {
      const difference = meanAbsoluteDifference(composites[a], composites[b]);
      assert.ok(difference >= 0.08, `${TEAM_BEASTS[a]}/${TEAM_BEASTS[b]} ${variant} composite mean difference=${difference}`);
    }
  }
});

test('each beast has a compact minimap silhouette', () => {
  for (const beast of TEAM_BEASTS) {
    const polygon = beastEmblemPaths(beast).minimap;
    assert.ok(polygon.length > 0, `${beast} has minimap points`);
    assert.ok(polygon.length <= 20, `${beast} uses at most 20 minimap points`);
  }
});
