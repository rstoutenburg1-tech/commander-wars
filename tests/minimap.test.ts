import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorld } from '../src/game/core';
import { Minimap } from '../src/ui/minimap';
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
    arc(x: number, y: number, radius: number, start: number, end: number) { calls.push(['arc', x, y, radius, start, end]); },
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

test('default Map minimap uses the art-bible palette for terrain', () => {
  const world = createWorld(); world.units = [];
  assert.deepEqual(drawMinimap(world), [
      ['fillRect', '#5C6448', 0, 0, 160, 160],
      ['fillRect', '#6B6150', 48, 48, 64, 64],
      ['fillRect', '#6B6150', 1.92, 124.80000000000001, 33.28, 33.28],
      ['fillRect', '#6B6150', 1.92, 1.92, 33.28, 33.28],
      ['fillRect', '#6B6150', 124.80000000000001, 1.92, 33.28, 33.28],
      ['fillRect', '#6B6150', 124.80000000000001, 124.80000000000001, 33.28, 33.28],
      ['beginPath'], ['moveTo', 20, 20], ['lineTo', 140, 140], ['moveTo', 140, 20], ['lineTo', 20, 140], ['stroke', '#9C8466', 7],
      ['beginPath'], ['arc', 80, 80, 12.8, 0, Math.PI * 2], ['fill', '#9AA3AD'], ['stroke', '#FF7A1F', 1.5],
      ['beginPath'], ['arc', 58.239999999999995, 72.32000000000001, 6.4, 0, Math.PI * 2], ['fill', '#C9A24A'], ['stroke', '#2B2F34', 1],
      ['beginPath'], ['closePath'], ['stroke', '#E8E2D4', 1.5],
  ]);
});

test('minimap draws dead Units still present in world state', () => {
  const world = createWorld(), dead = world.units.find(unit => unit.team === 0 && unit.kind === 'base')!;
  dead.hp = 0;
  const half = world.map.size.half, x = (dead.x / half + 1) * 80, z = (dead.z / half + 1) * 80;
  assert.ok(drawMinimap(world).some(call => call[0] === 'fillRect' && call[1] === teamHex(dead.team)
    && Math.abs(Number(call[2]) - (x - 4)) < 1e-10 && Math.abs(Number(call[3]) - (z - 4)) < 1e-10 && call[4] === 8 && call[5] === 8));
});
