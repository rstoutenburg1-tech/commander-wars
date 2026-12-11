import test from 'node:test';
import assert from 'node:assert/strict';
import { DAMAGE_NUMBERS_KEY, readDamageNumbersPreference, saveDamageNumbersPreference, savedDamageNumbers } from '../src/ui/game-menu';

test('damage-number preference defaults off and persists under a namespaced key', () => {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };

  assert.equal(DAMAGE_NUMBERS_KEY, 'commander-wars.damage-numbers');
  assert.equal(readDamageNumbersPreference(storage), false);
  saveDamageNumbersPreference(true, storage);
  assert.equal(readDamageNumbersPreference(storage), true);
  saveDamageNumbersPreference(false, storage);
  assert.equal(readDamageNumbersPreference(storage), false);
});

test('damage-number preference tolerates unavailable storage', () => {
  const storage = {
    getItem: () => { throw new Error('storage disabled'); },
    setItem: () => { throw new Error('storage disabled'); },
  };

  assert.equal(readDamageNumbersPreference(storage), false);
  assert.doesNotThrow(() => saveDamageNumbersPreference(true, storage));
});

test('menu setting helpers use localStorage when no adapter is supplied', () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });

  try {
    saveDamageNumbersPreference(true);
    assert.equal(savedDamageNumbers(), true);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});
