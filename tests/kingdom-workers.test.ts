import assert from 'node:assert/strict';
import test from 'node:test';
import { damageUnit } from '../src/game/combat';
import { actionRefusal, applyAction, boxDistance, buildHud, cardSlot, createWorld, distance, ownSelection, placeUnit, step, type GameAction, type Point, type Unit, type World } from '../src/game/core';
import { buildingBox, isFinished, kingdomPressActions, workersOf } from '../src/game/kingdom';
import { statsFor } from '../src/game/units';
import { quantize, worldSnapshot } from '../src/network/delta';
import { seatSnapshot } from '../src/network/seat-snapshot';
import { kingdom, nearFor, own, put, rich, spot, stand, startOf } from './fixtures/kingdom-base';
import { lit } from './fixtures/lit';
import { staff } from './fixtures/workers';

// Kingdom mode (ADR 0016): mines, quarries, mills and Farms work only for the builders at work beside them.

const run = (w: World, seconds: number, each?: () => void) => { for (let i = 0; i < Math.round(seconds / 0.05); i++) { step(w, 0.05); each?.(); } };
function until(w: World, limit: number, done: () => boolean): number {
  const from = w.time;
  while (!done()) { assert.ok(w.time - from < limit, `not done within ${limit} s`); step(w, 0.05); }
  return w.time - from;
}
const act = (w: World, action: GameAction, seat = 0) => assert.equal(applyAction(w, seat, action), true, `${action.type}: ${actionRefusal(w, seat, action)?.reason}`);
const work = (men: Unit[], target: Unit): GameAction => ({ type: 'work', ids: men.map(u => u.id), target: target.id });
const reason = (w: World, action: GameAction, seat = 0) => actionRefusal(w, seat, action)?.reason ?? null;
const told = (w: World, text: RegExp, seat = 0) => (w.players[seat].notices ?? []).filter(n => text.test(n)).length;
const hudOf = (w: World, unit: Unit) => buildHud(w, 0, ownSelection(w, 0, { ids: [unit.id], regiments: [] }));
const slotOf = (w: World, unit: Unit, id: string) => cardSlot(w, 0, ownSelection(w, 0, { ids: [unit.id], regiments: [] }), id)!;
function press(w: World, unit: Unit, id: string) {
  const { command } = slotOf(w, unit, id);
  assert.equal(command.type, 'kingdom');
  if (command.type === 'kingdom') for (const action of kingdomPressActions(command, {})) act(w, action);
}
/** Seat 0 with a Keep and `men` builders beside it, the first the one it starts with, and nothing else. */
function town(men = 1) {
  const w = lit(kingdom()); rich(w);
  const keep = put(w, 'keep'), at = w.units.find(u => u.team === 0 && u.kind === 'builder')!, builders = [at];
  while (builders.length < men) builders.push(stand(w, 'builder', at.x + 1.6 * builders.length, at.z));
  return { w, keep, builders };
}
const producer = (w: World, id = 'goldmine') => { const unit = put(w, id); return unit; };
/** What the store gains in ten seconds with no Cart to empty it. */
function made(w: World, unit: Unit) {
  w.balance.kingdom.goods.carts = 0;
  for (const u of w.units) if (u.producer === unit.id) u.hp = 0;
  unit.store = 0; run(w, 10);
  return unit.store;
}
const place = (w: World, building: string, ids?: number[]): Unit => {
  const id = w.nextId;
  act(w, { type: 'build', building, point: spot(w, building, nearFor(w, building)), yaw: 0, ids });
  return w.units.find(u => u.id === id)!;
};
const near = (a: number, b: number, text: string) => assert.ok(Math.abs(a - b) < 0.05, `${text}: ${a}, wanted ${b}`);

