import assert from 'node:assert/strict';
import test from 'node:test';
import * as config from '../src/game/config';

function containsNumber(value: unknown): boolean {
  if (typeof value === 'number') return true;
  if (Array.isArray(value)) return value.some(containsNumber);
  if (value !== null && typeof value === 'object') {
    return Object.values(value).some(containsNumber);
  }
  return false;
}

test('config exposes gameplay numbers only through MAP', () => {
  const numericExports = Object.entries(config)
    .filter(([name, value]) => name !== 'MAP' && containsNumber(value))
    .map(([name]) => name);

  assert.deepEqual(numericExports, []);
});
