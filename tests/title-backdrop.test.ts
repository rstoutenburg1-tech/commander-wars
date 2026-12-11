import assert from 'node:assert/strict';
import test from 'node:test';
import { chooseTitleBackdrop, titleBackdropOrbitAngle, transitionBackdropLifecycle } from '../src/ui/title-backdrop-state';
import { orbitCameraPosition } from '../src/view/camera-orbit';

test('title backdrop orbit returns to its starting angle once per period', () => {
  assert.equal(titleBackdropOrbitAngle(0, 60, 0.06), 0);
  assert.ok(Math.abs(titleBackdropOrbitAngle(15, 60, 0.06) - 0.06) < 1e-12);
  assert.ok(Math.abs(titleBackdropOrbitAngle(30, 60, 0.06)) < 1e-12);
  assert.ok(Math.abs(titleBackdropOrbitAngle(45, 60, 0.06) + 0.06) < 1e-12);
  assert.ok(Math.abs(titleBackdropOrbitAngle(60, 60, 0.06)) < 1e-12);
});

test('orbit camera position follows the expected arc while keeping its target fixed', () => {
  const camera = (elapsed: number) => orbitCameraPosition({ x: 10, y: 2, z: -4 }, 12, Math.PI / 3, titleBackdropOrbitAngle(elapsed, 60, Math.PI / 6));
  const start = camera(0), quarter = camera(15), half = camera(30), threeQuarter = camera(45), full = camera(60);
  assert.ok(Math.abs(start.x - 10) < 1e-12);
  assert.ok(Math.abs(start.y - 12.392304845413264) < 1e-12);
  assert.ok(Math.abs(start.z - 2) < 1e-12);
  assert.ok(quarter.x > start.x);
  assert.equal(quarter.y, start.y);
  assert.ok(quarter.z < start.z);
  assert.ok(Math.abs(half.x - start.x) < 1e-12);
  assert.ok(Math.abs(half.z - start.z) < 1e-12);
  assert.ok(threeQuarter.x < start.x);
  assert.ok(threeQuarter.z < start.z);
  assert.ok(Math.abs(full.x - start.x) < 1e-12);
  assert.ok(Math.abs(full.z - start.z) < 1e-12);
});

test('title backdrop lifecycle pauses, resumes and disposes idempotently', () => {
  let state = 'idle' as const;
  state = transitionBackdropLifecycle(state, 'start');
  assert.equal(state, 'running');
  state = transitionBackdropLifecycle(state, 'pause');
  assert.equal(state, 'paused');
  state = transitionBackdropLifecycle(state, 'resume');
  assert.equal(state, 'running');
  state = transitionBackdropLifecycle(state, 'dispose');
  assert.equal(state, 'disposed');
  assert.equal(transitionBackdropLifecycle(state, 'start'), 'disposed');
  assert.equal(transitionBackdropLifecycle(state, 'dispose'), 'disposed');
});

test('title backdrop uses WebGL only when the renderer and model assets are available', () => {
  assert.equal(chooseTitleBackdrop(true, true), 'live');
  assert.equal(chooseTitleBackdrop(false, true), 'image');
  assert.equal(chooseTitleBackdrop(true, false), 'image');
  assert.equal(chooseTitleBackdrop(false, false), 'image');
});