test('a producer makes nothing without workers, and half, three quarters and all of its rate with one, two and three', () => {
  for (const [id, resource] of [['goldmine', 'gold'], ['quarry', 'ore'], ['lumbermill', 'wood']] as const) for (const count of [0, 1, 2, 3]) {
    const { w } = town(), unit = producer(w, id), rate = w.balance.kingdom.goods.rate[resource];
    staff(w, unit, count);
    near(made(w, unit), rate * [0, 0.5, 0.75, 1][count] * 10, `${id} with ${count}`);
    assert.deepEqual(w.balance.kingdom.goods.rate, { gold: 3.6, wood: 3.6, ore: 2.4 });
  }
});

test('ordered to a mine a builder walks there, stands at his own place out of the Carts\' way, and works; on his way he makes nothing', t => {
  const { w, builders } = town(3), mine = producer(w);
  act(w, work(builders, mine));
  assert.deepEqual(builders.map(u => u.post), [mine.id, mine.id, mine.id]);
  step(w, 0.05);
  assert.equal(mine.store, 0); assert.ok(builders.every(u => !u.working));
  until(w, 90, () => builders.every(u => u.working));
  const box = buildingBox(w, mine)!, places = builders.map(u => ({ x: u.x, z: u.z }));
  for (const [i, u] of builders.entries()) {
    assert.ok(boxDistance(u, box) <= w.balance.kingdom.work.reach);
    assert.ok(Math.abs(Math.atan2(Math.sin(u.facing - Math.atan2(mine.x - u.x, mine.z - u.z)), Math.cos(u.facing - Math.atan2(mine.x - u.x, mine.z - u.z)))) < 0.01, 'faces it');
    for (const other of builders.slice(i + 1)) assert.ok(distance(u, other) >= 1, 'a place each');
  }
  // The Carts come and go beside them and nobody is pushed off his place or shut out.
  let closest = Infinity;
  const twoMinutes = () => {
    const gold = w.players[0].gold;
    run(w, 120, () => {
      assert.ok(builders.every(u => u.working));
      for (const cart of w.units) if (cart.producer === mine.id && cart.haul === 'loading') closest = Math.min(closest, ...builders.map(u => distance(u, cart)));
    });
    return w.players[0].gold - gold;
  };
  // The one Cart it starts with, then with three hired: all that three workers make, 432, in loads of 50.
  const alone = twoMinutes();
  w.players[0].gold += 150;
  for (let i = 0; i < 3; i++) act(w, { type: 'hireCart', building: mine.id });
  const hired = twoMinutes();
  t.diagnostic(`two minutes: ${alone} gold with one Cart, ${hired} with four`);
  assert.ok(alone >= 100 && hired >= 350, `${alone}, ${hired} gold`);
  const bodies = statsFor(w, 'cart').radius + statsFor(w, 'builder').radius;
  assert.ok(closest > bodies + 0.3, `a Cart loads ${closest.toFixed(1)} m from a worker`);
  builders.forEach((u, i) => assert.ok(distance(u, places[i]) < 0.5, 'stands still'));
  assert.equal(told(w, /no way/), 0);
});

test('a full mine refuses more; of several the nearest fill its places; other buildings and other seats\' are as they were', () => {
  const { w, keep, builders } = town(5), mine = producer(w), barracks = put(w, 'barracks');
  staff(w, mine, 1);
  assert.equal(reason(w, work(builders, mine)), null);
  act(w, work(builders, mine));
  assert.equal(workersOf(w, mine).length, 3);
  const nearest = [...builders].sort((a, b) => distance(a, mine) - distance(b, mine)).slice(0, 2);
  assert.ok(nearest.every(u => u.post === mine.id));
  const left = builders.filter(u => u.post === undefined);
  assert.deepEqual(actionRefusal(w, 0, work(left, mine)), { reason: 'full', message: 'That Gold Mine has all its workers' });
  assert.equal(applyAction(w, 0, work(left, mine)), false);
  assert.equal(reason(w, work(nearest, mine)), null, 'those who are there may be sent there');
  for (const done of [keep, barracks]) assert.equal(reason(w, work(left, done)), 'nothing-to-do');
  const theirs = stand(w, 'goldmine', 60, 60, 1);
  assert.equal(reason(w, work(left, theirs)), 'not-yours');
  w.players[1].alliance = w.players[0].alliance;
  assert.equal(reason(w, work(left, theirs)), 'nothing-to-do', 'an ally\'s has no place for him');
});

