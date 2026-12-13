import assert from 'node:assert/strict';
import test from 'node:test';
import { computeTitleBannerLayout, titleBannerClothColor, titleBannerIdentity } from '../src/view/title-art';
import { beastEmblemPaths, beastEmblemSvg } from '../src/view/heraldry';

function hueDegrees(hex: string) {
  const values = hex.match(/[\da-f]{2}/gi)!.map(value => parseInt(value, 16) / 255);
  const [red, green, blue] = values;
  const max = Math.max(red, green, blue), min = Math.min(red, green, blue), delta = max - min;
  if (delta === 0) return 0;
  const hue = max === red ? ((green - blue) / delta) % 6 : max === green ? (blue - red) / delta + 2 : (red - green) / delta + 4;
  return (hue * 60 + 360) % 360;
}

test('title banners keep each named team paired with its approved beast and cloth colour', () => {
  assert.deepEqual([0, 1, 2, 3].map(titleBannerIdentity), [
    { beast: 'hawk', color: '#3FA9F5' },
    { beast: 'wolf', color: '#D7263D' },
    { beast: 'lion', color: '#F2B630' },
    { beast: 'stag', color: '#8E3FD9' },
  ]);
});

test('invalid team indices fall back to Azure heraldry', () => {
  assert.deepEqual(titleBannerIdentity(-1), { beast: 'hawk', color: '#3FA9F5' });
  assert.deepEqual(titleBannerIdentity(8), { beast: 'hawk', color: '#3FA9F5' });
});

test('banner cloth keeps each team hue after the title scene grade', () => {
  for (let team = 0; team < 4; team++) {
    const expected = hueDegrees(titleBannerIdentity(team).color);
    const rendered = hueDegrees(titleBannerClothColor(team));
    const distance = Math.abs(((rendered - expected + 540) % 360) - 180);
    assert.ok(distance <= 15, `${titleBannerIdentity(team).beast} banner hue drifted ${distance.toFixed(1)}°`);
  }
});

test('title banners fit to the right of the menu panel at all supported viewport sizes', () => {
  for (const viewport of [
    { width: 1366, height: 768, panelRight: 510 },
    { width: 1920, height: 1080, panelRight: 560 },
    { width: 2560, height: 1440, panelRight: 700 },
  ]) {
    const layout = computeTitleBannerLayout(viewport.width, viewport.height, viewport.panelRight);
    assert.equal(layout.length, 4);
    assert.ok(layout[0].left >= viewport.panelRight, `${viewport.width}: first banner starts right of panel`);
    assert.ok(layout[3].right <= viewport.width, `${viewport.width}: last banner stays on screen`);
    assert.ok(layout.every((banner, index) => index === 0 || layout[index - 1].right <= banner.left), `${viewport.width}: banners do not overlap`);
    assert.ok(layout.every(banner => banner.scale > 0 && banner.scale <= 1));
  }
});

test('the same distinct heraldic paths power banner canvases and lobby SVG emblems', () => {
  const beasts = ['hawk', 'wolf', 'lion', 'stag'] as const;
  const silhouettes = beasts.map(beast => beastEmblemPaths(beast).silhouette);
  assert.equal(new Set(silhouettes).size, beasts.length);
  for (const beast of beasts) {
    const drawing = beastEmblemPaths(beast);
    const svg = beastEmblemSvg(beast);
    assert.ok(drawing.silhouette.length > 100, `${beast} has a full silhouette path`);
    assert.ok(drawing.details.length > 0, `${beast} has face or feather detail`);
    assert.ok(svg.includes(drawing.silhouette), `${beast} lobby SVG uses the shared silhouette`);
    assert.ok(drawing.details.every(detail => svg.includes(detail)), `${beast} lobby SVG uses the shared detail paths`);
  }
});
