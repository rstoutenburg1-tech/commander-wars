import assert from 'node:assert/strict';
import { lit } from './fixtures/lit';
import { staff } from './fixtures/workers';
import test from 'node:test';
import { startRout } from '../src/game/combat';
import {
  actionRefusal, applyAction, bodyFits, buildHud, createWorld, defaultSettings, distance, home, ownSelection, spawn, step,
  type GameAction, type Point, type Unit, type World,
} from '../src/game/core';
import { buildRefusal, freePlaces, isFinished, kingdomBuildings, LONG_WAR_NOTICE, resourceMadeBy, troopCap } from '../src/game/kingdom';
import { refreshStats, statsFor, unitDefinition, type Kind } from '../src/game/units';
import { quantize, SnapshotDecoder, SnapshotEncoder, worldSnapshot } from '../src/network/delta';

// Kingdom mode (ADR 0016): training troops and builders, Keep Tiers and the Workshop.

const kingdom = () => lit(createWorld({ ...defaultSettings(), mode: 'kingdom' }));
const rich = (w: World) => { for (const p of w.players) p.gold = p.wood = p.ore = 10000; };
const run = (w: World, seconds: number, each?: () => void) => { for (let i = 0; i < Math.round(seconds / 0.05); i++) { step(w, 0.05); each?.(); } };
function until(w: World, limit: number, done: () => boolean): number {
  const from = w.time;
  while (!done()) { assert.ok(w.time - from < limit, `not done within ${limit} s`); step(w, 0.05); }
  return w.time - from;
}
const start = (w: World, team = 0) => w.kingdom!.starts[team];
const depositOf = (w: World, team: number, resource: 'gold' | 'ore') => w.kingdom!.deposits.find(d => d.id.startsWith(`deposit-${team}-`) && d.resource === resource)!;
const woodsOf = (w: World, team: number) => w.kingdom!.woods.find(p => p.id.startsWith(`woods-${team}-`))!;
function nearFor(w: World, building: string, seat: number): Point {
  return building === 'lumbermill' ? woodsOf(w, seat) : building === 'goldmine' ? depositOf(w, seat, 'gold') : building === 'quarry' ? depositOf(w, seat, 'ore') : start(w, seat);
}
function spot(w: World, building: string, near: Point, seat = 0, from = 0): Point {
  for (let ring = from; ring <= 200; ring += 3) for (let i = 0; i < Math.max(1, ring); i += 2) {
    const angle = i / Math.max(1, ring) * Math.PI * 2, at = { x: near.x + ring * Math.cos(angle), z: near.z + ring * Math.sin(angle) };
    if (!buildRefusal(w, seat, building, at, 0)) return at;
  }
  throw new Error(`no spot for ${building} near ${near.x}, ${near.z}`);
}
const unitsAfter = (w: World, id: number) => w.units.filter(u => u.id >= id);
/** Places a building through the player's action and finishes it at once, whatever it needs or costs. For set-up only. */
function put(w: World, building: string, seat = 0, from = 0): Unit {
  const p = w.players[seat], stock = { gold: p.gold, wood: p.wood, ore: p.ore, tier: p.tier }, id = w.nextId;
  Object.assign(p, { gold: 10000, wood: 10000, ore: 10000, tier: 3 });
  assert.equal(applyAction(w, seat, { type: 'build', building, point: spot(w, building, nearFor(w, building, seat), seat, from), yaw: 0 }), true, building);
  Object.assign(p, stock);
  const unit = w.units.find(u => u.id === id)!;
  delete unit.build; unit.hp = unit.maxHp;
  for (const u of w.units) if (u.job === id) delete u.job;
  return unit;
}
function doAction(w: World, action: GameAction, seat = 0) {
  assert.equal(applyAction(w, seat, action), true, `${action.type}: ${actionRefusal(w, seat, action)?.reason}`);
}
const reason = (w: World, action: GameAction, seat = 0) => actionRefusal(w, seat, action)?.reason ?? null;
function refused(w: World, action: GameAction, code: string, seat = 0) {
  const before = JSON.stringify([w.players, w.units]);
  assert.equal(applyAction(w, seat, action), false, JSON.stringify(action));
  assert.equal(reason(w, action, seat), code, JSON.stringify(action));
  assert.ok(actionRefusal(w, seat, action)!.message.length > 0);
  assert.equal(JSON.stringify([w.players, w.units]), before, 'a refused action changed the World');
}
const train = (w: World, building: Unit, kind: string, count?: number, seat = 0) => doAction(w, { type: 'train', building: building.id, kind, count }, seat);
const troops = (w: World, team = 0, kind?: string) => w.units.filter(u => u.team === team && u.hp > 0 && unitDefinition(u.kind).category === 'troop' && (!kind || u.kind === kind));
const builders = (w: World, team = 0) => w.units.filter(u => u.team === team && u.hp > 0 && u.kind === 'builder');
const stock = (w: World, seat = 0) => [w.players[seat].gold, w.players[seat].wood, w.players[seat].ore];
/** A Keep, two Farms and a Barracks, rich. */
function base() {
  const w = kingdom(); rich(w);
  const keep = put(w, 'keep'), farms = [put(w, 'farm'), put(w, 'farm')], barracks = put(w, 'barracks');
  return { w, keep, farms, barracks };
}
const finishNext = (w: World, building: Unit) => { building.training!.done = building.training!.total; step(w, 0.05); };

