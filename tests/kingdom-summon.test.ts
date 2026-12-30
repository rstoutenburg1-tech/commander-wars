import assert from 'node:assert/strict';
import test from 'node:test';
import {
  actionRefusal, applyAction, cardActions, cardSlot, commandCard, commandId, createWorld, defaultSettings, distance, spawn, step,
  type CardContext, type CommandSlot, type GameAction, type Point, type Unit, type World,
} from '../src/game/core';
import { kingdomPages } from '../src/game/kingdom';
import type { Kind } from '../src/game/units';
import { stand } from './fixtures/kingdom-base';
import { lit } from './fixtures/lit';

// Kingdom mode (ADR 0017, #267): the hero's Summon replaces Gather army and following him.

const run = (w: World, seconds: number, each?: () => void) => { for (let i = 0; i < Math.round(seconds / 0.05); i++) { step(w, 0.05); each?.(); } };
const centre = (units: readonly Unit[]): Point => { const living = units.filter(u => u.hp > 0); return { x: living.reduce((s, u) => s + u.x, 0) / living.length, z: living.reduce((s, u) => s + u.z, 0) / living.length }; };
const men = (w: World, team: number, kind: Kind, count: number, at: Point, regiment = 0) => Array.from({ length: count }, (_, i) => spawn(w, team, kind, { x: at.x + i % 4 * 1.4, z: at.z + Math.floor(i / 4) * 1.4 }, regiment));
const regiment = (w: World, index = 0) => w.regiments.find(r => r.team === 0 && r.index === index)!;
const ctxOf = (units: Unit[], extra: Partial<CardContext> = {}): CardContext => ({ ids: new Set(units.map(u => u.id)), ...extra });
const summary = (slots: CommandSlot[]) => slots.map(slot => `${slot.key}:${commandId(slot.command)}`);
const act = (w: World, action: GameAction) => assert.equal(applyAction(w, 0, action), true, JSON.stringify(action));
const summonAll: GameAction = { type: 'summon' };

/** A lit Kingdom match. `at(along, side)` is open ground on the way from seat 0's start to the merchant. */
function field() {
  const w = lit(createWorld({ ...defaultSettings(), mode: 'kingdom' })), m = w.map.merchant, s = w.kingdom!.starts[0], way = distance(m, s);
  const on = { x: (m.x - s.x) / way, z: (m.z - s.z) / way };
  const at = (along: number, side = 0): Point => ({ x: s.x + on.x * along - on.z * side, z: s.z + on.z * along + on.x * side });
  const hero = w.units.find(u => u.team === 0 && u.kind === 'hero')!;
  Object.assign(hero, at(100));
  hero.goal = at(100);
  return { w, at, hero };
}

test('a Kingdom match starts with no Regiment following anybody', () => {
  const { w } = field();
  assert.ok(w.regiments.every(r => r.movement === 'hold'));
});

test('Summon all sends every Regiment to where the hero stood, and the hero walking on moves nobody', () => {
  const { w, at, hero } = field();
  const first = men(w, 0, 'footman', 8, at(40)), second = men(w, 0, 'archer', 8, at(55, 20), 1);
  const place = { x: hero.x, z: hero.z };
  act(w, summonAll);
  for (const r of [regiment(w, 0), regiment(w, 1)]) {
    assert.equal(r.movement, 'move');
    assert.ok(distance(r.goal, place) < 1, `${distance(r.goal, place)}`);
  }
  act(w, { type: 'order', ids: [hero.id], order: 'move', point: at(100, 60) });
  run(w, 30);
  assert.ok(distance(hero, place) > 30, 'the hero walked on');
  for (const squad of [first, second]) assert.ok(distance(centre(squad), place) < 10, `${distance(centre(squad), place)}`);
  for (const u of [...first, ...second]) assert.ok(distance(u.goal, place) < 16);
  const stood = centre(first);
  run(w, 10);
  assert.ok(distance(centre(first), stood) < 2, 'they stay');
});

