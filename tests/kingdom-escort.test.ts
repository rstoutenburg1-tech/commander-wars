import assert from 'node:assert/strict';
import test from 'node:test';
import { damageUnit } from '../src/game/combat';
import { actionRefusal, applyAction, cardActions, cardSlot, commandCard, createWorld, defaultSettings, distance, spawn, step, type GameAction, type Point, type Unit, type World } from '../src/game/core';
import type { Kind } from '../src/game/units';
import { worldSnapshot } from '../src/network/delta';
import { stand } from './fixtures/kingdom-base';
import { lit } from './fixtures/lit';

// Kingdom mode (ADR 0016, #242): troops escort a Caravan for every trip.

const run = (w: World, seconds: number, each?: () => void) => { for (let i = 0; i < Math.round(seconds / 0.05); i++) { step(w, 0.05); each?.(); } };
function until(w: World, limit: number, done: () => boolean, each?: () => void) {
  const from = w.time;
  while (!done()) { assert.ok(w.time - from < limit, `not done within ${limit} s`); step(w, 0.05); each?.(); }
}
const centre = (units: readonly Unit[]): Point => { const living = units.filter(u => u.hp > 0); return { x: living.reduce((s, u) => s + u.x, 0) / living.length, z: living.reduce((s, u) => s + u.z, 0) / living.length }; };
const men = (w: World, team: number, kind: Kind, count: number, at: Point, regiment = 0) => Array.from({ length: count }, (_, i) => spawn(w, team, kind, { x: at.x + i % 4 * 1.4, z: at.z + Math.floor(i / 4) * 1.4 }, regiment));
const caravanOf = (w: World, market: Unit) => w.units.find(u => u.market === market.id && u.hp > 0);
const regiment = (w: World, index = 0) => w.regiments.find(r => r.team === 0 && r.index === index)!;
const follow = (target: number, extra: object = {}): GameAction => ({ type: 'order', ids: [], regiments: [0], order: 'follow', target, ...extra } as GameAction);

/** A Market of seat 0 on its side of the merchant, some way off his zone, its Caravan with much to sell, and eight footmen beside it. */
function trading(wood = 10000) {
  const w = lit(createWorld({ ...defaultSettings(), mode: 'kingdom' })), m = w.map.merchant, s = w.kingdom!.starts[0], way = distance(m, s), away = m.radius + 60;
  const market = stand(w, 'market', m.x + (s.x - m.x) / way * away, m.z + (s.z - m.z) / way * away);
  w.players[0].wood = wood;
  run(w, 2.2);
  const own = men(w, 0, 'footman', 8, { x: market.x + 12, z: market.z + 6 });
  return { w, market, own, caravan: caravanOf(w, market)! };
}
/** Trips home so far, counted by the gold unloaded. */
function trips(caravan: () => Unit | undefined) {
  let gold = false, count = 0;
  return { note() { const now = caravan()?.carrying?.resource === 'gold'; if (gold && !now && caravan()) count++; gold = now; }, count: () => count };
}

test('a Regiment ordered to escort a Caravan goes with it for two whole trips', t => {
  const { w, own, caravan } = trading();
  assert.equal(applyAction(w, 0, follow(caravan.id)), true);
  const seen = trips(() => caravan);
  let worst = 0, sum = 0, ticks = 0;
  until(w, 500, () => seen.count() === 2, () => { seen.note(); const gap = distance(centre(own), caravan); worst = Math.max(worst, gap); sum += gap; ticks++; });
  t.diagnostic(`two trips in ${w.time.toFixed(0)} s, the escort ${(sum / ticks).toFixed(1)} m off on average, ${worst.toFixed(1)} m at worst`);
  assert.deepEqual([regiment(w).movement, regiment(w).target], ['follow', caravan.id]);
  assert.ok(worst < 30 && sum / ticks < 18);
});