test('the start stock and the refusals of train, in order', () => {
  const fresh = kingdom();
  assert.deepEqual(stock(fresh), [300, 300, 100]);
  const classic = createWorld();
  refused(classic, { type: 'train', building: 1, kind: 'footman' }, 'not-kingdom');
  refused(classic, { type: 'cancelTrain', building: 1, index: 0 }, 'not-kingdom');
  refused(classic, { type: 'buildingRegiment', id: 1, index: 0 }, 'not-kingdom');

  const { w, barracks, keep } = base(), t = (building: number, kind: string, count?: number): GameAction => ({ type: 'train', building, kind, count });
  for (const count of [0, 6, 1.5]) refused(w, t(barracks.id, 'footman', count), 'invalid');
  refused(w, t(999999, 'footman'), 'not-yours');
  refused(w, t(builders(w)[0].id, 'footman'), 'not-yours');
  refused(w, t(barracks.id, 'footman'), 'not-yours', 1);
  barracks.build = { done: 0, need: 35, paid: { gold: 0, wood: 0, ore: 0 } };
  refused(w, t(barracks.id, 'archer'), 'unfinished');
  delete barracks.build;
  w.players[0].gold = 0;
  refused(w, t(barracks.id, 'archer'), 'cannot-train');
  refused(w, t(barracks.id, 'nonsense'), 'cannot-train');
  const siege = put(w, 'siegeworkshop');
  refused(w, t(siege.id, 'ram'), 'needs-tier');
  w.players[0].tier = 2;
  refused(w, t(siege.id, 'catapult'), 'needs-tier');
  // Cap before queue and cost.
  for (let i = 0; i < 49; i++) spawn(w, 0, 'footman', { x: keep.x + 30 + i % 9, z: keep.z + 30 + Math.floor(i / 9) }, 0);
  refused(w, t(barracks.id, 'footman', 2), 'cap');
  for (const u of troops(w)) u.hp = 0;
  barracks.queue = Array<Kind>(9).fill('footman'); barracks.training = { done: 0, total: 12 };
  for (let i = 0; i < 3; i++) put(w, 'farm');
  refused(w, t(barracks.id, 'footman', 2), 'queue-full');
  refused(w, t(barracks.id, 'footman'), 'cost');
  w.players[0].gold = 90; w.players[0].wood = 20;
  delete barracks.queue; delete barracks.training;
  refused(w, t(barracks.id, 'footman', 3), 'cost');
  train(w, barracks, 'footman', 2);
  assert.deepEqual(stock(w).slice(0, 2), [0, 0]);
  refused(w, { type: 'cancelTrain', building: barracks.id, index: 2 }, 'not-queued');
  refused(w, { type: 'cancelTrain', building: barracks.id, index: -1 }, 'not-queued');
  refused(w, { type: 'cancelTrain', building: barracks.id, index: 0 }, 'not-yours', 1);
  refused(w, { type: 'buildingRegiment', id: keep.id, index: 0 }, 'cannot-train');
  refused(w, { type: 'buildingRegiment', id: barracks.id, index: 99 }, 'invalid');
  refused(w, { type: 'buildingRegiment', id: barracks.id, index: 1 }, 'not-yours', 1);
  refused(w, { type: 'rallyPoint', source: put(w, 'farm').id, point: home(w, 0).rally }, 'not-production');
  refused(w, { type: 'rallyPoint', source: barracks.id, point: home(w, 0).rally }, 'not-owned', 1);
});

