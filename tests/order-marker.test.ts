import test from 'node:test';
import assert from 'node:assert/strict';
import { planOrderRequest } from '../src/game/core';
import { advanceOrderMarkerState, createOrderMarkerState, orderMarkerColor, orderMarkerVisual, ORDER_MARKER_COLORS, recordOrderCommand, targetFlashIntensity } from '../src/view/order-marker';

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

test('move is green while attack and attack-move are red', () => {
  assert.equal(orderMarkerColor('move'), '#c8ff7a');
  assert.equal(orderMarkerColor('attack'), '#ff9a6a');
  assert.equal(orderMarkerColor('advance'), '#ff9a6a');
  assert.equal(ORDER_MARKER_COLORS.move, '#c8ff7a');
  assert.equal(ORDER_MARKER_COLORS.attack, '#ff9a6a');
});

test('Order Marker rings shrink and fade over 0.6 seconds, then expire', () => {
  let state = recordOrderCommand(createOrderMarkerState(), { order: 'move', point: { x: 4, z: -7 } }, true);
  const start = orderMarkerVisual(state.markers[0]);

  state = advanceOrderMarkerState(state, 0.3);
  const middle = orderMarkerVisual(state.markers[0]);

  assert.equal(start.progress, 0);
  assert.equal(middle.progress, 0.5);
  assert.ok(middle.scale < start.scale);
  assert.ok(middle.opacity < start.opacity);
  assert.equal(middle.opacity, 0.5);

  state = advanceOrderMarkerState(state, 0.301);
  assert.equal(state.markers.length, 0);
});

test('an accepted targeted attack flashes its target briefly', () => {
  let state = recordOrderCommand(createOrderMarkerState(), { order: 'attack', point: { x: 2, z: 3 }, targetId: 77 }, true);

  assert.equal(targetFlashIntensity(state, 77), 1);
  state = advanceOrderMarkerState(state, 0.2);
  assert.ok(targetFlashIntensity(state, 77) > 0 && targetFlashIntensity(state, 77) < 1);
  state = advanceOrderMarkerState(state, 0.201);
  assert.equal(targetFlashIntensity(state, 77), 0);
  assert.equal(state.targetFlashes.length, 0);

  const untargeted = recordOrderCommand(createOrderMarkerState(), { order: 'attack', point: { x: 2, z: 3 } }, true);
  assert.equal(targetFlashIntensity(untargeted, 77), 0);
});