test('those who finish a mine take its places, and those who repair a damaged one', () => {
  const { w, builders } = town(4), mine = place(w, 'goldmine', builders.map(u => u.id));
  until(w, 120, () => isFinished(mine));
  assert.equal(workersOf(w, mine).length, 3);
  assert.equal(builders.filter(u => u.post === undefined && u.job === undefined).length, 1);
  until(w, 30, () => workersOf(w, mine).every(u => u.working));
  for (const u of builders) act(w, { type: 'order', ids: [u.id], order: 'hold' });
  assert.equal(workersOf(w, mine).length, 0);
  mine.hp -= 100;
  act(w, work([builders[0]], mine));
  assert.deepEqual([builders[0].job, builders[0].post], [mine.id, undefined], 'repairs first');
  until(w, 60, () => builders[0].post === mine.id);
  assert.equal(mine.hp, mine.maxHp);
  // Those who finish anything else stand idle as before.
  const barracks = place(w, 'barracks', [builders[1].id]);
  until(w, 120, () => isFinished(barracks));
  assert.deepEqual([builders[1].post, builders[1].job], [undefined, undefined]);
});

test('a Farm has places of work as a mine has', () => {
  const { w, keep, builders } = town(5), farm = place(w, 'farm', [builders[0].id]);
  until(w, 120, () => isFinished(farm));
  assert.equal(builders[0].post, farm.id, 'he who finished it');
  act(w, { type: 'rallyPoint', source: keep.id, point: { x: farm.x, z: farm.z } });
  act(w, work([builders[1]], farm));
  press(w, farm, 'callWorker');
  assert.equal(workersOf(w, farm).length, 3);
  assert.equal(slotOf(w, farm, 'callWorker').refusal!.reason, 'full');
  assert.equal(reason(w, work([builders.find(u => u.post === undefined)!], farm)), 'full');
  until(w, 60, () => workersOf(w, farm).every(u => u.working));
  for (const u of workersOf(w, farm)) act(w, { type: 'order', ids: [u.id], order: 'hold' });
  run(w, 21);
  assert.deepEqual([farm.noWorkers, told(w, /Farm has no workers/)], [true, 1]);
});

test('any other order ends a post, and so do the end of the mine and the death of the worker', () => {
  const orders: ((w: World, u: Unit) => GameAction)[] = [
    (w, u) => ({ type: 'order', ids: [u.id], order: 'move', point: startOf(w) }), (_w, u) => ({ type: 'order', ids: [u.id], order: 'hold' }),
    (w, u) => ({ type: 'build', building: 'farm', point: spot(w, 'farm'), yaw: 0, ids: [u.id] }),
  ];
  for (const order of orders) {
    const { w } = town(), mine = producer(w), [worker] = staff(w, mine, 1);
    run(w, 1); assert.equal(worker.working, true);
    act(w, order(w, worker));
    assert.equal(worker.post, undefined); assert.equal(worker.postAfter, undefined);
    step(w, 0.05);
    assert.equal(mine.noWorkers, true);
  }
  const { w } = town(), mine = producer(w), [a, b] = staff(w, mine, 2), enemy = w.units.find(u => u.team === 1 && u.kind === 'hero')!;
  run(w, 1);
  damageUnit(w, a, enemy, 1e6); run(w, 0.1);
  assert.deepEqual(workersOf(w, mine).map(u => u.id), [b.id]);
  assert.equal(hudOf(w, mine).selection.unit!.producer!.rate, 1.8);
  damageUnit(w, mine, enemy, 1e6); run(w, 0.1);
  assert.equal(b.post, undefined);
  assert.ok(distance(b, b.goal) < 0.1);
});

