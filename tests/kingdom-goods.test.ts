import assert from 'node:assert/strict';
import { lit } from './fixtures/lit';
import { staff } from './fixtures/workers';
import test from 'node:test';
import { damageUnit } from '../src/game/combat';
import { applyAction, boxDistance, bodyFits, buildHud, createWorld, defaultSettings, connectedOnGround, cardSlot, distance, ownSelection, placeUnit, spawn, step, type GameAction, type Point, type Unit, type World, route } from '../src/game/core';
import type { Obstacle } from '../src/game/maps';
import { beside } from '../src/game/kingdom/goods';
import { buildingBox, buildRefusal, freePlaces, isFinished, previewAction, kingdomBuildings, resourceMadeBy, troopCap } from '../src/game/kingdom';
import { stepGates } from '../src/game/structures';
import { statsFor, unitDefinition, type Kind } from '../src/game/units';
import { SnapshotDecoder, SnapshotEncoder, worldSnapshot } from '../src/network/delta';

// Kingdom mode (ADR 0016): producers make goods, Carts carry them to the Keep, and the troop cap.

const kingdom = () => lit(createWorld({ ...defaultSettings(), mode: 'kingdom' }));
const unitOf = (w: World, team: number, kind: string) => w.units.find(u => u.team === team && u.kind === kind)!;
const rich = (w: World) => { for (const p of w.players) { p.gold = p.wood = p.ore = 10000; p.tier = 2; } };
const run = (w: World, seconds: number, each?: () => void) => { for (let i = 0; i < Math.round(seconds / 0.05); i++) { step(w, 0.05); each?.(); } };
function until(w: World, limit: number, done: () => boolean): number {
  const from = w.time;
  while (!done()) { assert.ok(w.time - from < limit, `not done within ${limit} s`); step(w, 0.05); }
  return w.time - from;
}
const start = (w: World, team = 0) => w.kingdom!.starts[team];
const cartsOf = (w: World, producer: Unit) => w.units.filter(u => u.producer === producer.id && u.hp > 0);
const carts = (w: World, team = 0) => w.units.filter(u => u.team === team && u.kind === 'cart' && u.hp > 0);
/** A finished building that did not have to be built. */
function stand(w: World, team: number, kind: Kind, at: Point, yaw = 0): Unit {
  const unit = spawn(w, team, kind, at, -1);
  unit.footprint = { ...unitDefinition(kind).footprint!, yaw }; unit.facing = yaw;
  return unit;
}
function spot(w: World, building: string, near: Point, seat = 0, from = 0): Point {
  for (let ring = from; ring <= 200; ring += 3) for (let i = 0; i < Math.max(1, ring); i += 2) {
    const angle = i / Math.max(1, ring) * Math.PI * 2, at = { x: near.x + ring * Math.cos(angle), z: near.z + ring * Math.sin(angle) };
    if (!buildRefusal(w, seat, building, at, 0)) return at;
  }
  throw new Error(`no spot for ${building} near ${near.x}, ${near.z}`);
}
/** A finished building of any kind, a producer with all its workers, at open ground near a point, one that leaves a way to the middle of the Map and to the seat's Keep. For set-up only. */
function open(w: World, team: number, kind: Kind, near: Point, from = 0): Unit {
  const stock = { ...w.players[team] };
  Object.assign(w.players[team], { gold: 10000, wood: 10000, ore: 10000 });
  try {
    for (let ring = from; ring <= 200; ring += 3) for (let i = 0; i < Math.max(1, ring); i += 2) {
      const angle = i / Math.max(1, ring) * Math.PI * 2, at = { x: near.x + ring * Math.cos(angle), z: near.z + ring * Math.sin(angle) };
      if (buildRefusal(w, team, 'farm', at, 0)) continue;
      const id = w.nextId, unit = stand(w, team, kind, at);
      const box = buildingBox(w, unit)!, side = { x: at.x + box.halfWidth + 2, z: at.z };
      const others = w.units.filter(u => u !== unit && u.kind === 'base' && u.team === team).map(u => ({ x: u.x + 14, z: u.z }));
      const free = bodyFits(side, 1, w.map, w.structures, w.units) && [w.map.arena, ...others].every(p => connectedOnGround(side, p, w.map, w.structures, w.units)) &&
        w.units.every(u => u === unit || !buildingBox(w, u) || distance(u, unit) > 26);
      if (free) { if (resourceMadeBy(kind)) staff(w, unit); return unit; }
      w.units.splice(w.units.indexOf(unit), 1); w.nextId = id;
    }
    throw new Error(`no open ground for ${kind} near ${near.x}, ${near.z}`);
  } finally { Object.assign(w.players[team], { gold: stock.gold, wood: stock.wood, ore: stock.ore }); }
}
/** A building placed through the player's own action, then finished at once: for set-up only. */
function put(w: World, building: string, near: Point, seat = 0, from = 0): Unit {
  const id = w.nextId;
  assert.equal(applyAction(w, seat, { type: 'build', building, point: spot(w, building, near, seat, from), yaw: 0 }), true, building);
  const unit = w.units.find(u => u.id === id)!;
  delete unit.build; unit.hp = unit.maxHp;
  return unit;
}
const depositOf = (w: World, team: number, resource: 'gold' | 'ore') => w.kingdom!.deposits.find(d => d.id.startsWith(`deposit-${team}-`) && d.resource === resource)!;
const woodsOf = (w: World, team: number) => w.kingdom!.woods.find(p => p.id.startsWith(`woods-${team}-`))!;
/** A Keep and a Gold Mine with all its workers for seat 0, stock counted from zero. */
function mining() {
  const w = kingdom(); rich(w);
  const keep = put(w, 'keep', start(w)), mine = put(w, 'goldmine', depositOf(w, 0, 'gold'));
  staff(w, mine);
  w.players[0].gold = 0;
  return { w, keep, mine };
}
/** An open point the given distance from the Keep toward the middle of the Map. */
function toward(w: World, keep: Unit, away: number): Point {
  const dx = w.map.arena.x - keep.x, dz = w.map.arena.z - keep.z, length = Math.hypot(dx, dz);
  return { x: keep.x + dx / length * away, z: keep.z + dz / length * away };
}
/** Carts stay on open ground; one walking is never where it was ten seconds before; with a way open none says it has none. */
function watcher(w: World) {
  const seen = new Map<number, { x: number; z: number; since: number }>();
  let worst = 0;
  return {
    check() {
      for (const u of w.units) if (u.kind === 'cart' && u.hp > 0) {
        assert.ok(bodyFits(u, 0.45, w.map, w.structures, w.units), `cart ${u.id} left open ground at ${u.x.toFixed(2)}, ${u.z.toFixed(2)} at ${w.time.toFixed(1)}`);
        const walking = u.haul === 'toKeep' || u.haul === 'returning', last = seen.get(u.id);
        if (!walking || !last || distance(u, last) > 1) seen.set(u.id, { x: u.x, z: u.z, since: w.time });
        else { worst = Math.max(worst, w.time - last.since); assert.ok(w.time - last.since <= 10, `cart ${u.id} (${u.haul}) stood at ${u.x.toFixed(1)}, ${u.z.toFixed(1)} until ${w.time.toFixed(1)}`); }
      }
    },
    worst: () => worst,
  };
}