test('Summon all leaves a Garrison and a Caravan escort where they are; other escorts answer', () => {
  const { w, at } = field();
  const market = stand(w, 'market', at(30, 30).x, at(30, 30).z), tower = stand(w, 'timbertower', at(20, -20).x, at(20, -20).z);
  const own = men(w, 0, 'footman', 4, at(40)), escorts = men(w, 0, 'footman', 4, at(35, 35), 1), up = men(w, 0, 'archer', 2, at(22, -20), 2), guards = men(w, 0, 'footman', 4, at(30, -30), 3);
  const cart = stand(w, 'cart', at(20, -40).x, at(20, -40).z);
  for (const u of up) u.garrison = tower.id;
  act(w, { type: 'order', ids: [], regiments: [1], order: 'follow', target: market.id });
  act(w, { type: 'order', ids: [], regiments: [3], order: 'follow', target: cart.id });
  act(w, summonAll);
  assert.equal(regiment(w, 0).movement, 'move');
  assert.deepEqual([regiment(w, 1).movement, regiment(w, 1).target], ['follow', market.id]);
  assert.deepEqual([regiment(w, 3).movement, regiment(w, 3).target], ['move', undefined], 'the escort of a Cart answers');
  assert.ok(up.every(u => u.garrison === tower.id));
  assert.equal(regiment(w, 2).movement, 'hold');
  run(w, 1);
  assert.ok(own.every(u => u.order === 'move') && escorts.every(u => u.order === 'follow') && guards.every(u => u.order === 'move'));
});

test('summoned troops walk past an enemy without fighting, then fight what is within reach of the place', () => {
  const { w, at, hero } = field();
  const own = men(w, 0, 'footman', 12, at(40));
  const [passed] = men(w, 1, 'builder', 1, at(68, 5)), [there] = men(w, 1, 'builder', 1, at(104, 5));
  for (const u of [passed, there]) u.hp = u.maxHp = 1e5;
  const place = { x: hero.x, z: hero.z };
  act(w, summonAll);
  hero.hp = 0;
  const early: number[] = [];
  run(w, 40, () => {
    for (const u of own) if (u.order !== 'move' && distance(u, place) > w.balance.kingdom.summonReach + 0.5) early.push(u.id);
    assert.equal(passed.hp, 1e5, 'the one on the way is left alone');
  });
  assert.equal(early.length, 0, 'nobody fights before he is within reach');
  assert.ok(there.hp < 1e5, 'they fight what is at the place');
  assert.ok(distance(centre(own), place) < 14, 'and stay');
});

test('Summon Regiment sends the one chosen', () => {
  const { w, at, hero } = field();
  men(w, 0, 'footman', 4, at(40));
  men(w, 0, 'footman', 4, at(40, 15), 1);
  act(w, { type: 'summon', regiment: 1 });
  assert.equal(regiment(w, 0).movement, 'hold');
  assert.equal(regiment(w, 1).movement, 'move');
  assert.ok(distance(regiment(w, 1).goal, hero) < 1);
  assert.equal(applyAction(w, 0, { type: 'summon', regiment: 2 }), false);
  assert.equal(actionRefusal(w, 0, { type: 'summon', regiment: 2 })?.reason, 'no-troops');
  assert.equal(applyAction(w, 0, { type: 'summon', regiment: 99 }), false);
});

test('with the hero down both are refused with a reason', () => {
  const { w, at, hero } = field();
  men(w, 0, 'footman', 4, at(40));
  hero.hp = 0;
  for (const action of [summonAll, { type: 'summon', regiment: 0 } as GameAction]) {
    assert.equal(applyAction(w, 0, action), false);
    assert.deepEqual(actionRefusal(w, 0, action), { reason: 'hero-down', message: 'Your hero is down' });
  }
  assert.equal(regiment(w).movement, 'hold');
});

test('Classic has no Summon', () => {
  const w = createWorld();
  assert.equal(applyAction(w, 0, summonAll), false);
  assert.equal(actionRefusal(w, 0, summonAll), null);
});