test('each building trains its own kind and nothing else, and it comes out', () => {
  const w = kingdom(); rich(w);
  const keep = put(w, 'keep');
  for (let i = 0; i < 3; i++) put(w, 'farm');
  const expected: Record<string, Kind[]> = { keep: ['builder'], barracks: ['footman'], archeryrange: ['archer'], gunsmith: ['musketeer'], stables: ['knight'], siegeworkshop: ['ram', 'catapult'] };
  const buildings = new Map<string, Unit>([['keep', keep]]);
  for (const id of ['lumbermill', 'quarry', 'barracks', 'archeryrange', 'gunsmith', 'stables', 'siegeworkshop', 'workshop', 'market']) buildings.set(id, put(w, id));
  w.players[0].tier = 3;
  const kinds: Kind[] = ['builder', 'footman', 'archer', 'musketeer', 'knight', 'ram', 'catapult'];
  for (const [id, building] of buildings) for (const kind of kinds) {
    assert.equal(reason(w, { type: 'train', building: building.id, kind }), expected[id]?.includes(kind) ? null : 'cannot-train', `${id} ${kind}`);
  }
  for (const [id, list] of Object.entries(expected)) for (const kind of list) {
    const building = buildings.get(id)!, price = w.balance.kingdom.training[kind as 'footman'], next = w.nextId, before = stock(w);
    train(w, building, kind);
    assert.deepEqual(before.map((n, i) => n - stock(w)[i]), [price.cost.gold, price.cost.wood, price.cost.ore], kind);
    const seconds = until(w, price.time + 2, () => !building.queue);
    assert.ok(Math.abs(seconds - price.time) < 0.2, `${kind} took ${seconds}`);
    const [recruit] = unitsAfter(w, next).filter(u => u.kind === kind);
    assert.ok(recruit, kind);
    assert.ok(distance(recruit, building) < 30, kind);
    assert.ok(bodyFits(recruit, statsFor(w, kind).radius, w.map, w.structures, w.units), kind);
    assert.equal(recruit.order, 'move');
    assert.equal(building.training, undefined);
  }
});

test('the queue works one at a time in order; cancel and demolish pay back in full; a destroyed building pays nothing', () => {
  const w = kingdom(); rich(w);
  put(w, 'keep'); for (let i = 0; i < 3; i++) put(w, 'farm');
  const siege = put(w, 'siegeworkshop');
  w.players[0].tier = 3; w.players[0].gold = w.players[0].wood = w.players[0].ore = 1000;
  train(w, siege, 'ram'); train(w, siege, 'catapult', 2);
  assert.deepEqual(siege.queue, ['ram', 'catapult', 'catapult']);
  assert.deepEqual(stock(w), [1000 - 80 - 280, 1000 - 120 - 280, 1000 - 80]);
  run(w, 10);
  assert.ok(Math.abs(siege.training!.done - 10) < 0.2);
  const hud = () => buildHud(w, 0, ownSelection(w, 0, { ids: [siege.id], regiments: [] })).selection.unit!;
  assert.deepEqual(hud().training!.queue.map(e => e.kind), ['ram', 'catapult', 'catapult']);
  assert.equal(hud().joinsRegiment, 4);
  // Cancelling a later one leaves the first at work; cancelling the first starts the next anew.
  doAction(w, { type: 'cancelTrain', building: siege.id, index: 2 });
  assert.ok(siege.training!.done > 9);
  assert.deepEqual(stock(w), [1000 - 80 - 140, 1000 - 120 - 140, 960]);
  doAction(w, { type: 'cancelTrain', building: siege.id, index: 0 });
  assert.deepEqual(siege.queue, ['catapult']); assert.deepEqual(siege.training, { done: 0, total: 35 });
  assert.deepEqual(stock(w), [860, 860, 960]);
  train(w, siege, 'ram');
  run(w, 35.2);
  assert.equal(troops(w, 0, 'catapult').length, 1); assert.equal(troops(w, 0, 'ram').length, 0);
  assert.deepEqual(siege.queue, ['ram']);
  train(w, siege, 'ram', 2);
  const before = stock(w);
  doAction(w, { type: 'demolish', id: siege.id });
  assert.deepEqual(stock(w), [before[0] + 240, before[1] + 360, before[2]]);
  const barracks = put(w, 'barracks');
  train(w, barracks, 'footman', 3);
  const paid = stock(w), count = troops(w).length;
  barracks.hp = 0; run(w, 15);
  assert.deepEqual(stock(w), paid); assert.equal(troops(w).length, count);
});