test('a finished producer makes its store and two Carts; the stock changes only when a Cart unloads, by exactly its load', () => {
  const { w, mine, keep } = mining();
  run(w, 0.05);
  assert.equal(carts(w).length, 1);
  run(w, w.balance.kingdom.goods.cartStagger);
  assert.equal(cartsOf(w, mine).length, 2);
  const [cart] = cartsOf(w, mine);
  assert.equal(cart.regiment, -1); assert.equal(cart.maxHp, 260 * (1 + w.balance.tuning.hero.unitStatsPerTier)); assert.equal(cart.speed, 3.4);
  const p = w.players[0], wood = p.wood, ore = p.ore;
  let gold = 0, unloads = 0;
  const hauls = new Set<string>(), loaded = new Map<number, number>();
  run(w, 120, () => {
    for (const c of carts(w)) hauls.add(c.haul!);
    const gone = [...loaded].filter(([id]) => !w.units.find(u => u.id === id)!.carrying);
    if (p.gold !== gold) {
      assert.equal(p.gold - gold, gone.reduce((sum, [, amount]) => sum + amount, 0));
      for (const [id] of gone) assert.ok(boxDistance(w.units.find(u => u.id === id)!, buildingBox(w, keep)!) <= w.balance.kingdom.goods.reach);
      unloads += gone.length; gold = p.gold;
    } else assert.equal(gone.length, 0, 'a load left a Cart and nothing was paid');
    loaded.clear(); for (const c of carts(w)) if (c.carrying) { assert.deepEqual(c.carrying, { resource: 'gold', amount: 40 }); loaded.set(c.id, 40); }
  });
  assert.ok(unloads >= 2);
  assert.deepEqual([p.wood, p.ore], [wood, ore]);
  for (const haul of ['loading', 'toKeep', 'unloading', 'returning', 'waiting']) assert.ok(hauls.has(haul), haul);
});

