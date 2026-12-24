import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/game/core';
import { selectedRegiments } from '../src/game/combat';

test('the selected Regiments are those of the selected soldiers, or the one chosen by number; a hero alone selects none', () => {
  const w = createWorld(); assert.equal(w.regiments.filter(r => r.team === 0).length, 9);
  const troops = w.units.filter(u => u.team === 0 && u.kind === 'footman'), hero = w.units.find(u => u.team === 0 && u.kind === 'hero')!;
  troops[0].regiment = 8;
  assert.deepEqual(selectedRegiments(w, new Set(troops.map(u => u.id))).map(r => r.index).sort(), [0, 8]);
  assert.deepEqual(selectedRegiments(w, new Set(), 4).map(r => r.index), [4]);
  assert.deepEqual(selectedRegiments(w, new Set([hero.id])), []);
});