test('a builder who cannot get to the mine gives the post up, and the owner is told once', () => {
  const { w, keep, builders: [builder] } = town(), mine = producer(w);
  for (const [dx, dz, yaw] of [[0, 24, 0], [0, -24, 0], [24, 0, Math.PI / 2], [-24, 0, Math.PI / 2]]) stand(w, 'farm', keep.x + dx, keep.z + dz).footprint = { halfWidth: 26, halfDepth: 2, yaw };
  const inside = { x: keep.x + 17, z: keep.z };
  placeUnit(w, builder, inside); builder.goal = { x: builder.x, z: builder.z };
  w.players[0].notices = [];
  for (let i = 0; i < 2; i++) {
    act(w, work([builder], mine));
    until(w, 20, () => builder.post === undefined);
  }
  assert.equal(told(w, /cannot get to the Gold Mine/), 1);
});

test('called to build by an order that names nobody, a free builder goes first; a worker goes only if none is free, and comes back', () => {
  const { w, builders: [free] } = town(), mine = producer(w), [worker] = staff(w, mine, 1);
  run(w, 0.5);
  const first = place(w, 'barracks');
  assert.deepEqual([free.job, worker.post], [first.id, mine.id]);
  const second = place(w, 'barracks');
  assert.deepEqual([worker.job, worker.post, worker.postAfter], [second.id, undefined, mine.id]);
  until(w, 150, () => isFinished(second));
  assert.deepEqual([worker.post, worker.postAfter], [mine.id, undefined]);
  until(w, 60, () => !!worker.working);
  // Named, he has left for good.
  const third = place(w, 'barracks', [worker.id]);
  until(w, 150, () => isFinished(third));
  assert.deepEqual([worker.post, worker.postAfter], [undefined, undefined]);
});

test('a called worker whose place has been taken, or whose building is cancelled, is not lost', () => {
  const { w, builders: [other] } = town(), mine = producer(w), [worker] = staff(w, mine, 1);
  act(w, { type: 'order', ids: [other.id], order: 'hold' });
  other.job = undefined;
  const busy = place(w, 'barracks', [other.id]), site = place(w, 'barracks');
  assert.equal(worker.postAfter, mine.id);
  act(w, { type: 'cancelBuild', id: site.id });
  step(w, 0.05);
  assert.equal(worker.post, mine.id, 'back at once');
  const again = place(w, 'barracks');
  assert.equal(worker.job, again.id);
  staff(w, mine, 3);
  until(w, 150, () => isFinished(again));
  assert.deepEqual([worker.post, worker.postAfter], [undefined, undefined]);
  assert.ok(busy);
});

test('called to look at unseen ground, a worker keeps his post in mind until the plan is over', () => {
  const w = kingdom(); rich(w);
  w.aiEnabled = false;
  const start = startOf(w), keep = stand(w, 'base', start.x, start.z), mine = stand(w, 'goldmine', start.x + 40, start.z);
  assert.ok(keep);
  const [worker] = staff(w, mine, 1);
  for (const u of own(w, 'builder')) if (u !== worker) u.hp = 0;
  run(w, 0.1);
  let action: GameAction | undefined;
  for (let away = 100; away < 200 && !action; away += 5) for (const turn of [0, 0.2, -0.2, 0.4, -0.4]) {
    const angle = Math.atan2(-start.z, -start.x) + turn, point: Point = { x: start.x + Math.cos(angle) * away, z: start.z + Math.sin(angle) * away };
    const candidate: GameAction = { type: 'build', building: 'farm', point, yaw: 0 };
    if (reason(w, candidate) === null) { action = candidate; break; }
  }
  act(w, action!);
  assert.ok(worker.plan); assert.deepEqual([worker.post, worker.postAfter], [undefined, mine.id]);
  act(w, { type: 'cancelBuild', id: worker.id });
  step(w, 0.05);
  assert.deepEqual([worker.post, worker.postAfter], [mine.id, undefined]);
  act(w, action!);
  until(w, 150, () => own(w, 'farm').length === 1);
  assert.equal(worker.postAfter, mine.id, 'he builds it first');
  until(w, 60, () => worker.post === mine.id);
});