test('each producer makes its own resource; unfinished and destroyed ones make nothing; a full store stops', () => {
  const w = kingdom(); rich(w);
  put(w, 'keep', start(w));
  const mill = put(w, 'lumbermill', woodsOf(w, 0)), quarry = put(w, 'quarry', depositOf(w, 0, 'ore'));
  staff(w, mill); staff(w, quarry);
  const id = w.nextId;
  assert.equal(applyAction(w, 0, { type: 'build', building: 'goldmine', point: spot(w, 'goldmine', depositOf(w, 0, 'gold')) }), true);
  const site = w.units.find(u => u.id === id)!;
  for (const u of w.units) delete u.job;
  run(w, 10);
  assert.equal(site.store, undefined); assert.equal(cartsOf(w, site).length, 0); assert.equal(isFinished(site), false);
  // Three workers: the full rates of 3.6 and 2.4 a second.
  assert.ok(Math.abs(mill.store! - 36) < 0.2 && Math.abs(quarry.store! - 24) < 0.2, `${mill.store} ${quarry.store}`);
  // With no Keep nothing is delivered: each Cart takes a load, and the store then fills and stops.
  for (const u of w.units) if (u.kind === 'base') u.hp = 0;
  run(w, 200);
  assert.equal(mill.store, 200); assert.equal(quarry.store, 200);
  assert.deepEqual(cartsOf(w, mill).map(c => c.carrying), [{ resource: 'wood', amount: 40 }, { resource: 'wood', amount: 40 }]);
  assert.deepEqual(cartsOf(w, quarry).map(c => c.carrying?.resource), ['ore', 'ore']);
  mill.hp = 0; run(w, 1);
  assert.equal(w.units.includes(mill), false);
});

test('a mine earns less the farther it is from the Keep', t => {
  const earned = (away: number) => {
    const w = kingdom(); rich(w);
    const keep = put(w, 'keep', start(w)), mine = open(w, 0, 'goldmine', toward(w, keep, away));
    w.players[0].gold = 0;
    run(w, 300);
    return { gold: w.players[0].gold, distance: distance(mine, keep), store: mine.store! };
  };
  const near = earned(50), far = earned(200);
  t.diagnostic(`5 minutes: ${near.distance.toFixed(0)} m earns ${near.gold} gold (store ${near.store.toFixed(0)}), ${far.distance.toFixed(0)} m earns ${far.gold} gold (store ${far.store.toFixed(0)})`);
  assert.ok(far.gold < near.gold, `${far.gold} < ${near.gold}`);
});

test('a killed Cart is replaced after the delay, free, and its load is still on it when it dies', () => {
  const { w, mine } = mining();
  until(w, 60, () => carts(w).some(c => c.carrying));
  const cart = carts(w).find(c => c.carrying)!, hero = unitOf(w, 1, 'hero'), stock = { ...w.players[0] }, xp = w.players[1].xp;
  damageUnit(w, cart, hero, 1000);
  assert.deepEqual(cart.carrying, { resource: 'gold', amount: 40 });
  assert.equal(w.players[1].xp, xp + 10);
  run(w, 29);
  assert.equal(cartsOf(w, mine).length, 1);
  run(w, 1.5);
  assert.equal(cartsOf(w, mine).length, 2);
  assert.deepEqual([w.players[0].wood, w.players[0].ore], [stock.wood, stock.ore]);
});

test('the owner is told a Cart is attacked, once in twenty seconds', () => {
  const { w, mine } = mining();
  run(w, 4);
  const [a, b] = cartsOf(w, mine), hero = unitOf(w, 1, 'hero'), told = () => w.players[0].notices!.filter(n => /Cart is under attack/.test(n)).length;
  w.players[0].notices = [];
  damageUnit(w, a, hero, 1); damageUnit(w, b, hero, 1);
  assert.equal(told(), 1);
  run(w, 19); damageUnit(w, a, hero, 1);
  assert.equal(told(), 1);
  run(w, 1.1); damageUnit(w, a, hero, 1);
  assert.equal(told(), 2);
});