test('nobody is ordered to follow the hero, and nothing else makes a Regiment follow him', () => {
  const { w, at, hero } = field();
  const own = men(w, 0, 'footman', 4, at(40));
  const refused: [GameAction, string][] = [
    [{ type: 'order', ids: [], regiments: [0], order: 'follow', target: hero.id }, 'cannot-escort'],
    [{ type: 'order', ids: own.map(u => u.id), order: 'follow' }, 'cannot-follow'],
    [{ type: 'order', ids: [], regiments: [0], order: 'follow' }, 'cannot-follow'],
    [{ type: 'order', ids: [hero.id], order: 'follow' }, 'cannot-follow'],
    [{ type: 'escort', ids: [], all: true }, 'cannot-follow'],
    [{ type: 'escort', ids: [], regiments: [0] }, 'cannot-follow'],
  ];
  for (const [action, reason] of refused) {
    assert.equal(applyAction(w, 0, action), false, JSON.stringify(action));
    assert.equal(actionRefusal(w, 0, action)?.reason, reason, JSON.stringify(action));
  }
  assert.equal(applyAction(w, 0, { type: 'heroSetting', field: 'escortLayout', value: 'vanguard' }), false);
  assert.equal(regiment(w).movement, 'hold');
  // Escorting troops moved into an empty Regiment do not take to following the hero.
  const builder = w.units.find(u => u.team === 0 && u.kind === 'builder')!;
  act(w, { type: 'order', ids: [], regiments: [0], order: 'follow', target: builder.id });
  run(w, 0.1);
  act(w, { type: 'assign', ids: own.map(u => u.id), index: 2 });
  assert.equal(regiment(w, 2).movement, 'hold');
});

test('the cards: the hero has Summon all and Summon Regiment with its page; no card follows him', () => {
  const { w, at, hero } = field();
  const own = men(w, 0, 'footman', 4, at(40));
  men(w, 0, 'archer', 2, at(40, 15), 2);
  const troops = summary(commandCard(w, 0, ctxOf(own)));
  assert.ok(!troops.some(s => s.endsWith(':escort')) && troops.includes('a:guard'), troops.join(' '));
  const card = commandCard(w, 0, ctxOf([hero]));
  assert.deepEqual(summary(card).filter(s => /summon/.test(s)), ['z:summon:all', 'x:page:summon']);
  assert.deepEqual(card.filter(s => /summon/.test(commandId(s.command))).map(s => [s.label, s.reason, !!s.clientOnly]), [['Summon all', undefined, false], ['Summon Regiment', undefined, true]]);
  const page = kingdomPages(w, 0, ctxOf([hero])).find(p => p.id === 'summon')!;
  assert.equal(page.title, 'Summon Regiment');
  assert.deepEqual(page.slots.map(s => [s.key, commandId(s.command), s.label, s.detail, s.reason]), [
    ['q', 'summon:0', 'Regiment 1', '4 troops', undefined], ['e', 'summon:2', 'Regiment 3', '2 troops', undefined],
  ]);
  assert.deepEqual(cardActions(w, 0, ctxOf([hero]), 'summon:2'), [{ type: 'summon', regiment: 2 }]);
  assert.deepEqual(cardActions(w, 0, ctxOf([hero]), 'summon:all'), [summonAll]);
  // Holding the hero stops nobody's escort: there are none.
  assert.ok(!cardActions(w, 0, ctxOf([hero]), 'hold').some(a => a.type === 'stopEscorts'));
  assert.ok(!card.some(s => /stops its escorts|escort settings/i.test(s.description ?? '')));
  for (const u of w.units) if (u.team === 0 && u.kind !== 'hero' && u.kind !== 'builder' && u.kind !== 'base') u.hp = 0;
  assert.equal(cardSlot(w, 0, ctxOf([hero]), 'summon:all')!.reason, 'You have no troops to summon');
  assert.equal(cardSlot(w, 0, ctxOf([hero]), 'page:summon')!.reason, 'You have no troops to summon');
});

test('Summon all leaves a set-up Catapult, or one setting up, where it is', () => {
  const { w, at } = field();
  const farm = stand(w, 'farm', at(40, 30).x, at(40, 30).z, 1);
  farm.hp = farm.maxHp = 1e6;
  const [gun, other] = men(w, 0, 'catapult', 2, at(40), 0);
  const own = men(w, 0, 'footman', 4, at(30), 0);
  run(w, 1);
  assert.equal(gun.setUp, 'setting-up');
  const place = { x: gun.x, z: gun.z }, second = { x: other.x, z: other.z };
  act(w, summonAll);
  run(w, 20);
  assert.equal(gun.setUp, 'set-up');
  assert.ok(distance(gun, place) < 1.5 && distance(other, second) < 1.5, 'they stay, but for what their friends passing by shove them');
  assert.ok(own.every(u => distance(u, at(30)) > 20), 'the others go');
});