test('the escort waits with its Caravan at home, and leaves with it when there is something to sell again', () => {
  const { w, own, caravan } = trading(80);
  assert.equal(applyAction(w, 0, follow(caravan.id)), true);
  const seen = trips(() => caravan);
  until(w, 300, () => seen.count() === 1 && caravan.haul === 'waiting', seen.note);
  run(w, 15);
  const place = centre(own);
  assert.ok(distance(place, caravan) < 16, `${distance(place, caravan)}`);
  run(w, 30);
  assert.ok(distance(centre(own), place) < 1, 'they stand');
  assert.deepEqual([regiment(w).movement, regiment(w).target], ['follow', caravan.id]);
  w.players[0].wood = 80;
  const from = { x: caravan.x, z: caravan.z };
  until(w, 90, () => distance(caravan, from) > 35);
  assert.ok(distance(centre(own), caravan) < 20);
});

test('a lost Caravan is waited for at its Market, and the escort goes with the next one', t => {
  const { w, market, own, caravan } = trading();
  assert.equal(applyAction(w, 0, follow(caravan.id)), true);
  until(w, 120, () => caravan.haul === 'toMerchant' && distance(caravan, market) > 35);
  w.players[0].notices = [];
  damageUnit(w, caravan, w.units.find(u => u.team === 1 && u.kind === 'hero')!, 1e6);
  run(w, 1);
  assert.deepEqual([regiment(w).movement, regiment(w).target], ['follow', market.id]);
  assert.deepEqual((w.players[0].notices ?? []).filter(n => /escort/.test(n)), ['The Caravan your troops were escorting is lost. They go to its Market for the next one.']);
  assert.equal('convoy' in worldSnapshot(w).regiments.find(r => r.team === 0 && r.index === 0)!, false);
  run(w, 45);
  assert.ok(distance(centre(own), market) < 25, `${distance(centre(own), market)} m from the Market`);
  until(w, 30, () => !!caravanOf(w, market));
  const next = caravanOf(w, market)!;
  run(w, 0.1);
  assert.equal(regiment(w).target, next.id);
  const seen = trips(() => next);
  let worst = 0;
  // They wait on another side of the Market than the new Caravan comes out: they join it while it loads.
  until(w, 60, () => next.haul === 'toMerchant');
  until(w, 300, () => seen.count() === 1, () => { seen.note(); worst = Math.max(worst, distance(centre(own), next)); });
  t.diagnostic(`with the next Caravan at most ${worst.toFixed(1)} m off`);
  assert.ok(worst < 30);
  assert.equal(w.players[0].notices!.filter(n => /escort/.test(n)).length, 1, 'told once');
});

test('the escort kills those who attack the Caravan and then goes on with it', () => {
  const { w, market, own, caravan } = trading();
  assert.equal(applyAction(w, 0, follow(caravan.id)), true);
  until(w, 120, () => caravan.haul === 'toMerchant' && distance(caravan, market) > 25);
  const raiders = men(w, 1, 'footman', 2, { x: caravan.x + 8, z: caravan.z + 4 });
  for (const u of raiders) u.hp = u.maxHp = 150;
  assert.equal(applyAction(w, 1, { type: 'order', ids: raiders.map(u => u.id), order: 'attack', target: caravan.id, point: { x: caravan.x, z: caravan.z } }), true);
  until(w, 60, () => raiders.every(u => u.hp <= 0));
  assert.ok(caravan.hp > 0, 'the Caravan was saved');
  assert.equal(regiment(w).target, caravan.id);
  until(w, 60, () => distance(centre(own), caravan) < 13);
  const seen = trips(() => caravan);
  until(w, 300, () => seen.count() === 1, seen.note);
  assert.ok(distance(centre(own), caravan) < 20);
});