test('queued troops count against the cap; one finished with no room waits, told once, and nothing is lost', () => {
  const w = kingdom(); rich(w);
  put(w, 'keep');
  const barracks = put(w, 'barracks'), range = (put(w, 'lumbermill'), put(w, 'archeryrange'));
  assert.equal(troopCap(w), 50);
  // Thirty are there already, so that there is room for twenty more.
  const there = Array.from({ length: 30 }, (_, i) => spawn(w, 0, 'footman', { x: start(w).x + 40 + i % 6 * 2, z: start(w).z + 40 + Math.floor(i / 6) * 2 }, 0));
  for (let i = 0; i < 2; i++) train(w, barracks, 'footman', 5);
  train(w, range, 'archer', 5); train(w, range, 'archer', 4);
  refused(w, { type: 'train', building: range.id, kind: 'archer', count: 2 }, 'cap');
  train(w, range, 'archer');
  refused(w, { type: 'train', building: range.id, kind: 'archer' }, 'cap');
  // Eight more come than were counted on.
  for (let i = 0; i < 8; i++) there.push(spawn(w, 0, 'footman', { x: start(w).x + 40 + i * 2, z: start(w).z + 52 }, 0));
  w.players[0].notices = [];
  run(w, 200);
  assert.equal(troops(w).length, 50);
  const left = (barracks.queue?.length ?? 0) + (range.queue?.length ?? 0);
  assert.equal(left, 8);
  assert.ok(barracks.roomWait || range.roomWait);
  assert.equal(w.players[0].notices!.filter(n => /waiting for room/.test(n)).length, 1);
  const waiting = barracks.roomWait ? barracks : range;
  assert.equal(buildHud(w, 0, ownSelection(w, 0, { ids: [waiting.id], regiments: [] })).selection.unit!.training!.waiting, true);
  for (const u of there.slice(0, 8)) u.hp = 0;
  run(w, 120);
  assert.equal(troops(w).length, 50);
  assert.equal(barracks.queue, undefined); assert.equal(range.queue, undefined);
  assert.equal(barracks.roomWait, undefined);
});

test('the Keep trains builders up to twenty, the queued ones counted, apart from the troop cap', () => {
  const { w, keep } = base();
  assert.equal(builders(w).length, 1);
  for (let i = 0; i < 15; i++) spawn(w, 0, 'builder', { x: keep.x + 20 + i % 5 * 1.5, z: keep.z + 20 + Math.floor(i / 5) * 1.5 }, -1);
  refused(w, { type: 'train', building: keep.id, kind: 'builder', count: 5 }, 'cap');
  train(w, keep, 'builder', 4);
  refused(w, { type: 'train', building: keep.id, kind: 'builder' }, 'cap');
  run(w, 49);
  assert.equal(builders(w).length, 20);
  assert.ok(builders(w).every(u => u.regiment === -1));
  builders(w)[0].hp = 0;
  train(w, keep, 'builder');
  keep.hp = 0;
  const left = stock(w);
  run(w, 20);
  assert.equal(builders(w).length, 19);
  assert.deepEqual(stock(w), left);
});

test('recruits join their building\'s Regiment and walk to its Rally Point, else the Keep\'s, else the muster point', () => {
  const { w, keep, barracks } = base();
  const range = (put(w, 'lumbermill'), put(w, 'archeryrange'));
  assert.equal(barracks.musterRegiment, 0); assert.equal(range.musterRegiment, 1);
  const came = (building: Unit) => { const id = w.nextId; finishNext(w, building); return unitsAfter(w, id).find(u => u.kind !== 'cart')!; };
  const near = (u: Unit, p: Point) => assert.ok(distance(u.goal, p) < 6, `goal ${u.goal.x},${u.goal.z} not near ${p.x},${p.z}`);
  train(w, barracks, 'footman', 3);
  const first = came(barracks);
  assert.equal(first.regiment, 0); near(first, home(w, 0).rally);
  const second = came(barracks);
  assert.ok(distance(first.goal, second.goal) >= 1, 'two recruits sent to one spot');
  // The Keep's Rally Point, then the building's own.
  /** A ground point near `p` that the source takes as a Rally Point. */
  const rallyNear = (source: Unit, p: Point) => {
    for (let ring = 8; ring < 60; ring += 3) for (let i = 0; i < 16; i++) {
      const at = { x: p.x + Math.cos(i / 16 * Math.PI * 2) * ring, z: p.z + Math.sin(i / 16 * Math.PI * 2) * ring };
      if (!reason(w, { type: 'rallyPoint', source: source.id, point: at })) return at;
    }
    throw new Error('no ground for a Rally Point');
  };
  const keepPoint = rallyNear(keep, home(w, 0).rally), own = rallyNear(barracks, { x: keepPoint.x - 14, z: keepPoint.z });
  doAction(w, { type: 'rallyPoint', source: keep.id, point: keepPoint });
  near(came(barracks), keepPoint);
  doAction(w, { type: 'rallyPoint', source: barracks.id, point: own });
  assert.deepEqual(barracks.rally, own);
  assert.deepEqual(buildHud(w, 0, ownSelection(w, 0, undefined)).rallyPoints, [{ source: keep.id, keep: true, ...keepPoint }, { source: barracks.id, keep: false, ...own }]);
  train(w, barracks, 'footman');
  doAction(w, { type: 'buildingRegiment', id: barracks.id, index: 6 });
  const moved = came(barracks);
  assert.equal(moved.regiment, 6); near(moved, own);
  doAction(w, { type: 'rallyPoint', source: barracks.id, point: { x: barracks.x, z: barracks.z } });
  assert.equal(barracks.rally, undefined);
  train(w, range, 'archer');
  near(came(range), keepPoint);
});

