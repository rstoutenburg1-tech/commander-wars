import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorld } from '../src/game/core';
import { insideMinimapDisc, Minimap } from '../src/ui/minimap';
import { teamHex } from '../src/view/team-palette';

function drawMinimap(world: ReturnType<typeof createWorld>) {
  const calls: unknown[][] = [];
  const context = {
    fillStyle: '', strokeStyle: '', lineWidth: 1,
    fillRect(x: number, y: number, width: number, height: number) { calls.push(['fillRect', this.fillStyle, x, y, width, height]); },
    beginPath() { calls.push(['beginPath']); },
    moveTo(x: number, y: number) { calls.push(['moveTo', x, y]); },
    lineTo(x: number, y: number) { calls.push(['lineTo', x, y]); },
    stroke() { calls.push(['stroke', this.strokeStyle, this.lineWidth]); },
    arc(x: number, y: number, radius: number, start: number, end: number) { calls.push(['arc', this.fillStyle, x, y, radius, start, end]); },
    fill() { calls.push(['fill', this.fillStyle]); },
    closePath() { calls.push(['closePath']); },
    strokeRect(x: number, y: number, width: number, height: number) { calls.push(['strokeRect', this.strokeStyle, this.lineWidth, x, y, width, height]); },
  };
  const canvas = {
    width: 0, height: 0,
    setAttribute() {}, addEventListener() {}, setPointerCapture() {},
    getContext() { return context; }, getBoundingClientRect() { return { left: 0, top: 0, width: 160, height: 160 }; },
  };
  const originalDocument = globalThis.document;
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => canvas } });
  try {
    const view = { center() {}, footprint: () => [] };
    new Minimap({ append() {} } as never, world, view as never).update();
    return calls;
  } finally {
    Object.defineProperty(globalThis, 'document', { configurable: true, value: originalDocument });
  }
}

test('insideMinimapDisc preserves interior points and clamps corner points along their bearing', () => {
  assert.deepEqual(insideMinimapDisc(100, 80, 8), { x: 100, y: 80 });
  const corner = insideMinimapDisc(160, 160, 8);
  assert.ok(Math.abs(Math.hypot(corner.x - 80, corner.y - 80) - 70) < 1e-10);
  assert.ok(Math.abs((corner.x - 80) - (corner.y - 80)) < 1e-10, 'corner keeps its 45 degree bearing');
});

test('default Map minimap uses the art-bible palette for terrain', () => {
  const world = createWorld(); world.units = []; world.structures = [];
  assert.deepEqual(drawMinimap(world), [
      ['fillRect', '#5C6448', 0, 0, 160, 160],
      ['fillRect', '#6B6150', 48, 48, 64, 64],
      ['fillRect', '#6B6150', 1.92, 124.80000000000001, 33.28, 33.28],
      ['fillRect', '#6B6150', 1.92, 1.92, 33.28, 33.28],
      ['fillRect', '#6B6150', 124.80000000000001, 1.92, 33.28, 33.28],
      ['fillRect', '#6B6150', 124.80000000000001, 124.80000000000001, 33.28, 33.28],
      ['beginPath'], ['moveTo', 20, 20], ['lineTo', 140, 140], ['moveTo', 140, 20], ['lineTo', 20, 140], ['stroke', '#9C8466', 7],
      ['beginPath'], ['arc', '#9AA3AD', 80, 80, 12.8, 0, Math.PI * 2], ['fill', '#9AA3AD'], ['stroke', '#FF7A1F', 1.5],
      ['beginPath'], ['arc', '#C9A24A', 58.239999999999995, 72.32000000000001, 6.4, 0, Math.PI * 2], ['fill', '#C9A24A'], ['stroke', '#2B2F34', 1],
      ['beginPath'], ['closePath'], ['stroke', '#E8E2D4', 1.5],
  ]);
});