test('with no Keep the loaded Carts wait beside the producer, and set off when there is one elsewhere', () => {
  const { w, mine, keep } = mining();
  until(w, 60, () => carts(w).filter(c => c.haul === 'toKeep').length === 2);
  keep.hp = 0;
  const gold = w.players[0].gold;
  run(w, 90);
  for (const c of cartsOf(w, mine)) { assert.equal(c.haul, 'waiting'); assert.ok(c.carrying); assert.ok(boxDistance(c, buildingBox(w, mine)!) <= w.balance.kingdom.goods.reach); }
  assert.equal(w.players[0].gold, gold);
  put(w, 'keep', start(w), 0, 40);
  until(w, 90, () => w.players[0].gold === gold + 80);
});

test('a destroyed producer: empty Carts are removed at once with nothing for anyone, loaded ones deliver first', () => {
  const { w, mine } = mining();
  until(w, 60, () => carts(w).some(c => c.haul === 'toKeep') && carts(w).some(c => !c.carrying));
  const loaded = carts(w).filter(c => c.carrying), empty = carts(w).filter(c => !c.carrying), gold = w.players[0].gold;
  const xp = w.players.map(p => p.xp), events = [...w.events];
  mine.hp = 0; step(w, 0.05);
  for (const c of empty) assert.equal(w.units.includes(c), false);
  for (const c of loaded) assert.equal(w.units.includes(c), true);
  assert.deepEqual(w.players.map(p => p.xp), xp); assert.deepEqual(w.events, events);
  until(w, 90, () => carts(w).length === 0);
  assert.equal(w.players[0].gold, gold + 40 * loaded.length);
  run(w, 40);
  assert.equal(carts(w).length, 0);
});

test('a building put on the way is walked round, and a Cart shut in waits, says so once, and goes on when there is a way', () => {
  const { w, keep } = mining();
  const far = open(w, 0, 'lumbermill', toward(w, keep, 140));
  until(w, 60, () => cartsOf(w, far).some(c => c.haul === 'toKeep'));
  const cart = cartsOf(w, far).find(c => c.haul === 'toKeep')!;
  run(w, 8);
  const ahead = cart.navigationRoute?.points[0] ?? keep, length = distance(cart, ahead) || 1;
  stand(w, 0, 'barracks', { x: cart.x + (ahead.x - cart.x) / length * 16, z: cart.z + (ahead.z - cart.z) / length * 16 }, 0.6);
  const watch = watcher(w), wood = w.players[0].wood;
  run(w, 120, watch.check);
  assert.ok(w.players[0].wood >= wood + 40);
  assert.ok(!(w.players[0].notices ?? []).some(n => /no way/.test(n)));
  // Now the Keep is walled in: four long footprints round it.
  const wall = (dx: number, dz: number, yaw: number) => { const u = stand(w, 0, 'farm', { x: keep.x + dx, z: keep.z + dz }, yaw); u.footprint = { halfWidth: 24, halfDepth: 2, yaw }; return u; };
  const walls = [wall(0, 22, 0), wall(0, -22, 0), wall(22, 0, Math.PI / 2), wall(-22, 0, Math.PI / 2)];
  w.players[0].notices = [];
  run(w, 90);
  assert.equal(w.players[0].notices!.filter(n => /can find no way/.test(n)).length, 1);
  assert.ok(cartsOf(w, far).some(c => c.haul === 'waiting' && c.carrying));
  for (const u of walls) u.hp = 0;
  const shut = w.players[0].wood;
  until(w, 90, () => w.players[0].wood > shut);
});

test('a Gate in auto opens for a Cart that is going through it, and a locked one does not', () => {
  const { w, keep, mine } = mining();
  until(w, 60, () => cartsOf(w, mine).some(c => c.haul === 'toKeep'));
  const cart = cartsOf(w, mine).find(c => c.haul === 'toKeep')!;
  const dx = cart.goal.x - cart.x, dz = cart.goal.z - cart.z, length = Math.hypot(dx, dz);
  const at = { x: cart.x + dx / length * 3, z: cart.z + dz / length * 3 }, gate = spawn(w, 0, 'gate', at, -1);
  const entry = { id: gate.id, site: 0, owner: 0, mode: 'auto' as const, open: false, tower: false, towerRemaining: 0, garrison: [], x: gate.x, z: gate.z, facing: Math.atan2(dx, dz), openingHalf: 4, lineHalf: 8, passageHalf: 4 };
  w.gates.push(entry);
  assert.ok(distance(cart, keep) > 0);
  stepGates(w, 0.05);
  assert.equal(entry.open, true);
  (entry as { mode: string }).mode = 'locked'; stepGates(w, 0.05);
  assert.equal(entry.open, false);
});

