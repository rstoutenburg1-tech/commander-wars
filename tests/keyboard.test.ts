import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/game/world';
import { command } from '../src/game/commands';
import { setSelectionFormation, selectedRegiments } from '../src/game/formations';

test('quick formation change preserves an existing attack order and target', () => {
  const w = createWorld(), troops = w.units.filter(u => u.team === 0 && u.kind === 'footman'), ids = new Set(troops.map(u => u.id));
  const boss = w.units.find(u => u.kind === 'boss')!, r = w.regiments.find(r => r.team === 0 && r.index === 0)!;
  command(w, ids, 'attack', boss, boss.id); const goal = { ...r.goal }, anchor = { ...r.anchor }, cohesion = r.cohesion;
  setSelectionFormation(w, ids, 'wall');
  assert.equal(r.formation, 'wall'); assert.equal(r.movement, 'attack'); assert.deepEqual(r.goal, goal); assert.deepEqual(r.anchor, anchor); assert.equal(r.cohesion, cohesion);
  assert.ok(troops.every(u => u.target === boss.id && u.order === 'attack'));
  assert.equal(w.regiments.find(r => r.team === 1 && r.index === 0)!.formation, 'line');
});
test('formation shortcuts affect selected regiments together and support empty groups', () => {
  const w = createWorld(); assert.equal(w.regiments.filter(r => r.team === 0).length, 9);
  const troops = w.units.filter(u => u.team === 0 && u.kind === 'footman');
  troops[0].regiment = 8;
  const r1 = w.regiments.find(r => r.team === 0 && r.index === 0)!, r9 = w.regiments.find(r => r.team === 0 && r.index === 8)!;
  setSelectionFormation(w, new Set(troops.map(u => u.id)), 'wedge'); assert.equal(r1.formation, 'wedge'); assert.equal(r9.formation, 'wedge');
  const empty = w.regiments.find(r => r.team === 0 && r.index === 4)!;
  setSelectionFormation(w, new Set(), 'wall', 4); assert.equal(empty.formation, 'wall');
  const hero = w.units.find(u => u.team === 0 && u.kind === 'hero')!;
  assert.deepEqual(selectedRegiments(w, new Set([hero.id])), []);
  setSelectionFormation(w, new Set([hero.id]), 'line'); assert.equal(r9.formation, 'wedge');
  w.winner = 0; setSelectionFormation(w, new Set(), 'line', 4); assert.equal(empty.formation, 'wall');
});