test('the Keep\'s Rally Point on a mine sends new builders to work while it has places; the next stand beside it', () => {
  const { w, keep } = town(), mine = producer(w);
  staff(w, mine, 2);
  act(w, { type: 'rallyPoint', source: keep.id, point: { x: mine.x, z: mine.z } });
  const [point] = buildHud(w, 0, ownSelection(w, 0, undefined)).rallyPoints!;
  assert.equal(point.workplace, mine.id);
  assert.ok(boxDistance(point, buildingBox(w, mine)!) > 0, 'troops, who share it, have ground to stand on');
  const before = new Set(own(w, 'builder').map(u => u.id));
  act(w, { type: 'train', building: keep.id, kind: 'builder', count: 2 });
  until(w, 60, () => own(w, 'builder').length === before.size + 2);
  const [first, second] = own(w, 'builder').filter(u => !before.has(u.id));
  assert.deepEqual([first.post, second.post], [mine.id, undefined]);
  until(w, 90, () => !!first.working && distance(second, second.goal) < 0.5);
  assert.ok(boxDistance(second, buildingBox(w, mine)!) < 20);
  // Set anywhere else, or cleared, it is an ordinary one again.
  act(w, { type: 'rallyPoint', source: keep.id, point: { x: keep.x, z: keep.z } });
  assert.deepEqual([w.players[0].rally, w.players[0].rallyWork], [undefined, undefined]);
});

test('thirty builders, who take no room of the troops, at 50 gold and 12 seconds', () => {
  const { w, keep } = town(29);
  const cap = hudOf(w, keep).troops!;
  assert.deepEqual([cap.have, hudOf(w, keep).builders!.limit], [0, 30]);
  const gold = w.players[0].gold;
  act(w, { type: 'train', building: keep.id, kind: 'builder' });
  assert.equal(w.players[0].gold, gold - 50);
  assert.equal(reason(w, { type: 'train', building: keep.id, kind: 'builder' }), 'cap');
  near(until(w, 20, () => own(w, 'builder').length === 30), 12, 'seconds');
});

test('a seat with a Keep and no builder can always train one, for what it has, and gets back only that', () => {
  const { w, keep, builders: [last] } = town(), train: GameAction = { type: 'train', building: keep.id, kind: 'builder' }, p = w.players[0];
  p.gold = 7;
  assert.equal(reason(w, train), 'cost', 'not while he lives');
  last.hp = 0; run(w, 0.1);
  assert.match(slotOf(w, keep, 'train:builder').detail!, /^7g/);
  assert.equal(reason(w, { ...train, count: 2 } as GameAction), 'cost', 'only one');
  act(w, train);
  assert.equal(p.gold, 0);
  assert.equal(reason(w, train), 'cost', 'the next is at full price');
  p.gold = 50; act(w, train);
  act(w, { type: 'cancelTrain', building: keep.id, index: 1 });
  assert.equal(p.gold, 50);
  act(w, { type: 'cancelTrain', building: keep.id, index: 0 });
  assert.equal(p.gold, 57, 'the 7 really paid');
  p.gold = 0; act(w, train);
  until(w, 20, () => own(w, 'builder').length === 1);
  assert.equal(keep.cutPrice, undefined);
  p.gold = 500; own(w, 'builder')[0].hp = 0; run(w, 0.1);
  act(w, train);
  assert.equal(p.gold, 450, 'with enough it costs its price');
});

test('idle builders are those with no job, plan or post who stand', () => {
  const { w, keep, builders: [idle, walking, building] } = town(3), mine = producer(w), [worker] = staff(w, mine, 1);
  act(w, { type: 'order', ids: [walking.id], order: 'move', point: { x: w.map.arena.x, z: w.map.arena.z } });
  place(w, 'barracks', [building.id]);
  step(w, 0.05);
  assert.deepEqual(hudOf(w, keep).builders!.idleIds, [idle.id]);
  assert.deepEqual(hudOf(w, worker).selection.unit!.job, { id: mine.id, name: 'Gold Mine', task: 'work' });
});