test('recruits come out on the inner side of a wall that runs 1 m from the building, for every kind', () => {
  for (const [id, kind] of [['barracks', 'footman'], ['stables', 'knight'], ['siegeworkshop', 'ram']] as const) {
    const w = kingdom(); rich(w);
    put(w, 'keep'); put(w, 'farm'); put(w, 'farm');
    const building = put(w, id, 0, 40);
    w.players[0].tier = 2;
    // The wall runs across the way from the building to its Rally Point, a metre beyond its side.
    const half = building.footprint!.halfDepth, thick = w.balance.kingdom.walls.thickness;
    const away = building.z > start(w).z ? 1 : -1, line = building.z + away * (half + 1 + thick / 2);
    const wall = spawn(w, 0, 'timberwall', { x: building.x, z: line }, -1);
    wall.footprint = { halfWidth: 30, halfDepth: thick / 2, yaw: 0 };
    building.rally = { x: building.x, z: line + away * 20 };
    train(w, building, kind, 3);
    for (let i = 0; i < 3; i++) {
      const next = w.nextId;
      finishNext(w, building);
      const [recruit] = unitsAfter(w, next);
      assert.ok(recruit, `${kind} did not come out`);
      assert.ok((recruit.z - line) * away < 0, `${kind} came out beyond the wall at ${recruit.x},${recruit.z} (line ${line})`);
    }
  }
});

test('a recruit does not pull a fighting Regiment away, and waits with a routing one until it rallies', () => {
  const { w, barracks } = base();
  const at = home(w, 0).rally, field = { x: at.x + 40, z: at.z + 40 };
  const men = Array.from({ length: 6 }, (_, i) => spawn(w, 0, 'footman', { x: field.x + i * 1.5, z: field.z }, 0));
  const foe = spawn(w, 1, 'footman', { x: field.x + 3, z: field.z + 6 }, 0);
  foe.hp = foe.maxHp = 100000;
  doAction(w, { type: 'order', ids: men.map(u => u.id), order: 'attack', point: { x: foe.x, z: foe.z }, target: foe.id });
  run(w, 4);
  const r = w.regiments.find(r => r.team === 0 && r.index === 0)!, standing = JSON.stringify(r.order), movement = r.movement, goal = { ...r.goal };
  train(w, barracks, 'footman');
  const id = w.nextId;
  finishNext(w, barracks);
  const recruit = unitsAfter(w, id)[0];
  assert.equal(recruit.regiment, 0); assert.equal(recruit.tactical, true); assert.equal(recruit.order, 'move');
  assert.equal(JSON.stringify(r.order), standing); assert.equal(r.movement, movement);
  assert.ok(distance(r.goal, goal) < 3);
  assert.ok(distance(recruit.goal, at) < 6);
  run(w, 3);
  assert.ok(men.every(u => u.hp <= 0 || distance(u, foe) < 15));

  train(w, barracks, 'footman');
  barracks.training!.done = barracks.training!.total;
  startRout(w, r);
  const next = w.nextId;
  step(w, 0.05);
  const late = unitsAfter(w, next)[0];
  assert.equal(late.waiting, true); assert.equal(r.routing, true);
  assert.ok(distance(late.goal, at) < 6);
  until(w, 120, () => !r.routing);
  assert.equal(late.waiting, undefined);
});