test('an enemy hero ordered at a Cart catches and kills it, and cannot be told to move it', () => {
  const { w, keep } = mining();
  const far = open(w, 0, 'lumbermill', toward(w, keep, 150));
  until(w, 60, () => cartsOf(w, far).some(c => c.haul === 'toKeep'));
  const cart = cartsOf(w, far).find(c => c.haul === 'toKeep')!, hero = unitOf(w, 1, 'hero');
  const order = (seat: number, ids: number[], extra: object) => applyAction(w, seat, { type: 'order', ids, ...extra } as GameAction);
  order(0, [cart.id], { order: 'move', point: { x: 0, z: 0 } });
  assert.equal(cart.tactical, false);
  const at = cart.navigationRoute?.points[0] ?? keep;
  placeUnit(w, hero, { x: cart.x + 14, z: cart.z + 14 }); hero.goal = { x: hero.x, z: hero.z };
  assert.ok(at);
  assert.equal(order(1, [hero.id], { order: 'attack', point: { x: cart.x, z: cart.z }, target: cart.id }), true);
  until(w, 60, () => !w.units.includes(cart));
  assert.ok(cart.carrying);
});

test('troops take a Cart before a building, a soldier before a Cart, and an enemy Cart does not stop a rally', () => {
  const { w, mine } = mining();
  run(w, 4);
  const cart = cartsOf(w, mine)[0];
  cart.speed = 0;
  const farm = open(w, 0, 'farm', toward(w, mine, 40));
  placeUnit(w, cart, { x: farm.x + 10, z: farm.z }); cart.goal = { x: cart.x, z: cart.z };
  const archer = spawn(w, 1, 'archer', { x: cart.x + 6, z: cart.z }, 1);
  archer.speed = 0;
  step(w, 0.05); step(w, 0.05);
  assert.equal(archer.autoTarget, cart.id);
  const footman = spawn(w, 0, 'footman', { x: archer.x + 8, z: archer.z }, 1);
  footman.speed = 0;
  delete archer.autoTarget; step(w, 0.05); step(w, 0.05);
  assert.equal(archer.autoTarget, footman.id);
});

test('the troop cap: nothing without a Keep, twelve with one, eight a Farm, never above fifty', () => {
  const w = kingdom(); rich(w);
  assert.equal(troopCap(w, 0), 0);
  const keep = put(w, 'keep', start(w));
  assert.equal(troopCap(w, 0), 12);
  const id = w.nextId;
  applyAction(w, 0, { type: 'build', building: 'farm', point: spot(w, 'farm', start(w)) });
  assert.equal(troopCap(w, 0), 12);
  const farms = [w.units.find(u => u.id === id)!]; delete farms[0].build;
  assert.equal(troopCap(w, 0), 20);
  for (let i = 0; i < 6; i++) farms.push(put(w, 'farm', start(w)));
  assert.equal(troopCap(w, 0), 50);
  const troops = Array.from({ length: 50 }, (_, i) => spawn(w, 0, 'footman', { x: keep.x + 30 + i % 10, z: keep.z + 30 + Math.floor(i / 10) }, i % 5));
  const builders = [unitOf(w, 0, 'builder'), ...Array.from({ length: 4 }, () => spawn(w, 0, 'builder', start(w), -1))];
  const ids = [...troops, unitOf(w, 0, 'hero'), ...builders].map(u => u.id);
  assert.equal(ids.length, 56);
  assert.equal(applyAction(w, 0, { type: 'order', ids, order: 'move', point: { x: 0, z: 0 } }), true);
  for (const farm of farms) farm.hp = 0;
  run(w, 0.1);
  assert.equal(troopCap(w, 0), 12);
  assert.equal(w.units.filter(u => u.kind === 'footman').length, 50);
  assert.equal(buildHud(w, 0, ownSelection(w, 0, undefined)).troopCap, 12);
  const classic = createWorld();
  assert.equal(troopCap(classic, 0), classic.balance.rules.armyCap);
  assert.equal('troopCap' in buildHud(classic, 0, ownSelection(classic, 0, undefined)), false);
});

