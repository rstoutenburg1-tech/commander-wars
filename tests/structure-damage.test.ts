import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { screenShakeOffset, structureDamageStage, structureRubbleLayout, type ScreenShakeEvent } from '../src/view/structure-damage';
import { StructureEffects } from '../src/view/structure-effects';

test('structure damage follows the HP bands in the art bible', () => {
  assert.equal(structureDamageStage(1), 'intact');
  assert.equal(structureDamageStage(0.67), 'intact');
  assert.equal(structureDamageStage(0.66), 'damaged');
  assert.equal(structureDamageStage(0.34), 'damaged');
  assert.equal(structureDamageStage(0.33), 'critical');
  assert.equal(structureDamageStage(0.01), 'critical');
  assert.equal(structureDamageStage(0), 'destroyed');
});

test('structure damage clamps out-of-range and non-finite HP fractions', () => {
  assert.equal(structureDamageStage(1.5), 'intact');
  assert.equal(structureDamageStage(-0.2), 'destroyed');
  assert.equal(structureDamageStage(Number.NaN), 'intact');
});

test('screen shake begins at its event amplitude and decays smoothly to zero', () => {
  const event: ScreenShakeEvent = { amplitude: 0.15, duration: 0.25, startedAt: 4 };
  const magnitude = (offset: { x: number; z: number }) => Math.hypot(offset.x, offset.z);
  assert.ok(Math.abs(magnitude(screenShakeOffset([event], 4)) - 0.15) < 1e-9);
  const half = magnitude(screenShakeOffset([event], 4.125));
  assert.ok(half > 0 && half < 0.15);
  assert.deepEqual(screenShakeOffset([event], 4.25), { x: 0, z: 0 });
});

test('overlapping screen shakes never exceed the largest active envelope', () => {
  const events: ScreenShakeEvent[] = [
    { amplitude: 0.15, duration: 0.25, startedAt: 8 },
    { amplitude: 0.3, duration: 0.6, startedAt: 8 },
  ];
  const offset = screenShakeOffset(events, 8.18);
  assert.ok(Math.hypot(offset.x, offset.z) <= 0.3 + 1e-9);
  assert.deepEqual(screenShakeOffset(events, 8.61), { x: 0, z: 0 });
});

test('Keep rubble forms a broad stone mound within its footprint', () => {
  const footprint = 10;
  const mound = structureRubbleLayout(footprint, 'mound');
  const width = Math.max(...mound.map(piece => piece.x + piece.scaleX)) - Math.min(...mound.map(piece => piece.x - piece.scaleX));
  const height = Math.max(...mound.map(piece => piece.y + piece.scaleY));
  assert.ok(width >= footprint * 0.75 && width <= footprint, `mound covers ${width} of its ${footprint}-unit footprint`);
  assert.ok(height >= 1.5 && height <= 2.5, `mound peaks at ${height} units`);
});

test('Gate rubble spans the opening while its highest stone stays below 0.3 units', () => {
  const spanWidth = 26;
  const span = structureRubbleLayout(spanWidth, 'span');
  const width = Math.max(...span.map(piece => piece.x + piece.scaleX)) - Math.min(...span.map(piece => piece.x - piece.scaleX));
  const maxTop = Math.max(...span.map(piece => piece.y + piece.scaleY));
  assert.ok(width >= spanWidth, `rubble spans ${width} across the ${spanWidth}-unit opening`);
  assert.ok(maxTop < 0.3, `rubble top is ${maxTop} units`);
});

test('a restored structure removes its collapse dust and persistent rubble', () => {
  const effects = new StructureEffects(new THREE.Scene());
  try {
    effects.startCollapse({ id: 17, x: 0, z: 0, height: 8, footprintWidth: 10, baseY: 0.24, startedAt: 0, duration: 1,
      spanDrop: true, spanAxisX: 1, spanAxisZ: 0 });
    effects.update([], 1, new THREE.PerspectiveCamera());
    assert.equal(effects.rubbleSiteCount, 1);
    effects.removeStructure(17);
    effects.update([], 1.1, new THREE.PerspectiveCamera());
    assert.equal(effects.rubbleSiteCount, 0);
  } finally {
    effects.dispose();
  }
});