test('Keep Tiers: what each needs, the upgrade, and Tier 1 again when the Keep falls', () => {
  const up: GameAction = { type: 'upgradeKeep' };
  const w = kingdom(); rich(w);
  refused(w, up, 'needs-keep');
  const keep = put(w, 'keep');
  w.players[0].gold = 0;
  refused(w, up, 'needs-barracks');
  put(w, 'farm'); put(w, 'barracks');
  refused(w, up, 'cost');
  Object.assign(w.players[0], { gold: 1000, wood: 1000, ore: 1000, bankedXP: 50 });
  doAction(w, up);
  assert.deepEqual(stock(w), [750, 700, 900]);
  assert.deepEqual(keep.upgrade, { to: 2, remaining: 90, total: 90 });
  refused(w, up, 'busy');
  train(w, keep, 'builder');
  run(w, 16);
  assert.equal(builders(w).length, 2);
  assert.deepEqual(buildHud(w, 0, ownSelection(w, 0, { ids: [keep.id], regiments: [] })).selection.unit!.upgrade, keep.upgrade);
  run(w, 75);
  assert.equal(w.players[0].tier, 2); assert.equal(keep.upgrade, undefined); assert.equal(w.players[0].bankedXP, 0);
  assert.ok(w.players[0].notices!.includes('Your Keep has reached Tier 2.'));
  assert.equal(keep.maxHp, statsFor(w, 'base').hp * (1 + w.balance.tuning.hero.baseHpPerTier));

  refused(w, up, 'needs-more-buildings');
  put(w, 'stables');
  refused(w, up, 'needs-more-buildings');
  put(w, 'siegeworkshop');
  rich(w);
  doAction(w, up);
  run(w, 91);
  assert.equal(w.players[0].tier, 3);
  refused(w, up, 'max-tier');

  // The Keep falls: Tier 1, and health keeps its share, so nobody dies and nobody gains.
  const siege = w.units.find(u => u.kind === 'siegeworkshop')!, stables = w.units.find(u => u.kind === 'stables')!;
  const hero = w.units.find(u => u.team === 0 && u.kind === 'hero')!;
  const men = [spawn(w, 0, 'footman', home(w, 0).rally, 0), spawn(w, 0, 'knight', { x: home(w, 0).rally.x + 3, z: home(w, 0).rally.z }, 3)];
  men[0].hp = 1; men[1].hp = men[1].maxHp / 2;
  w.players[0].level = 10; w.players[0].xp = 0; refreshStats(w, 0);
  const before = [...men, hero].map(u => ({ hp: u.hp, share: u.hp / u.maxHp }));
  train(w, siege, 'catapult');
  keep.hp = 0;
  step(w, 0.05);
  assert.equal(w.players[0].tier, 1);
  [...men, hero].forEach((u, i) => { assert.ok(u.hp > 0 && u.hp <= before[i].hp + 1); assert.ok(Math.abs(u.hp / u.maxHp - before[i].share) < 0.01); });
  assert.equal(w.players[0].level, 10);
  assert.ok(isFinished(siege) && isFinished(stables), 'buildings stay');
  refused(w, { type: 'train', building: siege.id, kind: 'ram' }, 'needs-tier');
  refused(w, { type: 'train', building: stables.id, kind: 'knight' }, 'needs-tier');
  assert.equal(buildRefusal(w, 0, 'market', start(w), 0)?.reason, 'needs-keep');
  // What was queued before stays: it was ordered while the Tier stood.
  assert.deepEqual(siege.queue, ['catapult']);
  // A new Keep starts at Tier 1, and an upgrade in progress is lost with it.
  const second = put(w, 'keep', 0, 30);
  rich(w);
  assert.equal(w.players[0].tier, 1);
  assert.equal(buildRefusal(w, 0, 'market', start(w), 0)?.reason, 'needs-tier');
  doAction(w, up);
  second.hp = 0; run(w, 100);
  assert.equal(w.players[0].tier, 1);
});

test('the Workshop gives the seat\'s Tier: one craft and one supply action from start to end', () => {
  const w = kingdom(); rich(w);
  put(w, 'keep'); put(w, 'farm'); put(w, 'barracks');
  const craft = Object.entries(w.balance.items).find(([, item]) => item.cost && (item.tier ?? 1) === 1)!;
  const better = Object.entries(w.balance.items).find(([, item]) => item.cost && item.tier === 2)!;
  const make: GameAction = { type: 'craft', item: craft[0] as 'sword' }, resupply: GameAction = { type: 'support', support: 'resupply' };
  assert.equal(applyAction(w, 0, make), false);
  assert.equal(applyAction(w, 0, resupply), false);
  const workshop = put(w, 'workshop');
  assert.equal(applyAction(w, 0, { type: 'craft', item: better[0] as 'sword' }), false, 'a Tier 2 recipe at Tier 1');
  assert.equal(applyAction(w, 0, { type: 'support', support: 'siege' }), false);
  const gold = w.players[0].gold;
  doAction(w, make);
  assert.equal(w.players[0].gold, gold - craft[1].cost!.gold);
  run(w, craft[1].craftTime! + 0.5);
  assert.equal(w.players[0].items[craft[0] as 'sword'], true); assert.equal(w.players[0].craft, undefined);
  const hero = w.units.find(u => u.team === 0 && u.kind === 'hero')!;
  hero.hp = hero.maxHp / 2;
  const before = hero.hp, wood = w.players[0].wood;
  doAction(w, resupply);
  assert.ok(hero.hp > before); assert.equal(w.players[0].wood, wood - w.balance.support.resupply.cost.wood);
  w.players[0].tier = 2;
  doAction(w, { type: 'support', support: 'siege' });
  assert.ok(w.players[0].siegeUntil > w.time);
  workshop.hp = 0; w.players[0].supportReady.resupply = 0; hero.hp = 1;
  assert.equal(applyAction(w, 0, resupply), false);
});