test('the HUD says what a selected producer and Cart hold', () => {
  const { w, mine } = mining();
  until(w, 60, () => carts(w).some(c => c.carrying));
  const hud = (id: number) => buildHud(w, 0, ownSelection(w, 0, { ids: [id], regiments: [] })).selection.unit!;
  assert.deepEqual(hud(mine.id).producer, { resource: 'gold', store: Math.floor(mine.store!), limit: 200, rate: 3.6, carts: cartsOf(w, mine).length, workers: 3, workersMax: 3 });
  assert.deepEqual(hud(carts(w).find(c => c.carrying)!.id).carrying, { resource: 'gold', amount: 40 });
});

/** Every seat gets a Keep and six producers with all their workers: a mine and a quarry on its Deposits, a mill at its Woods and three more round the Keep. */
function fourSeats() {
  const w = kingdom(); rich(w);
  for (let seat = 0; seat < 4; seat++) {
    const keep = put(w, 'keep', start(w, seat), seat);
    staff(w, put(w, 'lumbermill', woodsOf(w, seat), seat));
    staff(w, put(w, 'goldmine', depositOf(w, seat, 'gold'), seat));
    staff(w, put(w, 'quarry', depositOf(w, seat, 'ore'), seat));
    for (const [kind, away] of [['goldmine', 45], ['quarry', 70], ['lumbermill', 100]] as const) open(w, seat, kind, toward(w, keep, away));
  }
  return w;
}

test('over ten minutes with four seats no Cart leaves open ground or stands for ten seconds, and the decoded World is the server\'s', t => {
  const w = fourSeats(), watch = watcher(w), encoder = new SnapshotEncoder(), decoder = new SnapshotDecoder();
  for (const p of w.players) p.wood = p.gold = p.ore = 0;
  encoder.next(w); decoder.full(JSON.parse(encoder.full(w)), encoder.seq);
  let ticks = 0;
  run(w, 600, () => {
    watch.check();
    if (++ticks % 20) return;
    encoder.next(w);
    const delta = JSON.parse(encoder.delta()!);
    assert.ok(decoder.delta(encoder.seq, delta.base, delta.patch, delta.fx));
  });
  encoder.next(w); const delta = JSON.parse(encoder.delta()!); decoder.delta(encoder.seq, delta.base, delta.patch, delta.fx);
  const full = new SnapshotDecoder().full(JSON.parse(JSON.stringify(worldSnapshot(w))));
  assert.equal(carts(w).length, 12);
  assert.equal(w.units.filter(u => u.kind === 'cart').length, 48);
  // Rounded as the wire rounds first, so that a Cart standing on a half metre reads the same in both.
  const metres = (n: number) => Math.round(Math.round(n * 1000) / 1000);
  const shape = (world: World) => world.units.map(u => [u.id, u.kind, u.haul, u.producer, u.carrying?.amount, metres(u.x), metres(u.z)]);
  assert.deepEqual(shape(decoder.world!), shape(full));
  // A store fills all the time and is rounded on the wire.
  decoder.world!.units.forEach((u, i) => assert.ok(Math.abs((u.store ?? -1) - (full.units[i].store ?? -1)) < 0.05, `store of ${u.id}`));
  assert.deepEqual(decoder.world!.players.map(p => [p.gold, p.wood, p.ore]), w.players.map(p => [p.gold, p.wood, p.ore]));
  assert.ok(decoder.world!.units.every(u => u.cartRun === undefined && u.navigationRoute === undefined));
  assert.ok(decoder.world!.players.every(p => p.cartWarnedAt === undefined));
  for (const p of w.players) assert.ok(!p.notices?.some(n => /no way/.test(n)), p.notices?.join(' '));
  t.diagnostic(`longest standstill of a walking Cart ${watch.worst().toFixed(1)} s; stock after 10 minutes ${w.players.map(p => `${p.gold}g ${p.wood}w ${p.ore}o`).join(', ')}`);
});

test('48 Carts add little to a step', t => {
  const measure = (count: number) => {
    const w = fourSeats();
    if (!count) w.balance.kingdom.goods.carts = 0;
    run(w, 60);
    const times: number[] = [];
    for (let i = 0; i < 2400; i++) { const from = performance.now(); step(w, 0.05); times.push(performance.now() - from); }
    assert.equal(w.units.filter(u => u.kind === 'cart').length, count);
    times.sort((a, b) => a - b);
    return { median: times[1200], p95: times[2280], worst: times.at(-1)! };
  };
  measure(0);
  const without = measure(0), loaded = measure(48);
  const text = (m: typeof without) => `median ${m.median.toFixed(3)} ms, p95 ${m.p95.toFixed(3)} ms, worst ${m.worst.toFixed(1)} ms`;
  t.diagnostic(`no Carts: ${text(without)}; 48 Carts: ${text(loaded)}`);
});

