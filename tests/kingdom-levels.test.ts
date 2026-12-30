import assert from 'node:assert/strict';
import test from 'node:test';
import {
  actionRefusal, applyAction, buildHud, cardActions, commandCard, commandId, ownSelection, step,
  type CardContext, type GameAction, type Unit, type World,
} from '../src/game/core';
import { buildingLevel, kingdomBuildings, stepSight } from '../src/game/kingdom';
import { quantize, SnapshotDecoder, SnapshotEncoder, worldSnapshot } from '../src/network/delta';
import { seatSnapshot } from '../src/network/seat-snapshot';
import { lit } from './fixtures/lit';
import { kingdom, own, put, rich, stand, startOf } from './fixtures/kingdom-base';

// Kingdom mode (ADR 0018): troop buildings have levels 1 to 3, each needing its Keep Tier.

const LEVELLED = ['barracks', 'archeryrange', 'gunsmith', 'stables'];
const run = (w: World, seconds: number) => { for (let i = 0; i < Math.round(seconds / 0.05); i++) step(w, 0.05); };
/** Each building type's Branch in these tests; kingdom-branches.test.ts covers the choice. */
const BRANCH: Record<string, string> = { barracks: 'pikeman', archeryrange: 'longbowman', gunsmith: 'sharpshooter', stables: 'lancer' };
const up = (building: Unit): GameAction => ({ type: 'upgradeBuilding', building: building.id, ...building.kind in BRANCH && { branch: BRANCH[building.kind] } });
const cancel = (building: Unit): GameAction => ({ type: 'cancelUpgrade', building: building.id });
const stock = (w: World) => [w.players[0].gold, w.players[0].wood, w.players[0].ore];
const give = (w: World, amount = 10000) => Object.assign(w.players[0], { gold: amount, wood: amount, ore: amount });
function doAction(w: World, action: GameAction) {
  assert.equal(applyAction(w, 0, action), true, `${action.type}: ${actionRefusal(w, 0, action)?.reason}`);
}
function refused(w: World, action: GameAction, code: string, message?: string, seat = 0) {
  const before = JSON.stringify([w.players, w.units]);
  assert.equal(applyAction(w, seat, action), false, JSON.stringify(action));
  assert.equal(actionRefusal(w, seat, action)?.reason, code);
  if (message) assert.equal(actionRefusal(w, seat, action)?.message, message);
  assert.equal(JSON.stringify([w.players, w.units]), before, 'a refused action changed the World');
}
/** What a building needs standing before it may be placed. */
const NEEDS: Record<string, string> = { archeryrange: 'lumbermill', gunsmith: 'quarry', stables: 'farm' };
/** A rich Kingdom World at this Tier with a finished building of each of these kinds. */
function base(tier = 3, ...ids: string[]) {
  const w = lit(kingdom()); rich(w, tier);
  const buildings = ids.map(id => { if (NEEDS[id]) put(w, NEEDS[id]); return put(w, id); });
  step(w, 0.05);
  return { w, buildings };
}
const ctxOf = (...units: Unit[]): CardContext => ({ ids: new Set(units.map(u => u.id)) });
const card = (w: World, ...units: Unit[]) => commandCard(w, 0, ctxOf(...units));
const slot = (w: World, id: string, ...units: Unit[]) => card(w, ...units).find(s => commandId(s.command) === id);

test('the four troop buildings are level 1 once built; no other building has a level', () => {
  assert.deepEqual(kingdomBuildings().filter(b => b.levels).map(b => b.id), LEVELLED);
  const { w, buildings } = base(3, ...LEVELLED, 'siegeworkshop', 'farm');
  assert.deepEqual(buildings.map(b => b.level), [1, 1, 1, 1, undefined, undefined]);
  assert.equal(own(w, 'base')[0].level, undefined);
  for (const other of buildings.slice(4)) refused(w, up(other), 'no-levels', 'That building has no levels');
  refused(w, up(own(w, 'base')[0]), 'no-levels');
});

test('an unfinished building has no level and cannot be upgraded', () => {
  const { w, buildings: [barracks] } = base(3, 'barracks');
  delete barracks.level;
  barracks.build = { done: 0, need: 35, paid: { gold: 0, wood: 0, ore: 0 } };
  step(w, 0.05);
  assert.equal(barracks.level, undefined);
  refused(w, up(barracks), 'unfinished', 'That building is not finished');
});