test('a sensible opening, through actions only, reaches a first army and the higher Tiers', t => {
  const w = kingdom(), p = w.players[0], done: string[] = [], note = (what: string) => done.push(`${what} ${(w.time / 60).toFixed(1)}`);
  const at: Record<string, number> = {};
  type Task = { name: string; also?: true; try: () => (() => boolean) | undefined };
  const act = (action: GameAction) => applyAction(w, 0, action);
  const building = (id: string) => w.units.find(u => u.team === 0 && u.hp > 0 && u.kind === kingdomBuildings().find(b => b.id === id)!.kind);
  const build = (name: string, id = name): Task => ({ name, try: () => {
    // The first builder builds, also when he has taken a place at the mine he has just finished.
    const builder = builders(w).find(u => u.job === undefined);
    if (!builder || reason(w, { type: 'build', building: id, point: start(w) }) === 'cost') return undefined;
    const next = w.nextId;
    if (!act({ type: 'build', building: id, point: spot(w, id, nearFor(w, id, 0)), ids: [builder.id] })) return undefined;
    const site = w.units.find(u => u.id === next)!;
    return () => isFinished(site);
  } });
  const order = (name: string, from: string, kind: string, count: number): Task => ({ name, also: true, try: () => {
    const source = building(from);
    if (!source || !isFinished(source)) return undefined;
    const queuedNow = w.units.reduce((sum, u) => sum + (u.team === 0 && u.hp > 0 ? u.queue?.filter(k => k === kind).length ?? 0 : 0), 0);
    const want = troops(w, 0, kind).length + builders(w).length * Number(kind === 'builder') + queuedNow + count;
    if (!act({ type: 'train', building: source.id, kind, count })) return undefined;
    return () => troops(w, 0, kind).length + builders(w).length * Number(kind === 'builder') >= want;
  } });
  // The other seats build nothing: without this their five minutes would end the match (kingdom-plunder.test.ts).
  w.balance.kingdom.defeat.withoutKeep = Infinity;
  const tier = (to: number): Task => ({ name: `tier ${to}`, try: () => act({ type: 'upgradeKeep' }) ? () => p.tier >= to : undefined });
  const plan: Task[] = [
    build('keep'), order('3 builders', 'keep', 'builder', 2), build('lumbermill'), build('goldmine'), order('5 builders', 'keep', 'builder', 2), build('farm'), build('barracks'),
    order('footmen 3', 'barracks', 'footman', 3), order('footmen 6', 'barracks', 'footman', 3), build('quarry'), order('7 builders', 'keep', 'builder', 2), tier(2), build('archeryrange'),
    build('farm 2', 'farm'), order('archers', 'archeryrange', 'archer', 5), build('gunsmith'), build('stables'), tier(3),
    build('farm 3', 'farm'), order('musketeers', 'gunsmith', 'musketeer', 5), order('knights', 'stables', 'knight', 4), build('siegeworkshop'), order('catapults', 'siegeworkshop', 'catapult', 2),
  ];
  const watching: { name: string; done: () => boolean }[] = [];
  let next = 0, ticks = 0;
  run(w, 1800, () => {
    if (ticks++ % 20) return;
    // Whoever has nothing to do works, where the most places are free.
    for (const u of builders(w)) if (u.post === undefined && u.job === undefined) {
      const to = w.units.filter(m => m.team === 0 && m.hp > 0 && isFinished(m) && resourceMadeBy(m.kind) && freePlaces(w, m)).sort((a, b) => freePlaces(w, b) - freePlaces(w, a) || a.id - b.id)[0];
      if (to) act({ type: 'work', ids: [u.id], target: to.id });
    }
    for (const item of [...watching]) if (item.done()) { note(item.name); at[item.name] = w.time / 60; watching.splice(watching.indexOf(item), 1); }
    for (let wait = plan[next]?.try(); wait; wait = plan[next]?.also ? plan[next].try() : undefined) { watching.push({ name: plan[next].name, done: wait }); next++; }
  });
  t.diagnostic(`minutes: ${done.join(', ')}; at 30 min stock ${stock(w).map(Math.floor).join('/')}, ${troops(w).length} troops`);
  assert.equal(next, plan.length, `stopped before ${plan[next]?.name}`);
  assert.ok(at['footmen 6'] > 3 && at['footmen 6'] < 10, `army at ${at['footmen 6']}`);
  assert.ok(at['tier 2'] < 14, `Tier 2 at ${at['tier 2']}`);
  assert.ok(at['tier 3'] < 25, `Tier 3 at ${at['tier 3']}`);
});

