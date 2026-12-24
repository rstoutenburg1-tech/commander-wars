import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, defaultSettings, applyAction } from '../src/game/core';
import { MAPS } from '../src/game/maps';
const MAP = MAPS.default;

function match() {
  const settings = defaultSettings();
  settings.slots.forEach((s, i) => { s.controller = 'human'; s.alliance = i < 2 ? 0 : 1; });
  const w = createWorld(settings); w.networked = true;
  return w;
}

test('orders from a nonzero seat affect its army and reject another player selection', () => {
  const w = match(), mine = w.units.find(u => u.team === 1 && u.kind === 'hero')!, other = w.units.find(u => u.team === 0 && u.kind === 'hero')!;
  const original = { ...other.goal };
  assert.equal(applyAction(w, 1, { type: 'order', ids: [mine.id], order: 'move', point: { x: -55, z: -65 } }), true);
  assert.deepEqual(mine.goal, { x: -55, z: -65 });
  assert.deepEqual(other.goal, original);
  assert.equal(applyAction(w, 1, { type: 'order', ids: [mine.id, other.id], order: 'move', point: { x: 5, z: 5 } }), false);
  assert.deepEqual(other.goal, original);
});

test('exact targeting rejects allies while allowing enemy units and the neutral boss', () => {
  const w = match(), hero = w.units.find(u => u.team === 1 && u.kind === 'hero')!;
  const ally = w.units.find(u => u.team === 0 && u.kind === 'hero')!, enemy = w.units.find(u => u.team === 2 && u.kind === 'hero')!, boss = w.units.find(u => u.team === 4)!;
  const attack = (u: typeof hero) => applyAction(w, 1, { type: 'order', ids: [hero.id], order: 'attack', point: { x: u.x, z: u.z }, target: u.id });
  assert.equal(attack(ally), false); assert.equal(attack(enemy), true); assert.equal(attack(boss), true);
});

test('network inputs reject malformed coordinates, identifiers and prototype enum values', () => {
  const w = match(), hero = w.units.find(u => u.team === 1 && u.kind === 'hero')!;
  const before = JSON.stringify(w);
  for (const a of [null, [], {}, { type: 'order', ids: [hero.id], order: 'move', point: { x: NaN, z: 1 } },
    { type: 'order', ids: [hero.id], order: 'move', point: { x: 1, z: '3' } },
    { type: 'order', ids: 'all', order: 'hold' }, { type: 'formation', ids: [hero.id], formation: '__proto__' },
    { type: 'upgradeStructure', id: -1 }, { type: 'craft', item: 'toString' },
    { type: 'production', field: 'regiment', value: -1 }, { type: 'production', field: 'interval', value: .01 },
    { type: 'heroSetting', field: '__proto__', value: 'bad' }, { type: 'regimentSetting', indices: [999], field: 'priority', value: 'hero' }]) assert.equal(applyAction(w, 1, a), false);
  assert.equal(JSON.stringify(w), before);
  assert.equal(applyAction(w, 1, { type: 'order', ids: [hero.id], order: 'move', point: { x: 1e9, z: -1e9 } }), true);
  assert.ok(Number.isFinite(hero.goal.x) && Number.isFinite(hero.goal.z));
  assert.ok(hero.goal.x > 0 && hero.goal.x <= MAP.size.half && hero.goal.z < 0 && hero.goal.z >= -MAP.size.half);
});

test('an attack whose target died in transit becomes attack-move without allowing allied targets', () => {
  const w = match(), hero = w.units.find(unit => unit.team === 1 && unit.kind === 'hero')!;
  const enemy = w.units.find(unit => unit.team === 2 && unit.kind === 'hero')!;
  const point = { x: enemy.x, z: enemy.z };
  w.units = w.units.filter(unit => unit !== enemy);
  assert.equal(applyAction(w, 1, { type: 'order', ids: [hero.id], order: 'attack', target: enemy.id, point }), true);
  assert.equal(hero.order, 'advance'); assert.equal(hero.target, undefined); assert.deepEqual(hero.goal, point);
  assert.equal(applyAction(w, 1, { type: 'order', ids: [hero.id], order: 'attack', target: -1, point }), false);
  const ally = w.units.find(unit => unit.team === 0 && unit.kind === 'hero')!;
  assert.equal(applyAction(w, 1, { type: 'order', ids: [hero.id], order: 'attack', target: ally.id, point }), false);
});

