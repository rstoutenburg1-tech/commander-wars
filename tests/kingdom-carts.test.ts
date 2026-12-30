import assert from 'node:assert/strict';
import test from 'node:test';
import { actionRefusal, applyAction, buildHud, createWorld, defaultSettings, home, ownSelection, placeUnit, route, spawn, step, type GameAction, type Point, type Unit, type World } from '../src/game/core';
import { fleetOf } from '../src/game/kingdom';
import { unitDefinition, type Kind } from '../src/game/units';
import { seatSnapshot } from '../src/network/seat-snapshot';
import { cardSlot } from '../src/game/core';
import { lit } from './fixtures/lit';
import { staff } from './fixtures/workers';

// Kingdom mode (ADR 0016, #239): a producer starts with one Cart and up to eight in all are hired, enough for a seat's own Deposits.

const kingdom = () => lit(createWorld({ ...defaultSettings(), mode: 'kingdom' }));
const run = (w: World, seconds: number, each?: () => void) => { for (let i = 0; i < Math.round(seconds / 0.05); i++) { step(w, 0.05); each?.(); } };
const depositOf = (w: World, team: number, resource: 'gold' | 'ore') => w.kingdom!.deposits.find(d => d.id.startsWith(`deposit-${team}-`) && d.resource === resource)!;
const cartsOf = (w: World, producer: Unit) => w.units.filter(u => u.producer === producer.id && u.hp > 0);
const keepOf = (w: World, team = 0) => w.units.find(u => u.team === team && u.kind === 'base')!;
const hire = (building: number): GameAction => ({ type: 'hireCart', building });
const reason = (w: World, action: unknown, seat = 0) => actionRefusal(w, seat, action)?.reason ?? null;
const told = (w: World, text: RegExp, seat = 0) => (w.players[seat].notices ?? []).filter(n => text.test(n)).length;
/** A finished building that did not have to be built, with all its workers. */
function stand(w: World, kind: Kind, at: Point, workers = true): Unit {
  const unit = spawn(w, 0, kind, { x: at.x, z: at.z }, -1);
  unit.footprint = { ...unitDefinition(kind).footprint!, yaw: 0 };
  if (workers) staff(w, unit);
  return unit;
}
function mining(wood = 0, workers = true) {
  const w = kingdom(), mine = stand(w, 'goldmine', depositOf(w, 0, 'gold'), workers);
  Object.assign(w.players[0], { gold: 0, wood });
  return { w, mine };
}

test('mines, quarries and mills start with one Cart that carries 50', () => {
  const w = kingdom();
  const places = [stand(w, 'goldmine', depositOf(w, 0, 'gold')), stand(w, 'quarry', depositOf(w, 0, 'ore')), stand(w, 'lumbermill', w.kingdom!.woods[0])];
  const loads = new Set<number>();
  run(w, 40, () => { for (const place of places) for (const cart of cartsOf(w, place)) if (cart.carrying) loads.add(cart.carrying.amount); });
  for (const place of places) assert.equal(cartsOf(w, place).length, 1, place.kind);
  assert.deepEqual([...loads], [50]);
});

test('a hired Cart is paid for, comes out at once and is replaced like the first; beyond the limit, or with too little wood, it is refused', () => {
  const { w, mine } = mining(149);
  const { cartPrice, cartLimit, replaceSeconds } = w.balance.kingdom.goods;
  assert.deepEqual(cartPrice, { gold: 0, wood: 50, ore: 0 });
  run(w, 0.05);
  assert.equal(applyAction(w, 0, hire(mine.id)), true);
  assert.equal(applyAction(w, 0, hire(mine.id)), true);
  assert.deepEqual([w.players[0].gold, w.players[0].wood], [0, 49], 'paid in wood alone');
  assert.deepEqual(actionRefusal(w, 0, hire(mine.id)), { reason: 'cost', message: 'Need 0 gold, 50 wood and 0 ore' });
  assert.equal(applyAction(w, 0, hire(mine.id)), false);
  assert.equal(w.players[0].wood, 49);
  run(w, 0.1);
  assert.equal(cartsOf(w, mine).length, 3);
  cartsOf(w, mine)[0].hp = 0;
  run(w, replaceSeconds - 1);
  assert.equal(cartsOf(w, mine).length, 2);
  run(w, 2);
  assert.equal(cartsOf(w, mine).length, 3);
  w.players[0].wood = 100000;
  const wood = w.players[0].wood;
  for (let i = 3; i < cartLimit; i++) assert.equal(applyAction(w, 0, hire(mine.id)), true, `Cart ${i + 1}`);
  assert.equal(w.players[0].wood, wood - (cartLimit - 3) * cartPrice.wood);
  assert.equal(reason(w, hire(mine.id)), 'cart-limit');
  assert.equal(applyAction(w, 0, hire(mine.id)), false);
  run(w, 0.1);
  assert.equal(cartsOf(w, mine).length, cartLimit);
});

