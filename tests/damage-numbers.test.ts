import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceDamageNumbers, createDamageNumberState, damageNumberOpacity, damageNumberProgress, damageNumberRise, observeDamage, setDamageNumbersEnabled } from '../src/view/damage-numbers';

test('HP drops create rounded damage numbers while healing creates none', () => {
  const state = createDamageNumberState(true);
  observeDamage(state, 12, 100, 4, -3, 3, 'friendly', true, 0);
  observeDamage(state, 12, 93.4, 4, -3, 3, 'friendly', true, 0.01);
  observeDamage(state, 12, 98, 4, -3, 3, 'friendly', true, 0.02);
  advanceDamageNumbers(state, 0.17);

  assert.equal(state.numbers.length, 1);
  assert.equal(state.numbers[0].amount, 7);
  assert.equal(state.numbers[0].unitId, 12);
  assert.equal(state.numbers[0].color, '#9df06c');
});

test('small HP drops from one unit within 0.15 seconds are combined into one integer', () => {
  const state = createDamageNumberState(true);
  observeDamage(state, 8, 100, 0, 0, 3, 'enemy', true, 0);
  observeDamage(state, 8, 99.6, 0, 0, 3, 'enemy', true, 0.01);
  observeDamage(state, 8, 99.2, 0, 0, 3, 'enemy', true, 0.1);
  observeDamage(state, 8, 98.4, 0, 0, 3, 'enemy', true, 0.15);
  advanceDamageNumbers(state, 0.17);

  assert.equal(state.numbers.length, 1);
  assert.equal(state.numbers[0].amount, 2);
  assert.equal(state.numbers[0].color, '#ff8f70');

  observeDamage(state, 8, 97.4, 0, 0, 3, 'enemy', true, 0.2);
  advanceDamageNumbers(state, 0.36);
  assert.deepEqual(state.numbers.map(number => number.amount), [2, 1]);
});

test('damage numbers rise and fade for 0.9 seconds before expiring', () => {
  const state = createDamageNumberState(true);
  observeDamage(state, 3, 40, 0, 0, 3, 'friendly', true, 1);
  observeDamage(state, 3, 30, 0, 0, 3, 'friendly', true, 1.01);
  advanceDamageNumbers(state, 1.17);

  assert.equal(state.numbers.length, 1);
  assert.equal(state.numbers[0].createdAt, 1.17);
  assert.equal(damageNumberProgress(0), 0);
  assert.equal(damageNumberRise(0), 0);
  assert.equal(damageNumberOpacity(0), 1);
  assert.equal(damageNumberProgress(0.45), 0.5);
  assert.equal(damageNumberRise(0.45), 17);
  assert.equal(damageNumberOpacity(0.45), 0.5);
  assert.equal(damageNumberOpacity(1), 0);

  advanceDamageNumbers(state, 2.08);
  assert.equal(state.numbers.length, 0);
});

test('at most 40 active numbers remain, with the oldest dropped first', () => {
  const state = createDamageNumberState(true);
  for (let id = 1; id <= 45; id++) {
    observeDamage(state, id, 100, id, 0, 3, 'enemy', true, 0);
    observeDamage(state, id, 90, id, 0, 3, 'enemy', true, 0.01);
  }
  assert.equal(state.pending.length, 40);
  advanceDamageNumbers(state, 0.17);

  assert.equal(state.numbers.length, 40);
  assert.equal(state.numbers[0].unitId, 6);
  assert.equal(state.numbers.at(-1)?.unitId, 45);
});

test('numbers stay off by default and hidden-unit damage is discarded', () => {
  const state = createDamageNumberState();
  observeDamage(state, 5, 100, 1, 2, 3, 'friendly', true, 0);
  observeDamage(state, 5, 90, 1, 2, 3, 'friendly', true, 0.01);
  advanceDamageNumbers(state, 0.2);
  assert.equal(state.enabled, false);
  assert.equal(state.numbers.length, 0);

  setDamageNumbersEnabled(state, true);
  observeDamage(state, 5, 90, 1, 2, 3, 'friendly', true, 0.21);
  observeDamage(state, 5, 80, 1, 2, 3, 'friendly', false, 0.22);
  advanceDamageNumbers(state, 0.4);
  assert.equal(state.numbers.length, 0);

  observeDamage(state, 5, 75, 1, 2, 3, 'friendly', true, 0.41);
  advanceDamageNumbers(state, 0.57);
  assert.deepEqual(state.numbers.map(number => number.amount), [5]);

  setDamageNumbersEnabled(state, false);
  assert.equal(state.numbers.length, 0);
});