test('production and hero settings use the connection seat; a formation action is refused as any unknown one (ADR 0015)', () => {
  const w = match(), before = JSON.stringify(w.players[0]);
  assert.equal(applyAction(w, 1, { type: 'production', field: 'regiment', value: 8 }), true);
  assert.equal(applyAction(w, 1, { type: 'roster', kind: 'archer', delta: 1 }), true);
  assert.equal(applyAction(w, 1, { type: 'heroSetting', field: 'escortLayout', value: 'vanguard' }), true);
  const regiments = JSON.stringify(w.regiments);
  assert.equal(applyAction(w, 1, { type: 'formation', ids: [], regiments: [8], formation: 'wall' }), false);
  assert.equal(applyAction(w, 1, { type: 'noSuchAction' }), false);
  assert.equal(JSON.stringify(w.regiments), regiments);
  assert.equal(w.players[1].production.regiment, 8); assert.equal(w.players[1].production.counts.archer, 1);
  assert.equal(w.players[1].escortLayout, 'vanguard');
  assert.equal(JSON.stringify(w.players[0]), before);
});

test('gate and captured-base actions cannot spend money on a teammate territory', () => {
  const w = match(), before = w.players[1].gold;
  assert.equal(applyAction(w, 1, { type: 'gate', site: 0, action: 'lock' }), false);
  assert.equal(applyAction(w, 1, { type: 'territoryRegiment', site: 0, index: 1 }), false);
  const teammateSite = w.structures.find(site => site.site === 0 && site.structure === 'goldmine')!;
  assert.equal(applyAction(w, 1, { type: 'upgradeStructure', id: teammateSite.id }), false);
  assert.equal(w.players[1].gold, before);
  assert.equal(applyAction(w, 1, { type: 'gate', site: 1, action: 'holdOpen' }), true);
  assert.equal(w.gates.find(g => g.site === 1)!.open, true); assert.equal(w.gates.find(g => g.site === 1)!.mode, 'heldOpen');
  assert.equal(applyAction(w, 1, { type: 'gate', site: 1, action: 'lock' }), true);
  assert.equal(w.gates.find(g => g.site === 1)!.open, false); assert.equal(w.gates.find(g => g.site === 1)!.mode, 'locked');
  assert.equal(w.players[1].gold, before, 'gate modes are free');
});

test('upgradeStructure rejects unknown and foreign home Structure IDs without notifications', () => {
  const w = match(), beforeEvents = [...w.events];
  const foreignSite = w.structures.find(site => site.team === 1 && site.structure === 'goldmine')!;
  assert.equal(applyAction(w, 0, { type: 'upgradeStructure', id: 999_999 }), false);
  assert.equal(applyAction(w, 0, { type: 'upgradeStructure', id: foreignSite.id }), false);
  assert.deepEqual(w.events, beforeEvents);
});

test('shared merchant purchases and paid hero training apply to the buyer only', () => {
  const w = match(), hero = w.units.find(u => u.team === 1 && u.kind === 'hero')!;
  Object.assign(hero, MAP.merchant); hero.hp = hero.maxHp / 2;
  const gold = w.players[1].gold, pool = w.merchantGold, other = JSON.stringify(w.players[0]);
  assert.equal(applyAction(w, 1, { type: 'consumable', item: 'healing' }), true);
  assert.ok(hero.hp > hero.maxHp / 2); assert.equal(w.players[1].gold, gold - 90); assert.equal(w.merchantGold, pool + 90);
  w.players[1].gold = 1000; w.players[1].ore = 100;
  assert.equal(applyAction(w, 1, { type: 'training', training: 'warfare' }), true);
  assert.equal(w.players[1].training.warfare, 1); assert.equal(JSON.stringify(w.players[0]), other);
});

test('network pause, eliminated players and AI seats cannot submit gameplay actions', () => {
  const w = match();
  assert.equal(applyAction(w, 1, { type: 'pause' }), false); assert.equal(w.paused, false);
  w.players[1].eliminated = true;
  assert.equal(applyAction(w, 1, { type: 'production', field: 'reserve', value: 200 }), false);
  w.players[2].controller = 'ai';
  assert.equal(applyAction(w, 2, { type: 'production', field: 'reserve', value: 200 }), false);
});