test('one hired before the first step comes besides the first; only an own, finished producer takes one', () => {
  const { w, mine } = mining(1000);
  assert.equal(applyAction(w, 0, hire(mine.id)), true);
  run(w, 0.1);
  assert.equal(cartsOf(w, mine).length, 2);
  const farm = stand(w, 'farm', { x: mine.x + 60, z: mine.z }, false), site = stand(w, 'quarry', depositOf(w, 0, 'ore'), false);
  site.build = { done: 1, need: 10, paid: { gold: 0, wood: 0, ore: 0 } };
  assert.deepEqual([reason(w, hire(farm.id)), reason(w, hire(site.id)), reason(w, hire(mine.id), 1), reason(w, hire(1e6)), reason(w, { type: 'hireCart' })],
    ['no-carts', 'unfinished', 'not-yours', 'not-yours', 'invalid']);
  assert.equal(reason(createWorld(), hire(1)), 'not-kingdom');
});

test('a full store is on the wire for its owner, who is told once, and for no enemy; a Cart that takes a load clears it', () => {
  const { w, mine } = mining();
  run(w, 1);
  const [cart] = cartsOf(w, mine), hud = () => buildHud(w, 0, ownSelection(w, 0, { ids: [mine.id], regiments: [] })).selection.unit!.producer!;
  const speed = cart.speed;
  assert.deepEqual([hud().full, hud().carts, hud().cartsMax], [undefined, 1, 8]);
  cart.speed = 0;
  run(w, 75);
  assert.equal(mine.store, w.balance.kingdom.goods.limit);
  assert.equal(mine.storeFull, true);
  assert.deepEqual([hud().full, hud().rate], [true, 0]);
  assert.equal(told(w, /The store of your Gold Mine is full and work has stopped\. Hire another Cart\./), 1);
  const sent = (seat: number) => seatSnapshot(w, seat).units.find(u => u.id === mine.id)!;
  assert.equal(sent(0).storeFull, true);
  assert.equal('fullTold' in sent(0), false);
  for (const key of ['storeFull', 'fullTold', 'fleet', 'store']) assert.equal(key in sent(1), false, key);
  // Another Cart takes a load: work goes on, and the store fills again without another word while it has not been half empty.
  cart.speed = speed; w.players[0].wood = 50; w.players[0].notices = [];
  assert.equal(applyAction(w, 0, hire(mine.id)), true);
  run(w, 1);
  assert.equal(mine.storeFull, undefined);
  for (const u of cartsOf(w, mine)) u.speed = 0;
  run(w, 30);
  assert.equal(mine.storeFull, true);
  assert.equal(told(w, /is full/), 0);
});

test('the card of a mine, quarry or mill has Hire a Cart, with its price and how many there are; a Farm\'s has not', () => {
  const { w, mine } = mining(60);
  run(w, 0.1);
  const slot = () => cardSlot(w, 0, { ids: new Set([mine.id]) }, 'hireCart')!;
  assert.deepEqual([slot().key, slot().label, slot().detail, slot().reason], ['e', 'Hire a Cart', '0g / 50w / 0o · 1 of 8', undefined]);
  assert.deepEqual((slot().command as { actions?: GameAction[] }).actions, [hire(mine.id)]);
  assert.equal(applyAction(w, 0, hire(mine.id)), true);
  assert.equal(slot().refusal?.reason, 'cost');
  const farm = stand(w, 'farm', { x: mine.x + 60, z: mine.z }, false);
  assert.equal(cardSlot(w, 0, { ids: new Set([farm.id]) }, 'hireCart'), undefined);
});

