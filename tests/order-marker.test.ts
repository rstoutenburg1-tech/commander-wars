import test from 'node:test';
import assert from 'node:assert/strict';
import { planOrderRequest } from '../src/game/core';
import { advanceOrderMarkerState, createOrderMarkerState, orderMarkerColor, orderMarkerShape, orderMarkerVisual, ORDER_MARKER_COLORS, ORDER_MARKER_DURATION, ORDER_MARKER_LIFT, ORDER_TARGET_FLASH_DURATION, recordOrderCommand, targetFlashIntensity } from '../src/view/order-marker';

test('one accepted command creates one Order Marker at its click point', () => {
  const clickPoint = { x: 24, z: -18 };
  const plan = planOrderRequest({
    order: 'move', clickPoint, groups: [
      { ids: [1], center: { x: -5, z: 0 } },
      { ids: [2], center: { x: 5, z: 0 } },
      { ids: [3], center: { x: 15, z: 0 } },
    ], ids: [1, 2, 3], regiments: [],
  });

  const state = recordOrderCommand(createOrderMarkerState(), plan.marker, true);

  assert.equal(state.markers.length, 1);
  assert.deepEqual(state.markers[0].point, clickPoint);
});

test('move and retreat use the brass ring while attack orders use the red target', () => {
  assert.ok(ORDER_MARKER_LIFT > 0.28);
  assert.equal(orderMarkerColor('move'), '#ffe38d');
  assert.equal(orderMarkerColor('retreat'), '#ffe38d');
  assert.equal(orderMarkerColor('attack'), '#f9786c');
  assert.equal(orderMarkerColor('advance'), '#f9786c');
  assert.equal(ORDER_MARKER_COLORS.move, '#ffe38d');
  assert.equal(ORDER_MARKER_COLORS.attack, '#f9786c');
  assert.equal(ORDER_MARKER_COLORS.targetFlash, '#ffe38d');
  assert.equal(orderMarkerShape('move'), 'ring');
  assert.equal(orderMarkerShape('retreat'), 'ring');
  assert.equal(orderMarkerShape('attack'), 'target');
  assert.equal(orderMarkerShape('advance'), 'target');
  assert.equal(orderMarkerVisual({ id: 1, order: 'move', point: { x: 0, z: 0 }, age: 0 }).shape, 'ring');
  assert.equal(orderMarkerVisual({ id: 2, order: 'attack', point: { x: 0, z: 0 }, age: 0 }).shape, 'target');

  const brass = ORDER_MARKER_COLORS.move.match(/[\da-f]{2}/gi)!.map(value => Number.parseInt(value, 16));
  const error = ORDER_MARKER_COLORS.attack.match(/[\da-f]{2}/gi)!.map(value => Number.parseInt(value, 16));
  const colorDistance = Math.hypot(...brass.map((channel, index) => channel - error[index]));
  assert.ok(colorDistance > 100, `expected distinct colors, got RGB distance ${colorDistance}`);
});

test('Order Markers shrink with ease-out and fade late over 0.6 seconds, then expire', () => {
  let state = recordOrderCommand(createOrderMarkerState(), { order: 'move', point: { x: 4, z: -7 } }, true);
  const start = orderMarkerVisual(state.markers[0]);

  state = advanceOrderMarkerState(state, ORDER_MARKER_DURATION * 0.25);
  const early = orderMarkerVisual(state.markers[0]);

  assert.equal(start.progress, 0);
  assert.equal(early.progress, 0.25);
  assert.ok(start.scale - early.scale > (start.scale - 0.9) * 0.25);
  assert.equal(early.opacity, 1);

  state = advanceOrderMarkerState(state, ORDER_MARKER_DURATION * 0.5);
  const fading = orderMarkerVisual(state.markers[0]);
  assert.ok(fading.opacity > 0 && fading.opacity < 1);
  assert.equal(orderMarkerVisual({ ...state.markers[0], age: ORDER_MARKER_DURATION }).opacity, 0);

  state = advanceOrderMarkerState(state, ORDER_MARKER_DURATION * 0.251);
  assert.equal(state.markers.length, 0);
});

test('an accepted targeted attack flashes its target briefly', () => {
  let state = recordOrderCommand(createOrderMarkerState(), { order: 'attack', point: { x: 2, z: 3 }, targetId: 77 }, true);

  assert.equal(targetFlashIntensity(state, 77), 1);
  state = advanceOrderMarkerState(state, ORDER_TARGET_FLASH_DURATION / 2);
  assert.ok(targetFlashIntensity(state, 77) > 0 && targetFlashIntensity(state, 77) < 1);
  state = advanceOrderMarkerState(state, ORDER_TARGET_FLASH_DURATION / 2);
  assert.equal(targetFlashIntensity(state, 77), 0);
  assert.equal(state.targetFlashes.length, 0);

  const untargeted = recordOrderCommand(createOrderMarkerState(), { order: 'attack', point: { x: 2, z: 3 } }, true);
  assert.equal(targetFlashIntensity(untargeted, 77), 0);
});
