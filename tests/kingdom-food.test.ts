import assert from 'node:assert/strict';
import test from 'node:test';
import { damageUnit } from '../src/game/combat';
import { actionRefusal, applyAction, buildHud, cardSlot, createWorld, ownSelection, spawn, step, type GameAction, type Unit, type World } from '../src/game/core';
import { isFinished, stepFood, troopCap } from '../src/game/kingdom';
import { unitDefinition, type Kind } from '../src/game/units';
import { worldSnapshot } from '../src/network/delta';
import { seatSnapshot } from '../src/network/seat-snapshot';
import { kingdom, nearFor, put, rich, spot, stand, startOf } from './fixtures/kingdom-base';
import { lit } from './fixtures/lit';
import { staff } from './fixtures/workers';

// Kingdom mode (ADR 0016): Farms make food while builders work there, everybody eats, and a seat with none goes hungry.

const run = (w: World, seconds: number, each?: () => void) => { for (let i = 0; i < Math.round(seconds / 0.05); i++) { step(w, 0.05); each?.(); } };
function until(w: World, limit: number, done: () => boolean): number {
  const from = w.time;
  while (!done()) { assert.ok(w.time - from < limit, `not done within ${limit} s`); step(w, 0.05); }
  return w.time - from;
}
const act = (w: World, action: GameAction, seat = 0) => assert.equal(applyAction(w, seat, action), true, `${action.type}: ${actionRefusal(w, seat, action)?.reason}`);
const told = (w: World, text: RegExp) => (w.players[0].notices ?? []).filter(n => text.test(n)).length;
const hudOf = (w: World, ...units: Unit[]) => buildHud(w, 0, ownSelection(w, 0, { ids: units.map(u => u.id), regiments: [] }));
const food = (w: World) => hudOf(w).food!;
const near = (a: number, b: number, text: string, by = 0.2) => assert.ok(Math.abs(a - b) <= by, `${text}: ${a}, wanted ${b}`);
/** Seat 0 with a Keep and its first builder, in a World where everybody eats and everything is seen. */
function town() {
  const fresh = kingdom(), eats = fresh.balance.kingdom.food.eats, w = lit(fresh); rich(w);
  w.balance.kingdom.food.eats = { ...eats };
  const keep = put(w, 'keep'), builder = w.units.find(u => u.team === 0 && u.kind === 'builder')!;
  // The others have their Keeps, so that the match goes on.
  for (const seat of [1, 2, 3]) stand(w, 'base', startOf(w, seat).x, startOf(w, seat).z, seat);
  return { w, keep, builder };
}
/** Men of one kind who stand by the Keep. */
const men = (w: World, kind: Kind, count: number) => Array.from({ length: count }, (_, i) => stand(w, kind, startOf(w).x + 22 + i % 8 * 2, startOf(w).z + 22 + Math.floor(i / 8) * 2));

test('a Farm makes 60, 90 and 120 food a minute with one, two and three at work, straight into the stock, and none without', () => {
  for (const [count, minute] of [[0, 0], [1, 60], [2, 90], [3, 120]]) {
    const { w } = town(), farm = put(w, 'farm');
    for (const kind of Object.keys(w.balance.kingdom.food.eats) as (keyof typeof w.balance.kingdom.food.eats)[]) w.balance.kingdom.food.eats[kind] = 0;
    staff(w, farm, count); step(w, 0.05);
    assert.equal(food(w).made, minute);
    w.players[0].food = 0; run(w, 30);
    near(w.players[0].food!, minute / 2, `${count} workers`);
    assert.equal(w.units.filter(u => u.producer === farm.id).length, 0, 'no Cart');
  }
});

test('a seat starts with 100 food and holds at most 200', () => {
  const { w } = town();
  assert.equal(kingdom().players[0].food, 100);
  assert.deepEqual([food(w).stock, food(w).capacity], [100, 200]);
  staff(w, put(w, 'farm')); w.players[0].food = 199.5;
  run(w, 5);
  assert.equal(w.players[0].food, 200);
});

test('every living builder and troop eats its share a minute; the hero, Carts and Caravans nothing', () => {
  const each: Partial<Record<Kind, number>> = { builder: 10, footman: 8, archer: 8, musketeer: 8, knight: 12, ram: 16, catapult: 16, hero: 0, cart: 0, caravan: 0 };
  const { w } = town(), base = food(w).eaten;
  assert.equal(base, 10, 'the first builder');
  for (const [kind, eats] of Object.entries(each) as [Kind, number][]) {
    const one = spawn(w, 0, kind, startOf(w), unitDefinition(kind).category === 'troop' ? 0 : -1);
    assert.equal(food(w).eaten - base, eats, kind);
    one.hp = 0;
    assert.equal(food(w).eaten, base, `a dead ${kind}`);
  }
  men(w, 'footman', 5); w.players[0].food = 100;
  run(w, 60);
  near(w.players[0].food!, 100 - 50, 'a minute of 5 footmen and a builder');
});