test('each level needs its Keep Tier, from Balance its price and time, paid when ordered', () => {
  for (const id of LEVELLED) {
    const { w, buildings: [building] } = base(1, id);
    const spec = w.balance.kingdom.levels[id as 'barracks'];
    refused(w, up(building), 'needs-tier', 'Needs a Tier 2 Keep');
    w.players[0].tier = 2; give(w, 0);
    const two = spec['2'].cost, three = spec['3'].cost;
    refused(w, up(building), 'cost', `Need ${two.gold} gold, ${two.wood} wood and ${two.ore} ore`);
    give(w, 1000);
    doAction(w, up(building));
    assert.deepEqual(stock(w), [1000 - two.gold, 1000 - two.wood, 1000 - two.ore]);
    assert.deepEqual(building.upgrade, { to: 2, remaining: spec['2'].time, total: spec['2'].time });
    assert.equal(buildingLevel(building), 1);
    refused(w, up(building), 'busy', 'An upgrade is under way');
    run(w, spec['2'].time - 1);
    assert.equal(building.level, 1);
    run(w, 1.1);
    assert.equal(building.level, 2); assert.equal(building.upgrade, undefined);
    assert.ok(w.players[0].notices!.some(n => n.endsWith('has reached level 2.')), id);
    refused(w, up(building), 'needs-tier', 'Needs a Tier 3 Keep');
    w.players[0].tier = 3; give(w, 1000);
    doAction(w, up(building));
    assert.deepEqual(stock(w), [1000 - three.gold, 1000 - three.wood, 1000 - three.ore]);
    run(w, spec['3'].time + 0.1);
    assert.equal(building.level, 3);
    refused(w, up(building), 'max-level', 'It is at the highest level');
  }
});

test('buildings are upgraded one by one, each paying for itself', () => {
  const { w, buildings: [first, second] } = base(3, 'barracks', 'barracks');
  const { cost, time } = w.balance.kingdom.levels.barracks['2'];
  give(w, 1000);
  doAction(w, up(first));
  run(w, time + 0.1);
  assert.deepEqual([first.level, second.level], [2, 1]);
  doAction(w, up(second));
  assert.deepEqual(stock(w), [1000 - 2 * cost.gold, 1000 - 2 * cost.wood, 1000 - 2 * cost.ore]);
});

test('refusals: whose it is, the mode, damage, and nothing to cancel', () => {
  const { w, buildings: [barracks] } = base(3, 'barracks');
  refused(w, up(barracks), 'not-yours', undefined, 1);
  refused(w, { type: 'upgradeBuilding', building: 999999 }, 'not-yours');
  refused(w, cancel(barracks), 'not-upgrading', 'Nothing is being upgraded there');
  barracks.hp -= 1;
  refused(w, up(barracks), 'damaged', 'Repair it first');
});

test('damage does not stop an upgrade; destroyed, nothing is paid back; built again it is level 1', () => {
  const { w, buildings: [barracks] } = base(3, 'barracks');
  doAction(w, up(barracks));
  barracks.hp = 1;
  run(w, w.balance.kingdom.levels.barracks['2'].time + 0.1);
  assert.equal(barracks.level, 2);
  barracks.hp = barracks.maxHp;
  doAction(w, up(barracks));
  const before = stock(w);
  barracks.hp = 0;
  run(w, 0.1);
  assert.deepEqual(stock(w), before);
  refused(w, up(barracks), 'not-yours');
  const again = put(w, 'barracks');
  run(w, 0.05);
  assert.equal(again.level, 1); assert.equal(again.upgrade, undefined);
});

test('cancelling pays the whole price back; so does demolishing while it upgrades, and built again it is level 1', () => {
  const { w, buildings: [barracks] } = base(3, 'barracks');
  give(w, 1000);
  doAction(w, up(barracks));
  run(w, 10);
  doAction(w, cancel(barracks));
  assert.deepEqual(stock(w), [1000, 1000, 1000]);
  assert.equal(barracks.upgrade, undefined); assert.equal(barracks.level, 1);
  doAction(w, up(barracks));
  run(w, w.balance.kingdom.levels.barracks['2'].time + 0.1);
  give(w, 1000);
  doAction(w, up(barracks));
  doAction(w, { type: 'demolish', id: barracks.id });
  assert.deepEqual(stock(w), [1000, 1000, 1000]);
  const again = put(w, 'barracks');
  run(w, 0.05);
  assert.equal(again.level, 1);
});

test('it trains nothing while it upgrades: orders queue, what was begun waits and goes on', () => {
  const { w, buildings: [, barracks] } = base(3, 'farm', 'barracks');
  doAction(w, { type: 'train', building: barracks.id, kind: 'footman' });
  run(w, 5);
  const done = barracks.training!.done;
  doAction(w, up(barracks));
  doAction(w, { type: 'train', building: barracks.id, kind: 'footman' });
  run(w, w.balance.kingdom.levels.barracks['2'].time - 1);
  assert.equal(barracks.training!.done, done);
  assert.deepEqual(barracks.queue, ['footman', 'footman']);
  assert.equal(own(w, 'footman').length, 0);
  run(w, 1.1 + w.balance.kingdom.training.footman.time - done);
  assert.equal(own(w, 'footman').length, 1);
});

test('a full queue is refused while upgrading as always', () => {
  const { w, buildings: [barracks] } = base(3, 'barracks');
  doAction(w, up(barracks));
  const most = w.balance.kingdom.troops.queue;
  barracks.queue = Array(most).fill('footman'); barracks.training = { done: 0, total: 12 };
  refused(w, { type: 'train', building: barracks.id, kind: 'footman' }, 'queue-full');
});