test('minimap draws dead Keeps still present in world state as crests', () => {
  const world = createWorld(), dead = world.units.find(unit => unit.team === 0 && unit.kind === 'base')!;
  dead.hp = 0;
  const half = world.map.size.half, mappedX = (dead.x / half + 1) * 80, mappedY = (dead.z / half + 1) * 80;
  const { x, y } = insideMinimapDisc(mappedX, mappedY, 8);
  assert.ok(drawMinimap(world).some(call => call[0] === 'arc' && call[1] === teamHex(dead.team)
    && Math.abs(Number(call[2]) - x) < 1e-10 && Math.abs(Number(call[3]) - y) < 1e-10 && call[4] === 8));
});

test('minimap draws Keeps as team-colour crests with dark outlines and bone beasts', () => {
  const world = createWorld(), keeps = world.units.filter(unit => unit.kind === 'base');
  assert.equal(keeps.length, 4, 'default Map has four Keeps');
  world.units = keeps; world.structures = [];
  const calls = drawMinimap(world);
  for (const keep of keeps) {
    const x = (keep.x / world.map.size.half + 1) * 80, y = (keep.z / world.map.size.half + 1) * 80;
    const center = insideMinimapDisc(x, y, 8);
    const crest = calls.find(call => call[0] === 'arc' && call[1] === teamHex(keep.team)
      && Math.abs(Number(call[2]) - center.x) < 1e-9 && Math.abs(Number(call[3]) - center.y) < 1e-9 && call[4] === 8);
    assert.ok(crest, `Keep ${keep.team} has a 16 px team-colour crest`);
    assert.ok(Math.hypot(Number(crest[2]) - 80, Number(crest[3]) - 80) + 8 <= 80 + 1e-9,
      `Keep ${keep.team} crest disc lies inside the minimap frame`);
  }
  const keep = keeps[0]!;
  const x = (keep.x / world.map.size.half + 1) * 80, z = (keep.z / world.map.size.half + 1) * 80;
  assert.ok(calls.some(call => call[0] === 'stroke' && call[1] === '#2B2F34' && call[2] === 1), 'crest has a dark outline');
  assert.ok(calls.some(call => call[0] === 'fill' && call[1] === '#E8E2D4'), 'crest has a bone beast silhouette');
  assert.ok(!calls.some(call => call[0] === 'fillRect' && call[1] === teamHex(keep.team)
    && Math.abs(Number(call[2]) - (x - 4)) < 1e-10 && Math.abs(Number(call[3]) - (z - 4)) < 1e-10), 'Keep is not a square');
});

test('minimap draws owned built Structures as small crests and skips level-zero sites', () => {
  const world = createWorld(); world.units = [];
  const half = world.map.size.half, xWorld = 45, zWorld = -32;
  const built = { id: 101, x: xWorld, z: zWorld, team: 2, site: 0, siteIndex: 0, structure: 'barracks', level: 1 } as const;
  const unbuilt = { ...built, id: 102, x: -42, z: 31, level: 0 } as const;
  world.structures = [built, unbuilt] as unknown as typeof world.structures;
  const calls = drawMinimap(world), x = (xWorld / half + 1) * 80, z = (zWorld / half + 1) * 80;
  assert.ok(calls.some(call => call[0] === 'arc' && call[1] === teamHex(2) && Math.abs(Number(call[2]) - x) < 1e-9 && Math.abs(Number(call[3]) - z) < 1e-9 && call[4] === 5), 'built Structure has a 10 px team crest');
  assert.ok(calls.some(call => call[0] === 'stroke' && call[1] === '#2B2F34' && call[2] === 1), 'Structure crest has a dark outline');
  assert.ok(calls.some(call => call[0] === 'fill' && call[1] === '#E8E2D4'), 'Structure crest has a bone beast silhouette');
  const unbuiltX = (-42 / half + 1) * 80, unbuiltZ = (31 / half + 1) * 80;
  assert.ok(!calls.some(call => call[0] === 'arc' && Math.abs(Number(call[2]) - unbuiltX) < 1e-9 && Math.abs(Number(call[3]) - unbuiltZ) < 1e-9 && call[4] === 5), 'level-zero site is not shown as built');
});