test('the troop cap is fifty for all, with or without Farms', () => {
  const { w } = town();
  assert.equal(troopCap(w), 50);
  const farm = put(w, 'farm'); assert.equal(troopCap(w), 50);
  farm.hp = 0; run(w, 0.1);
  assert.equal(hudOf(w).troops!.cap, 50);
  assert.deepEqual(Object.keys(w.balance.kingdom.troops).sort(), ['builders', 'max', 'queue']);
});

test('the hungry lose health by the share of the need not met, down to a quarter, and get it back once fed', () => {
  const { w, builder, keep } = town(), soldiers = men(w, 'footman', 10), hurt = men(w, 'knight', 1)[0], hero = w.units.find(u => u.team === 0 && u.kind === 'hero')!;
  const farm = put(w, 'farm'); staff(w, farm, 1);
  // 10 footmen, a knight and two builders eat 112; one worker makes 60.
  const share = 1 - 60 / 112;
  w.players[0].food = 0; hurt.hp = hurt.maxHp * 0.5;
  run(w, 20);
  const lost = (u: Unit) => 1 - u.hp / u.maxHp;
  near(lost(soldiers[0]), 0.1 * share, 'after 20 s', 0.002); near(lost(builder), 0.1 * share, 'a builder', 0.002);
  assert.deepEqual([lost(hero), lost(keep), lost(farm)], [0, 0, 0]);
  run(w, 600);
  for (const u of [...soldiers, builder, hurt]) near(u.hp / u.maxHp, 0.25, u.kind, 0.001);
  assert.ok(soldiers.every(u => u.hp > 0));
  // One already below a quarter loses nothing.
  soldiers[1].hp = soldiers[1].maxHp * 0.1; run(w, 10);
  near(soldiers[1].hp / soldiers[1].maxHp, 0.1, 'below the floor', 1e-6);
  staff(w, farm, 2); for (const u of soldiers.slice(2)) u.hp = 0;
  run(w, 10);
  assert.ok(w.players[0].food! > 0 && lost(soldiers[0]) > 0.6, 'slowly');
  run(w, 200);
  near(lost(soldiers[0]), 0, 'fed again', 0.001);
  near(hurt.hp / hurt.maxHp, 0.5, 'a wound from before stays', 0.001);
});

test('what an enemy took does not come back with food, and hunger kills nobody', () => {
  const { w } = town(), soldier = men(w, 'footman', 1)[0], foe = w.units.find(u => u.team === 1 && u.kind === 'hero')!;
  w.players[0].food = 0; run(w, 20);
  const before = soldier.hp;
  damageUnit(w, soldier, foe, 30);
  const dealt = before - soldier.hp;
  assert.ok(dealt > 0);
  w.players[0].food = 200;
  run(w, 60);
  near(soldier.hp, soldier.maxHp - dealt, 'only the wound is left', 0.01);
});

test('nobody new is trained by the hungry but a builder where there is none; one begun is finished', () => {
  const { w, keep, builder } = town(), barracks = put(w, 'barracks'); men(w, 'footman', 3);
  const train = (building: Unit, kind: Kind, count = 1): GameAction => ({ type: 'train', building: building.id, kind, count });
  act(w, train(barracks, 'footman', 2)); run(w, 2);
  w.players[0].food = 0;
  assert.deepEqual(actionRefusal(w, 0, train(barracks, 'footman')), { reason: 'hungry', message: 'Your people are hungry: put builders to work on a Farm' });
  assert.equal(actionRefusal(w, 0, train(keep, 'builder'))?.reason, 'hungry');
  assert.equal(cardSlot(w, 0, ownSelection(w, 0, { ids: [barracks.id], regiments: [] }), 'train:footman')!.refusal!.reason, 'hungry');
  run(w, 60);
  assert.equal(w.units.filter(u => u.team === 0 && u.kind === 'footman' && u.hp > 0).length, 4, 'the one begun');
  assert.deepEqual([barracks.queue!.length, barracks.training!.done], [1, 0], 'the next waits');
  builder.hp = 0;
  act(w, train(keep, 'builder'));
  until(w, 40, () => w.units.some(u => u.team === 0 && u.kind === 'builder' && u.hp > 0));
  assert.equal(w.players[0].food, 0);
  w.players[0].food = 200;
  until(w, 60, () => !barracks.queue);
  // With nothing in stock but enough made, nobody is hungry.
  staff(w, put(w, 'farm')); step(w, 0.05); w.players[0].food = 0;
  assert.equal(actionRefusal(w, 0, train(barracks, 'footman')), null);
});