test('the card: Upgrade with price, Tier and what it gives; Cancel upgrade while it runs; the HUD says the level', () => {
  const { w, buildings: [barracks, other, siege] } = base(1, 'barracks', 'barracks', 'siegeworkshop');
  const first = slot(w, 'upgradeBuilding:pikeman', barracks)!;
  const { cost, time } = w.balance.kingdom.levels.barracks['2'];
  assert.deepEqual([first.key, first.icon, first.label, first.detail], ['s', 'troop:pikeman', 'Upgrade: Pikeman', `${cost.gold}g / ${cost.wood}w / ${cost.ore}o · ${time}s`]);
  assert.match(first.description!, /Needs a Tier 2 Keep\. It trains nothing while it upgrades\. The choice holds for the whole match\.$/);
  assert.equal(first.reason, 'Needs a Tier 2 Keep');
  assert.equal(slot(w, 'cancelUpgrade', barracks), undefined);
  assert.equal(slot(w, 'upgradeBuilding', siege), undefined);

  w.players[0].tier = 3;
  assert.deepEqual(cardActions(w, 0, ctxOf(barracks, other), 'upgradeBuilding:pikeman'), [up(barracks)]);
  doAction(w, up(barracks));
  assert.deepEqual(cardActions(w, 0, ctxOf(barracks, other), 'upgradeBuilding'), [{ type: 'upgradeBuilding', building: other.id }], 'the one that is not upgrading');
  assert.deepEqual(cardActions(w, 0, ctxOf(barracks, other), 'cancelUpgrade'), [cancel(barracks)]);
  assert.deepEqual(cardActions(w, 0, ctxOf(barracks, other), 'train:footman'), [{ type: 'train', building: other.id, kind: 'footman' }], 'recruits go where they are made');
  const running = slot(w, 'cancelUpgrade', barracks)!;
  assert.deepEqual([running.key, running.icon, running.label, running.detail], ['f', 'command:cancelUpgrade', 'Cancel upgrade', `${cost.gold}g / ${cost.wood}w / ${cost.ore}o back`]);
  const busy = slot(w, 'upgradeBuilding', barracks)!;
  assert.deepEqual([busy.label, busy.reason], ['Upgrade to level 2', 'An upgrade is under way']);
  for (const units of [[barracks], [other]]) {
    const keys = card(w, ...units).map(s => s.key);
    assert.equal(new Set(keys).size, keys.length, 'unique keys');
  }
  const info = (u: Unit) => buildHud(w, 0, ownSelection(w, 0, { ids: [u.id], regiments: [] })).selection.unit!;
  assert.equal(info(barracks).level, 1);
  assert.deepEqual(info(barracks).upgrade, { to: 2, remaining: time, total: time });
  barracks.level = 3; delete barracks.upgrade;
  assert.equal(info(barracks).level, 3);
  assert.equal(info(siege).level, undefined);
  const max = slot(w, 'upgradeBuilding', barracks)!;
  assert.deepEqual([max.label, max.detail, max.reason], ['Maximum level', undefined, 'It is at the highest level']);
});

test('the wire: level and upgrade in the snapshot and the delta', () => {
  const { w, buildings: [barracks] } = base(3, 'barracks');
  const encoder = new SnapshotEncoder(), decoder = new SnapshotDecoder();
  const at = (world: World) => world.units.find(u => u.id === barracks.id)!;
  const first = encoder.next(w);
  decoder.full(JSON.parse(encoder.full(w)), first);
  assert.equal(at(decoder.world!).level, 1);
  const send = () => {
    const seq = encoder.next(w), { base: from, patch, fx } = JSON.parse(encoder.delta()!);
    assert.ok(decoder.delta(seq, from, patch, fx));
  };
  doAction(w, up(barracks));
  send();
  const time = w.balance.kingdom.levels.barracks['2'].time;
  assert.deepEqual(at(decoder.world!).upgrade, { to: 2, remaining: time, total: time });
  run(w, time + 0.1);
  send();
  assert.equal(at(decoder.world!).level, 2); assert.equal(at(decoder.world!).upgrade, undefined);
  assert.deepEqual(at(decoder.world!), at(quantize(worldSnapshot(w)) as unknown as World));
});

test('an enemy who sees the building sees its level and that it upgrades, and remembers them', () => {
  const w = kingdom(); rich(w);
  const barracks = put(w, 'barracks');
  step(w, 0.05);
  doAction(w, up(barracks));
  const seen = () => seatSnapshot(w, 1).units.find(u => u.id === barracks.id);
  assert.equal(seen(), undefined);
  const scout = stand(w, 'footman', barracks.x, barracks.z + 20, 1);
  stepSight(w);
  assert.equal(seen()!.level, 1);
  assert.deepEqual(seen()!.upgrade, barracks.upgrade);
  scout.x = startOf(w, 1).x; scout.z = startOf(w, 1).z; w.step = (w.step ?? 0) + 1; w.time += 0.05;
  stepSight(w);
  barracks.level = 2; delete barracks.upgrade;
  assert.equal(seen()!.remembered, true);
  assert.equal(seen()!.level, 1, 'as last seen');
});