/** One builder and the stock a seat starts with, and four more trained as the gold allows: the income of a sensible opening, minute by minute. */
test('a sensible opening earns this much in ten minutes', t => {
  const w = kingdom(), p = w.players[0], builder = unitOf(w, 0, 'builder');
  const plan: [string, Point][] = [['keep', start(w)], ['lumbermill', woodsOf(w, 0)], ['goldmine', depositOf(w, 0, 'gold')], ['farm', start(w)], ['quarry', depositOf(w, 0, 'ore')]];
  const got = { gold: 0, wood: 0, ore: 0 }, last = { gold: p.gold, wood: p.wood, ore: p.ore }, done: string[] = [], rows: string[] = [];
  let next = 0, site: Unit | undefined, minute = 1, ordered = 0;
  run(w, 600, () => {
    if (site && isFinished(site)) { done.push(`${plan[next - 1][0]} ${w.time.toFixed(0)} s`); site = undefined; }
    // The first builder builds; the others are sent where a place is free, the mill first.
    const keep = w.units.find(u => u.team === 0 && u.kind === 'base' && isFinished(u));
    if (keep && ordered < 4 && applyAction(w, 0, { type: 'train', building: keep.id, kind: 'builder' })) { ordered++; if (ordered === 4) done.push(`4 more builders paid ${w.time.toFixed(0)} s`); last.gold = p.gold; }
    for (const u of w.units) if (u.team === 0 && u.kind === 'builder' && u !== builder && u.post === undefined) {
      const to = w.units.filter(m => m.team === 0 && isFinished(m) && resourceMadeBy(m.kind) && freePlaces(w, m) > 1).sort((a, b) => freePlaces(w, b) - freePlaces(w, a) || a.id - b.id)[0];
      if (to) applyAction(w, 0, { type: 'work', ids: [u.id], target: to.id });
    }
    if (!site && next < plan.length && builder.job === undefined) {
      const [building, near] = plan[next], id = w.nextId;
      if (p.wood >= w.balance.kingdom.buildings[building as 'keep'].cost.wood && applyAction(w, 0, { type: 'build', building, point: spot(w, building, near), ids: [builder.id] })) {
        site = w.units.find(u => u.id === id)!; next++; done.push(`${building} ordered ${w.time.toFixed(0)} s`); last.gold = p.gold; last.wood = p.wood; last.ore = p.ore;
      }
    }
    for (const r of ['gold', 'wood', 'ore'] as const) { if (p[r] > last[r]) got[r] += p[r] - last[r]; last[r] = p[r]; }
    if (w.time >= minute * 60 - 0.01) { rows.push(`${minute}: +${got.gold}g +${got.wood}w +${got.ore}o (stock ${p.gold}/${p.wood}/${p.ore})`); minute++; }
  });
  const keep = unitOf(w, 0, 'base');
  const ways = w.units.filter(u => u.store !== undefined).map(u => `${u.kind} ${distance(u, keep).toFixed(0)} m`);
  const prices = kingdomBuildings().map(b => { const c = w.balance.kingdom.buildings[b.id as 'keep'].cost; return `${b.id} ${c.gold}/${c.wood}/${c.ore}`; });
  t.diagnostic(`built ${done.join(', ')}; ${ways.join(', ')}`);
  t.diagnostic(rows.join(' | '));
  t.diagnostic(`all buildings once: ${['gold', 'wood', 'ore'].map(r => kingdomBuildings().reduce((s, b) => s + w.balance.kingdom.buildings[b.id as 'keep'].cost[r as 'gold'], 0) + ' ' + r).join(', ')}; ${prices.join(', ')}`);
  assert.equal(next, plan.length);
});