test('the seat is told before its food runs out and when it has, each at most once in a minute', () => {
  const { w } = town(); men(w, 'footman', 10);
  // 90 a minute is eaten.
  w.players[0].food = 100; run(w, 20);
  assert.equal(told(w, /food will run out/), 0);
  until(w, 10, () => told(w, /food will run out/) === 1);
  near(w.players[0].food!, 67.5, 'with 45 s left');
  assert.match(w.players[0].notices![0], /run out in 45 seconds/);
  until(w, 60, () => told(w, /are hungry/) === 1);
  assert.equal(told(w, /food will run out/), 1);
  // It has a little and none again, many times.
  for (let i = 0; i < 10; i++) { w.players[0].food = 2; run(w, 4); }
  assert.deepEqual([told(w, /are hungry/), told(w, /food will run out/)], [1, 1]);
  w.players[0].food = 200; run(w, 1);
  w.players[0].food = 0; run(w, 30);
  assert.equal(told(w, /are hungry/), 2);
});

test('the HUD and the Farm\'s panel and card show food; the wire carries it to nobody else, and a classic match has none', () => {
  const { w } = town(), farm = put(w, 'farm'); staff(w, farm, 2); men(w, 'footman', 2); run(w, 0.1);
  assert.deepEqual(food(w), { stock: 100, capacity: 200, made: 90, eaten: 46 });
  const hud = hudOf(w, farm);
  assert.deepEqual(hud.selection.unit!.producer, { resource: 'food', rate: 1.5, workers: 2, workersMax: 3 });
  assert.match(cardSlot(w, 0, ownSelection(w, 0, { ids: [farm.id], regiments: [] }), 'callWorker')!.description!, /makes food only for those at work/);
  assert.match(unitDefinition('farm').hud.role!, /food/);
  assert.equal(buildHud(w, 1, ownSelection(w, 1, undefined)).food!.eaten, 10, 'each seat its own');
  for (const seat of [0, 1]) assert.ok(!/"food|"starved/.test(JSON.stringify(seatSnapshot(w, seat).players) + JSON.stringify(seatSnapshot(w, seat).units)));
  assert.ok(!/"food|"starved/.test(JSON.stringify(worldSnapshot(w).players)));
  const classic = createWorld();
  assert.equal(classic.players[0].food, undefined);
  assert.equal('food' in buildHud(classic, 0, ownSelection(classic, 0, undefined)), false);
  const before = structuredClone(classic.players); stepFood(classic, 1);
  assert.deepEqual(classic.players, before);
});

test('one builder and the starting stock lead to a Keep, a Farm, a mine and five builders without anybody going hungry', t => {
  const w = kingdom(); w.aiEnabled = false;
  for (const seat of [1, 2, 3]) stand(w, 'base', startOf(w, seat).x, startOf(w, seat).z, seat);
  const own = (kind: string) => w.units.filter(u => u.team === 0 && u.kind === kind && u.hp > 0), start = w.time;
  const times: string[] = [], mark = (what: string) => times.push(`${what} ${Math.round(w.time - start)} s`);
  const build = (building: string, ids: number[]): Unit => {
    const id = w.nextId, point = building === 'goldmine' ? nearFor(w, building) : spot(w, building, nearFor(w, building));
    act(w, { type: 'build', building, point, yaw: 0, ids });
    until(w, 90, () => w.units.some(u => u.id >= id && u.team === 0 && u.build));
    return w.units.find(u => u.id >= id && u.team === 0 && u.build)!;
  };
  let least = Infinity;
  const watch = () => { least = Math.min(least, w.players[0].food!); };
  const wait = (limit: number, done: () => boolean) => { const from = w.time; while (!done()) { assert.ok(w.time - from < limit); step(w, 0.05); watch(); } };
  const first = own('builder')[0], keep = build('keep', [first.id]);
  wait(90, () => isFinished(keep)); mark('keep');
  act(w, { type: 'train', building: keep.id, kind: 'builder', count: 4 });
  const farm = build('farm', [first.id]);
  wait(60, () => isFinished(farm)); mark('farm');
  assert.equal(first.post, farm.id);
  wait(60, () => own('builder').length >= 3);
  const [a, b] = own('builder').filter(u => u !== first);
  const mine = build('goldmine', [a.id]); wait(90, () => isFinished(mine)); mark('mine');
  wait(60, () => own('builder').length === 5); mark('five builders');
  act(w, { type: 'work', ids: [b.id], target: farm.id });
  wait(300, () => w.time - start >= 300);
  t.diagnostic(`${times.join(', ')}; least food ${least.toFixed(0)}, at five minutes ${JSON.stringify(food(w))}`);
  assert.ok(least > 0 && !told(w, /hungry/));
});