test('ten minutes with four seats training and fighting: no throw, and the decoded World is the server\'s', t => {
  const w = kingdom(); rich(w);
  for (let seat = 0; seat < 4; seat++) {
    for (const id of ['keep', 'farm', 'farm', 'farm', 'lumbermill', 'goldmine', 'quarry', 'barracks', 'archeryrange', 'gunsmith', 'stables', 'siegeworkshop']) { const unit = put(w, id, seat); if (resourceMadeBy(unit.kind)) staff(w, unit); }
    w.players[seat].tier = 3;
  }
  const encoder = new SnapshotEncoder(), decoder = new SnapshotDecoder();
  encoder.next(w); decoder.full(JSON.parse(encoder.full(w)), encoder.seq);
  const send = () => { encoder.next(w); const delta = JSON.parse(encoder.delta()!); assert.ok(decoder.delta(encoder.seq, delta.base, delta.patch, delta.fx)); };
  let ticks = 0, sent = 0, trained = 0, seen = w.nextId;
  run(w, 600, () => {
    if (++ticks % 20 === 0) send();
    if (ticks % 100) return;
    trained += unitsAfter(w, seen).filter(u => unitDefinition(u.kind).category === 'troop').length; seen = w.nextId;
    for (let seat = 0; seat < 4; seat++) {
      for (const source of w.units.filter(u => u.team === seat && u.hp > 0 && u.musterRegiment !== undefined)) {
        const kinds = kingdomBuildings().find(b => b.kind === source.kind)!.trains!;
        applyAction(w, seat, { type: 'train', building: source.id, kind: kinds[sent++ % kinds.length].kind });
      }
      const army = troops(w, seat).map(u => u.id);
      if (ticks % 600 === 0 && army.length) applyAction(w, seat, { type: 'order', ids: army, order: 'advance', point: { x: w.map.arena.x, z: w.map.arena.z } });
    }
  });
  send();
  const full = new SnapshotDecoder().full(quantize(worldSnapshot(w)) as unknown as ReturnType<typeof worldSnapshot>);
  const shape = (world: World) => world.units.map(u => [u.id, u.kind, u.queue, u.training && Math.round(u.training.done), u.roomWait, u.musterRegiment, u.rally, u.upgrade, Math.round(u.x), Math.round(u.z)]);
  assert.deepEqual(shape(decoder.world!), shape(full));
  assert.deepEqual(decoder.world!.players.map(p => [p.tier, p.gold, p.wood, p.ore]), w.players.map(p => [p.tier, p.gold, p.wood, p.ore]));
  assert.ok(trained > 40, `${trained}`);
  t.diagnostic(`${trained} troops trained, ${w.units.filter(u => unitDefinition(u.kind).category === 'troop' && u.hp > 0).length} alive`);
});

test('a long war: troops take longer and longer to train, for everybody, also those in work; builders and prices do not change', () => {
  const w = kingdom(), other = kingdom(), { from, full, most } = w.balance.kingdom.longWar, base = w.balance.kingdom.training.footman.time;
  assert.ok(from >= 1200 && full > from && most > 1);
  rich(w); w.aiEnabled = false;
  const keep = put(w, 'keep'), barracks = put(w, 'barracks');
  for (const seat of [1, 2, 3]) put(w, 'keep', seat);
  const told = (seat: number) => w.players[seat].notices?.filter(n => n === LONG_WAR_NOTICE).length ?? 0;
  const card = () => { const slot = buildHud(w, 0, { ids: new Set([barracks.id]) }).card.slots.find(s => s?.label === `Train ${unitDefinition('footman').hud.name}`)!; return Number(/([\d.]+)s$/.exec(slot.detail!)![1]); };
  const timed = (building: Unit, kind: string) => { const gold = w.players[0].gold, now = w.time; train(w, building, kind); const paid = gold - w.players[0].gold; until(w, 200, () => !building.queue); return { seconds: w.time - now, paid }; };
  const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.2, `${a} for ${b}`);
  const before = timed(barracks, 'footman'), builder = timed(keep, 'builder');
  close(before.seconds, base); assert.equal(card(), base); assert.equal(told(0), 0);
  w.time = from; step(w, 0.05);
  assert.deepEqual([0, 1, 2, 3].map(told), [1, 1, 1, 1], 'every player is told');
  // Half way there, on a recruit half done: only what is left of him takes longer, and the bar never runs back.
  w.time = from; train(w, barracks, 'footman'); run(w, base / 2);
  const half = { ...barracks.training! };
  w.time = (from + full) / 2; step(w, 0.05);
  const pace = 1 + (most - 1) / 2;
  close(barracks.training!.done, half.done); close(barracks.training!.total, half.done + (half.total - half.done) * pace);
  const left = barracks.training!.total - barracks.training!.done, now = w.time;
  until(w, 200, () => !barracks.queue);
  assert.ok(w.time - now >= left - 0.1 && w.time - now < left * 1.1 + 0.2, `${w.time - now} for ${left}`);
  w.time = full; step(w, 0.05);
  const late = timed(barracks, 'footman');
  close(late.seconds, base * most); assert.equal(card(), base * most); assert.equal(late.paid, before.paid);
  close(timed(keep, 'builder').seconds, builder.seconds);
  assert.deepEqual([0, 1, 2, 3].map(told), [1, 1, 1, 1], 'once');
  assert.equal((quantize(worldSnapshot(w)) as unknown as World).trainingPace, most, 'a client that draws its own card knows it');
  assert.equal(other.trainingPace, undefined);
});