test('the card and the HUD of a mine: workers, the rate now, calling one and sending one away', () => {
  const { w, builders } = town(4), mine = producer(w), info = () => hudOf(w, mine).selection.unit!.producer!;
  step(w, 0.05);
  assert.deepEqual([info().workers, info().workersMax, info().rate], [0, 3, 0]);
  assert.equal(slotOf(w, mine, 'sendWorker').refusal!.reason, 'no-workers');
  const nearest = [...builders].sort((a, b) => distance(a, mine) - distance(b, mine) || a.id - b.id)[0];
  press(w, mine, 'callWorker');
  assert.equal(nearest.post, mine.id);
  assert.deepEqual([info().workers, info().rate], [1, 0], 'he is on his way');
  press(w, mine, 'callWorker'); press(w, mine, 'callWorker');
  until(w, 90, () => info().rate === 3.6);
  assert.match(slotOf(w, mine, 'callWorker').detail!, /3 of 3/);
  assert.equal(slotOf(w, mine, 'callWorker').refusal!.reason, 'full');
  press(w, mine, 'sendWorker'); step(w, 0.05);
  assert.deepEqual([info().workers, info().rate], [2, 2.7]);
  for (const u of w.units) if (u.kind === 'builder' && u.team === 0 && u.post === undefined) u.hp = 0;
  assert.equal(slotOf(w, mine, 'callWorker').refusal!.reason, 'no-builder');
});

test('Call a builder on a site takes a worker when nobody is free, and he goes back afterwards', () => {
  const { w, builders: [builder] } = town(), mine = producer(w), barracks = place(w, 'barracks', [builder.id]);
  act(w, work([builder], mine));
  press(w, barracks, 'callBuilder');
  assert.deepEqual([builder.job, builder.postAfter], [barracks.id, mine.id]);
  until(w, 150, () => builder.post === mine.id);
  assert.ok(isFinished(barracks));
});

test('a mine without workers is marked, and its owner told once after twenty seconds, and again only after it has had one', () => {
  const { w, builders: [builder] } = town(), mine = producer(w), text = /Gold Mine has no workers/;
  w.players[0].notices = [];
  run(w, 19.5);
  assert.deepEqual([mine.noWorkers, told(w, text)], [true, 0]);
  run(w, 60);
  assert.equal(told(w, text), 1);
  act(w, work([builder], mine)); step(w, 0.05);
  assert.equal(mine.noWorkers, undefined);
  until(w, 90, () => !!builder.working);
  act(w, { type: 'order', ids: [builder.id], order: 'hold' });
  run(w, 19);
  assert.deepEqual([mine.noWorkers, told(w, text)], [true, 1]);
  run(w, 2);
  assert.equal(told(w, text), 2);
});

test('an enemy who sees a mine and its workers is sent no post and no staffing; an ally is, and a classic match has neither', () => {
  const { w } = town(), mine = producer(w), [worker, called] = staff(w, mine, 2), empty = put(w, 'lumbermill');
  called.postAfter = mine.id; delete called.post; called.job = empty.id; empty.hp -= 100;
  step(w, 0.05);
  const seen = (seat: number, id: number) => (JSON.parse(JSON.stringify(quantize(seatSnapshot(w, seat)))) as World).units.find(u => u.id === id)!;
  assert.deepEqual([seen(0, worker.id).post, seen(0, called.id).postAfter, seen(0, empty.id).noWorkers], [mine.id, mine.id, true]);
  assert.equal(seen(1, worker.id).working, true, 'what he sees him do');
  for (const u of [worker, called, mine, empty]) for (const key of ['post', 'postAfter', 'noWorkers', 'staffing', 'job'] as const) assert.equal(key in seen(1, u.id), false, `${u.kind}.${key}`);
  assert.equal('staffing' in seen(0, empty.id), false, 'the server\'s own notes');
  w.players[1].alliance = w.players[0].alliance;
  assert.equal(seen(1, worker.id).post, mine.id);
  const classic = createWorld();
  run(classic, 5);
  assert.doesNotMatch(JSON.stringify(worldSnapshot(classic)), /"(post|postAfter|noWorkers|staffing|rallyWork)"/);
});