test('with its Market gone too the escort sees a loaded Caravan home, then holds; a new order ends the escort for good', () => {
  const { w, market, caravan } = trading();
  assert.equal(applyAction(w, 0, follow(market.id)), true);
  assert.equal(regiment(w).target, caravan.id, 'the Market stands for its Caravan');
  until(w, 200, () => caravan.haul === 'returning' && !!caravan.carrying);
  market.hp = 0;
  run(w, 5);
  assert.deepEqual([regiment(w).movement, regiment(w).target], ['follow', caravan.id]);
  caravan.hp = 0;
  run(w, 1);
  assert.deepEqual([regiment(w).movement, regiment(w).target], ['hold', undefined]);

  const other = trading();
  assert.equal(applyAction(other.w, 0, follow(other.caravan.id)), true);
  run(other.w, 1);
  assert.equal(applyAction(other.w, 0, { type: 'order', ids: [], regiments: [0], order: 'hold' }), true);
  other.caravan.hp = 0;
  run(other.w, 65);
  assert.ok(caravanOf(other.w, other.market));
  assert.equal(regiment(other.w).movement, 'hold');
});

test('Escort this Caravan: on the Market\'s card it asks for one of the troops, with troops selected too it acts at once', () => {
  const { w, market, own, caravan } = trading();
  const alone = { ids: new Set([market.id]) }, slot = cardSlot(w, 0, alone, 'escortCaravan')!;
  assert.deepEqual([slot.key, slot.label, slot.needsTarget, slot.reason], ['r', 'Escort this Caravan', true, undefined]);
  assert.deepEqual(cardActions(w, 0, alone, 'escortCaravan', {}), []);
  const [action] = cardActions(w, 0, alone, 'escortCaravan', { target: own[3].id });
  assert.equal(applyAction(w, 0, action), true);
  assert.deepEqual([regiment(w).movement, regiment(w).target], ['follow', caravan.id]);
  assert.ok(own.every(u => u.order === 'follow'), 'his whole Regiment');

  assert.equal(applyAction(w, 0, { type: 'order', ids: [], regiments: [0], order: 'hold' }), true);
  const both = { ids: new Set([own[0].id, market.id]) };
  const [at] = cardActions(w, 0, both, 'escortCaravan', {});
  assert.equal(applyAction(w, 0, at), true);
  assert.equal(regiment(w).target, caravan.id);
  assert.equal(cardSlot(w, 0, both, 'guard'), undefined);
  // With shooters among them Man the Tower has a key of its own, with the hero on the card too.
  const archer = men(w, 0, 'archer', 1, { x: own[0].x, z: own[0].z + 6 }, 1)[0], hero = w.units.find(u => u.team === 0 && u.kind === 'hero')!;
  stand(w, 'timbertower', market.x + 30, market.z);
  for (const ids of [[archer.id, market.id], [archer.id, own[0].id, market.id], [hero.id, archer.id, market.id]]) {
    const all = { ids: new Set(ids) }, shown = commandCard(w, 0, all);
    assert.deepEqual(['escortCaravan', 'man'].map(id => shown.filter(s => s.command.type === 'kingdom' && s.command.id === id).length), [1, 1], shown.map(s => `${s.key}:${s.label}`).join(' '));
    assert.equal(new Set(shown.map(s => s.key)).size, shown.length, 'no key twice');
    assert.deepEqual(cardActions(w, 0, all, 'man', { target: 7 }), [{ type: 'garrison', unit: archer.id, tower: 7 }]);
    const [go] = cardActions(w, 0, all, 'escortCaravan', {}) as (GameAction & { target: number })[];
    assert.deepEqual([go.type, go.target], ['order', market.id]);
  }
  own.push(archer);
  // Nobody to send, somebody who is no soldier, and a Market of an enemy.
  assert.equal(applyAction(w, 0, cardActions(w, 0, alone, 'escortCaravan', { target: caravan.id })[0]), false);
  for (const u of own) u.hp = 0;
  run(w, 0.1);
  assert.equal(cardSlot(w, 0, alone, 'escortCaravan')!.refusal?.reason, 'no-troops');
  market.team = 1;
  assert.equal(actionRefusal(w, 0, follow(market.id))?.reason, 'cannot-escort');
});
