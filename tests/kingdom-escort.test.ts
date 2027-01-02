import assert from 'node:assert/strict';
import test from 'node:test';
import { damageUnit } from '../src/game/combat';
import { actionRefusal, applyAction, cardActions, cardSlot, commandCard, createWorld, defaultSettings, distance, spawn, step, type GameAction, type Point, type Unit, type World } from '../src/game/core';
import type { Kind } from '../src/game/units';
import { worldSnapshot } from '../src/network/delta';
import { inSafeArea } from '../src/game/maps';
import { stand } from './fixtures/kingdom-base';
import { withYard } from './fixtures/yard';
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

// ---- How the escort walks (#269) ----

/**
 * Three trips with those of `groups` Regiments of twelve. Per man: his way over the Caravan's, how far off he got and how often he turned back (by
 * more than 120 degrees, between stretches of 1 m) in one trip. Counted from when all of them first are with it; while it is in the post's safe area (the escort waits outside the fence) the distance
 * is noted apart.
 */
function watched(w: World, market: Unit, kinds: readonly Kind[], groups = 1) {
  run(w, 2.2);
  const caravan = caravanOf(w, market)!, yard = w.map.merchant.yard;
  const own = Array.from({ length: groups }, (_, g) => Array.from({ length: 12 }, (_, i) => spawn(w, 0, kinds[i % kinds.length], { x: market.x + 12 + g * 10 + i % 4 * 1.4, z: market.z + 6 + Math.floor(i / 4) * 1.4 }, g))).flat();
  for (let g = 0; g < groups; g++) assert.equal(applyAction(w, 0, follow(caravan.id, { regiments: [g] })), true);
  const men = own.map(u => ({ u, path: 0, last: { x: u.x, z: u.z }, anchor: { x: u.x, z: u.z }, heading: undefined as Point | undefined, turns: 0 }));
  const seen = trips(() => caravan), result = { ratio: 0, far: 0, inYard: 0, turns: 0, selling: 0, inGate: 0 };
  let joined = false, way = 0, from: Point = { x: caravan.x, z: caravan.z }, trip = 0;
  until(w, 900, () => seen.count() === 3, () => {
    seen.note();
    way += distance(caravan, from); from = { x: caravan.x, z: caravan.z };
    joined ||= own.every(u => distance(u, caravan) <= 15);
    if (seen.count() !== trip) { trip = seen.count(); for (const man of men) man.turns = 0; }
    for (const man of men) {
      const { u } = man;
      // Standing in the mouth of a gate of the yard.
      if (yard?.gates.some(gate => distance(u, gate) < 3 && distance(u, man.last) < 0.01)) result.inGate += 0.05;
      man.path += distance(u, man.last); man.last = { x: u.x, z: u.z };
      const dx = u.x - man.anchor.x, dz = u.z - man.anchor.z, length = Math.hypot(dx, dz);
      if (length >= 1) {
        const heading = { x: dx / length, z: dz / length };
        if (man.heading && heading.x * man.heading.x + heading.z * man.heading.z < -0.5) result.turns = Math.max(result.turns, ++man.turns);
        man.heading = heading; man.anchor = { x: u.x, z: u.z };
      }
      if (!joined) continue;
      const d = distance(u, caravan);
      if (inSafeArea(w.map.merchant, caravan)) result.inYard = Math.max(result.inYard, d); else result.far = Math.max(result.far, d);
      if (caravan.haul === 'selling' && w.time > caravan.haulUntil! - 0.1) result.selling = Math.max(result.selling, d);
    }
  });
  assert.ok(joined, 'all of them came to it');
  result.ratio = Math.max(...men.map(man => man.path)) / way;
  return result;
}
type Walked = ReturnType<typeof watched>;
const told = (r: Walked) => `way ${r.ratio.toFixed(2)} of the Caravan's, ${r.far.toFixed(1)} m off at most, ${r.turns} turns back in a trip`;
function walks(r: Walked, far = 15) {
  assert.ok(r.ratio <= 1.3, told(r));
  assert.ok(r.far <= far, told(r));
  assert.ok(r.turns <= 2, told(r));
}

/** The default Map's Market of `trading`, without its footmen. */
function marketAlone() {
  const { w, market, own } = trading();
  for (const u of own) u.hp = 0;
  run(w, 0.1);
  return { w, market };
}

test('twelve footmen, then twelve archers, walk behind their Caravan for three trips and do not run about', t => {
  for (const kind of ['footman', 'archer'] as const) {
    const { w, market } = marketAlone(), result = watched(w, market, [kind]);
    t.diagnostic(`${kind}: ${told(result)}`);
    walks(result);
  }
});

test('two Regiments walk side by side behind it, neither trailing far back', t => {
  const { w, market } = marketAlone(), result = watched(w, market, ['footman'], 2);
  t.diagnostic(told(result));
  walks(result);
});

test('with something long across its road the escort goes round its end with the Caravan, and none is left on the far side', t => {
  const { w, market } = marketAlone(), m = w.map.merchant, way = distance(market, m);
  const on = { x: (m.x - market.x) / way, z: (m.z - market.z) / way }, at = (along: number, side: number) => ({ x: market.x + on.x * along - on.z * side, z: market.z + on.z * along + on.x * side });
  // Two fences, one from either side, so that the road winds.
  w.map = { ...w.map, obstacles: [...w.map.obstacles, [at(20, -30), at(21, -30), at(21, 4), at(20, 4)], [at(34, -4), at(35, -4), at(35, 30), at(34, 30)]] };
  const result = watched(w, market, ['footman']);
  t.diagnostic(told(result));
  walks(result);
});

test('through the yard of a trading post: with it outside, at the gate when it has sold', t => withYard(w => {
  w.players[0].wood = 1e5;
  const result = watched(w, stand(w, 'market', -70, -30), ['footman']);
  t.diagnostic(`${told(result)}; ${result.inYard.toFixed(1)} m while it is in the yard, ${result.selling.toFixed(1)} m when it has sold`);
  walks(result);
  // By geometry it cannot be nearer while the Caravan walks the far side of the yard; the gate they wait at is by the selling spot.
  assert.ok(result.selling <= 22 && result.inYard <= 32);
  assert.ok(result.inGate < 1, `${result.inGate.toFixed(1)} man seconds in a gate of the yard`);
}));

test('an enemy who stands off the road and attacks nobody draws nobody from the Caravan', () => {
  const { w, market, own, caravan } = trading();
  assert.equal(applyAction(w, 0, follow(caravan.id)), true);
  until(w, 120, () => caravan.haul === 'toMerchant' && distance(caravan, market) > 30);
  const m = w.map.merchant, way = distance(caravan, m), on = { x: (m.x - caravan.x) / way, z: (m.z - caravan.z) / way };
  const [foe] = men(w, 1, 'footman', 1, { x: caravan.x + on.x * 25 - on.z * 18, z: caravan.z + on.z * 25 + on.x * 18 });
  assert.equal(applyAction(w, 1, { type: 'order', ids: [foe.id], order: 'hold' }), true);
  let worst = 0;
  run(w, 20, () => { if (!inSafeArea(m, caravan)) for (const u of own) worst = Math.max(worst, distance(u, caravan)); });
  assert.ok(foe.hp > 0 && worst <= 15, `${worst.toFixed(1)} m off, enemy hp ${foe.hp}`);
});