test('eight Carts carry all that a fully manned Gold Mine on an own Deposit makes, one does not; from the start opposite eight are too few', t => {
  const play = (own: boolean, all: boolean, minutes: number) => {
    const w = kingdom(), keep = keepOf(w);
    const length = (at: Point) => { let sum = 0, from: Point = at; for (const p of route(from, home(w, 0).heroSpawn, w.map, w.structures, w.units, 0.74)) { sum += Math.hypot(p.x - from.x, p.z - from.z); from = p; } return sum; };
    // The own one, or that of the start opposite: no Deposit of the Map is farther from this Keep.
    const [near, ...others] = w.kingdom!.deposits.filter(d => d.resource === 'gold').sort((a, b) => Math.hypot(a.x - keep.x, a.z - keep.z) - Math.hypot(b.x - keep.x, b.z - keep.z));
    const mine = stand(w, 'goldmine', own ? near : others.at(-1)!), { cartLimit, limit } = w.balance.kingdom.goods;
    w.players[0].wood = 100000;
    if (all) while (fleetOf(w, mine) < cartLimit) assert.equal(applyAction(w, 0, hire(mine.id)), true);
    w.players[0].gold = 0;
    run(w, 0.05);
    const way = length(cartsOf(w, mine)[0]);
    let most = 0, full = 0;
    run(w, minutes * 60, () => { most = Math.max(most, mine.store!); if (mine.store! >= limit) full++; });
    return { way, most, full: full * 0.05, gold: w.players[0].gold, limit };
  };
  const many = play(true, true, 10), one = play(true, false, 4), far = play(false, true, 15);
  t.diagnostic(`${many.way.toFixed(0)} m: with eight Carts the store was never over ${many.most.toFixed(0)}, ${many.gold} gold in 10 minutes; with one it stood full for ${one.full.toFixed(0)} s of the first four`);
  t.diagnostic(`${far.way.toFixed(0)} m: with eight Carts it stood full for ${far.full.toFixed(0)} s of 15 minutes, ${far.gold} gold`);
  assert.ok(many.way < 120 && far.way > 600, `${many.way.toFixed(0)} and ${far.way.toFixed(0)} m`);
  assert.ok(many.most < many.limit, `${many.most}`);
  assert.ok(one.full > 60, `${one.full}`);
  assert.ok(far.full > 300, `${far.full}`);
});

test('a computer player hires Carts for a store that runs over half full, and none while a lost one is to come or one finds no way', () => {
  const setUp = () => {
    const settings = defaultSettings();
    settings.mode = 'kingdom'; settings.slots[0].controller = 'ai';
    const w = lit(createWorld(settings)), mine = stand(w, 'goldmine', depositOf(w, 0, 'gold'));
    run(w, 1);
    w.aiEnabled = true; w.players[0].gold = 500;
    return { w, mine };
  };
  const { w, mine } = setUp();
  mine.store = 90; run(w, 1.5);
  assert.equal(fleetOf(w, mine), 1);
  mine.store = 110; run(w, 3);
  assert.equal(fleetOf(w, mine), 2);
  assert.equal(cartsOf(w, mine).length, 2);
  for (const hold of ['lost', 'blocked'] as const) {
    const { w, mine } = setUp(), [cart] = cartsOf(w, mine);
    if (hold === 'lost') cart.hp = 0;
    else { placeUnit(w, cart, { x: keepOf(w).x + 25, z: keepOf(w).z }); cart.speed = 0; cart.cartRun = { blocked: true, look: w.time + 100 }; }
    run(w, 0.05); mine.store = 150; run(w, 3);
    assert.equal(fleetOf(w, mine), 1, hold);
  }
});