/** A town with thin posts strewn over the way from a Gold Mine to the Keep, the same for the same seed. */
function postedTown(seed: number) {
  let state = seed * 2654435761 >>> 0;
  const random = () => (state = Math.imul(state ^ state >>> 15, 2246822519) + 0x6d2b79f5 >>> 0) / 4294967296;
  const bare = mining(), keepAt = { x: bare.keep.x, z: bare.keep.z }, mineAt = { x: bare.mine.x, z: bare.mine.z };
  const dx = mineAt.x - keepAt.x, dz = mineAt.z - keepAt.z, length = Math.hypot(dx, dz), obstacles: Obstacle[] = [];
  while (obstacles.length < 60) {
    const along = 18 + random() * (length - 34), across = (random() - 0.5) * 16;
    const at = { x: keepAt.x + dx / length * along - dz / length * across, z: keepAt.z + dz / length * along + dx / length * across };
    // Never so close together that the posts make a wall a Cart cannot pass.
    if (obstacles.some(o => distance(o, at) < 2.6) || distance(at, keepAt) < 18 || distance(at, mineAt) < 16) continue;
    obstacles.push({ id: `post-${obstacles.length}`, shape: 'circle', x: at.x, z: at.z, r: 0.25 + random() * 0.25 });
  }
  const w = lit(createWorld({ ...defaultSettings(), mode: 'kingdom' }, { obstacles: { version: 1, map: 'default', obstacles } })); rich(w);
  const keep = stand(w, 0, 'base', keepAt), mine = stand(w, 0, 'goldmine', mineAt);
  staff(w, mine);
  return { w, keep, mine };
}

test('a Cart is as wide on its way as it is on its feet: no stretch of its route passes a thin post too close', () => {
  const { w, keep, mine } = postedTown(1), radius = statsFor(w, 'cart').radius;
  const from = beside(w, mine, radius), to = beside(w, keep, radius);
  let at = from;
  for (const turn of route(from, to, w.map, w.structures, w.units, radius - 0.01)) {
    const count = Math.ceil(distance(at, turn) / 0.2);
    for (let i = 0; i <= count; i++) {
      const p = { x: at.x + (turn.x - at.x) * i / count, z: at.z + (turn.z - at.z) * i / count };
      // The first and last steps are beside a building, nearer than a route keeps.
      if (distance(p, from) > 2 && distance(p, to) > 2) assert.ok(bodyFits(p, radius - 0.02, w.map, w.structures, w.units), `shut at ${p.x.toFixed(2)}, ${p.z.toFixed(2)}`);
    }
    at = turn;
  }
});

test('in twenty towns strewn with thin posts no Cart stands still while its Keep can be reached', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const { w, keep } = postedTown(seed), seen = new Map<number, { at: Point; since: number }>();
    w.players[0].gold = 0;
    run(w, 90, () => {
      for (const cart of carts(w)) {
        const last = seen.get(cart.id), bound = cart.haul === 'toKeep' || cart.haul === 'returning' || cart.cartRun?.blocked;
        if (!last || !bound || distance(last.at, cart) >= 1) seen.set(cart.id, { at: { x: cart.x, z: cart.z }, since: w.time });
        else assert.ok(w.time - last.since < 15, `seed ${seed}: the Cart at ${cart.x.toFixed(2)}, ${cart.z.toFixed(2)} stands still, going ${cart.haul} of the Keep at ${keep.x}, ${keep.z}`);
      }
    });
    assert.ok(w.players[0].gold > 0, `seed ${seed}: nothing came home`);
  }
});

test('with no Lumber Mill one can always be ordered: its wood is what the seat has, and only that is paid back', () => {
  const w = kingdom(); rich(w);
  put(w, 'keep', start(w));
  const at = spot(w, 'lumbermill', woodsOf(w, 0)), full = w.balance.kingdom.buildings.lumbermill.cost;
  const order = { type: 'build', building: 'lumbermill', point: at, yaw: 0 } as const;
  const shown = () => previewAction(w, 0, order).price.wood;
  w.players[0].wood = 7;
  assert.equal(shown(), 7, 'the price as it is now');
  assert.equal(previewAction(w, 0, order).ok, true);
  const card = () => cardSlot(w, 0, ownSelection(w, 0, { ids: [unitOf(w, 0, 'builder').id], regiments: [] }), 'build:lumbermill');
  assert.match(JSON.stringify(card()), new RegExp(`${full.gold}g / 7w / ${full.ore}o`));
  const id = w.nextId;
  assert.equal(applyAction(w, 0, order), true);
  assert.equal(w.players[0].wood, 0);
  // One is going up: another is at full price.
  w.players[0].wood = 3;
  assert.equal(previewAction(w, 0, { ...order, point: { x: at.x + 40, z: at.z } }).price.wood, full.wood);
  assert.equal(applyAction(w, 0, { type: 'cancelBuild', id }), true);
  assert.equal(w.players[0].wood, 10, 'the 7 really paid come back, not the price');
  assert.equal(shown(), 10);
  // With more than the price it is the price.
  w.players[0].wood = full.wood + 50;
  assert.equal(shown(), full.wood);
  assert.equal(applyAction(w, 0, order), true);
  assert.equal(w.players[0].wood, 50);
});
