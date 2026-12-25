import assert from 'node:assert/strict';
import { lit } from './fixtures/lit';
import test from 'node:test';
import { actionRefusal, applyAction, applyAiAction, bodyFits, boxDistance, createWorld, defaultSettings, footprintCutsOff, home, placeUnit, spawn, step, walkable, type Point, type Unit, type World } from '../src/game/core';
import { buildingDefinition, buildRefusal, closesIn, isFinished, kingdomBuildings } from '../src/game/kingdom';
import type { Obstacle, ObstacleFile } from '../src/game/maps';
import { unitDefinition } from '../src/game/units';
import { SnapshotDecoder, SnapshotEncoder, worldSnapshot } from '../src/network/delta';

// Kingdom mode (ADR 0016): placing buildings as unfinished sites, on a Kingdom layout made from the default Map.

const kingdom = (obstacles?: ObstacleFile) => lit(createWorld({ ...defaultSettings(), mode: 'kingdom' }, obstacles ? { obstacles } : {}));
const unitOf = (w: World, team: number, kind: string) => w.units.find(u => u.team === team && u.kind === kind)!;
const rich = (w: World) => { for (const p of w.players) { p.gold = p.wood = p.ore = 10000; p.tier = 2; } };
const finish = (building: Unit) => { delete building.build; building.hp = building.maxHp; };
const run = (w: World, seconds: number) => { for (let i = 0; i < Math.round(seconds / 0.05); i++) step(w, 0.05); };
const reason = (w: World, building: string, at: Point, yaw = 0, seat = 0) => buildRefusal(w, seat, building, at, yaw)?.reason ?? null;

/** The first spot, in rings round `near`, where the building may be placed. */
function spot(w: World, building: string, near: Point, seat = 0, yaw = 0): Point {
  for (let ring = 0; ring <= 150; ring += 3) for (let i = 0; i < Math.max(1, ring); i += 2) {
    const angle = i / Math.max(1, ring) * Math.PI * 2, at = { x: near.x + ring * Math.cos(angle), z: near.z + ring * Math.sin(angle) };
    if (!buildRefusal(w, seat, building, at, yaw)) return at;
  }
  throw new Error(`no spot for ${building} near ${near.x}, ${near.z}`);
}
function place(w: World, building: string, at: Point, yaw = 0, seat = 0): Unit {
  const before = w.nextId;
  assert.equal(applyAction(w, seat, { type: 'build', building, point: at, yaw }), true, `${building}: ${buildRefusal(w, seat, building, at, yaw)?.reason}`);
  return w.units.find(u => u.id === before)!;
}
/** Places the building near `near` and finishes it. */
function raise(w: World, building: string, near: Point, seat = 0): Unit {
  const unit = place(w, building, spot(w, building, near, seat), 0, seat);
  finish(unit);
  return unit;
}
const start = (w: World, team = 0) => w.kingdom!.starts[team];
/** Open ground in the middle of the arena, away from the merchant. */
const MIDDLE = { x: 60, z: 60 };

test('every building can be placed once what it needs stands, and each reason is told in the meantime', () => {
  const w = kingdom(); rich(w); w.players[0].tier = 1;
  const at = { x: start(w).x, z: start(w).z };
  assert.equal(reason(w, 'barracks', at), 'needs-keep');
  const keep = place(w, 'keep', spot(w, 'keep', at));
  assert.equal(reason(w, 'keep', MIDDLE), 'have-keep', 'one under construction counts');
  assert.equal(reason(w, 'barracks', MIDDLE), 'needs-keep', 'it must be finished');
  finish(keep);
  assert.equal(reason(w, 'archeryrange', MIDDLE), 'needs-lumbermill');
  assert.equal(reason(w, 'gunsmith', MIDDLE), 'needs-quarry');
  assert.equal(reason(w, 'stables', MIDDLE), 'needs-farm');
  const woods = w.kingdom!.woods[0];
  assert.equal(reason(w, 'lumbermill', MIDDLE), 'needs-woods');
  const mill = place(w, 'lumbermill', spot(w, 'lumbermill', woods));
  assert.ok(boxDistance(woods, { x: mill.x, z: mill.z, ...mill.footprint! }) <= w.balance.kingdom.placement.woodsReach);
  assert.equal(reason(w, 'archeryrange', MIDDLE), 'needs-lumbermill', 'an unfinished one does not count');
  finish(mill);
  const gold = w.kingdom!.deposits.find(d => d.resource === 'gold')!, ore = w.kingdom!.deposits.find(d => d.resource === 'ore')!;
  raise(w, 'goldmine', gold); raise(w, 'quarry', ore); raise(w, 'farm', MIDDLE);
  for (const id of ['barracks', 'archeryrange', 'workshop']) raise(w, id, MIDDLE);
  for (const id of ['gunsmith', 'stables', 'siegeworkshop', 'market']) assert.equal(reason(w, id, MIDDLE), 'needs-tier', id);
  w.players[0].tier = 2;
  for (const id of ['gunsmith', 'stables', 'siegeworkshop', 'market']) raise(w, id, MIDDLE);
  for (const building of kingdomBuildings()) {
    const unit = w.units.find(u => u.team === 0 && u.kind === building.kind)!;
    assert.ok(unit && isFinished(unit), building.id);
    if (building.id !== 'keep') assert.equal(unit.maxHp, w.balance.stats[unit.kind].hp, `${building.id} has its Balance health, whatever the Tier`);
    assert.equal(unitDefinition(unit.kind).category, 'structure-unit');
  }
});

test('the reasons for the request itself: mode, shape, builder, cost and Map edge', () => {
  const w = kingdom(), at = start(w);
  assert.equal(buildRefusal(createWorld(), 0, 'keep', at, 0)?.reason, 'not-kingdom');
  for (const [building, point, yaw] of [[7, at, 0], ['keep', null, 0], ['keep', { x: 1 }, 0], ['keep', { x: NaN, z: 0 }, 0], ['keep', at, Infinity], ['keep', at, 'north']] as const) {
    assert.equal(buildRefusal(w, 0, building, point, yaw)?.reason, 'invalid', `${building} ${JSON.stringify(point)} ${yaw}`);
  }
  assert.equal(reason(w, 'castle', at), 'unknown-building');
  assert.equal(buildingDefinition('constructor'), undefined);
  assert.equal(reason(w, 'keep', { x: 400, z: 0 }), 'off-map');
  assert.equal(reason(w, 'keep', { x: 312, z: 0 }), 'off-map', 'no corner may stick out');
  finish(place(w, 'keep', spot(w, 'keep', at)));
  w.players[0].wood = 0;
  assert.equal(reason(w, 'farm', MIDDLE), 'cost');
  const builder = unitOf(w, 0, 'builder');
  builder.hp = 0;
  assert.equal(reason(w, 'farm', MIDDLE), 'no-builder');
  for (const building of ['keep', 'farm', 'market']) assert.ok(buildRefusal(w, 0, building, MIDDLE, 0)!.message.length > 5);
});

test('blocked ground, buildings, uneven ground and enemies refuse a site', () => {
  const rock: Obstacle = { id: 'post', shape: 'box', x: MIDDLE.x + 7.5, z: MIDDLE.z, hx: 0.1, hz: 0.1, yaw: 0 };
  const w = kingdom({ version: 1, map: 'default', obstacles: [rock] }); rich(w);
  finish(place(w, 'keep', spot(w, 'keep', start(w))));
  // Flat ground first, so that only what stands there counts.
  const flat = w.map.terrain!;
  w.map.terrain = { ...flat, heights: undefined };
  assert.equal(reason(w, 'farm', MIDDLE), 'blocked', 'a thin post inside the margin');
  assert.equal(reason(w, 'farm', { x: MIDDLE.x - 1, z: MIDDLE.z }), null, 'a metre clear');
  const farm = place(w, 'farm', { x: 20, z: 60 });
  assert.equal(reason(w, 'farm', { x: 37.9, z: 60 }), 'blocked', 'inside the lane of an unfinished site');
  assert.equal(reason(w, 'farm', { x: 38.1, z: 60 }), null);
  finish(farm);
  assert.equal(reason(w, 'farm', { x: 20, z: 60 }), 'blocked');

  const at = { x: 60, z: 20 };
  assert.equal(reason(w, 'farm', at), null, 'a Map with no heights is flat');
  const heights = [...flat.heights!], columns = Math.ceil(w.map.size.half * 2 / flat.cell) + 1;
  heights[Math.round((at.z + w.map.size.half) / flat.cell) * columns + Math.round((at.x + w.map.size.half) / flat.cell)] += 2;
  w.map.terrain = { ...flat, heights };
  assert.equal(reason(w, 'farm', at), 'uneven');
  w.map.terrain = { ...flat, heights: undefined };

  const enemy = spawn(w, 1, 'footman', { x: at.x + 7.4, z: at.z });
  assert.equal(reason(w, 'farm', at), 'units-in-the-way', 'a body reaching in');
  placeUnit(w, enemy, { x: at.x + 8, z: at.z });
  assert.equal(reason(w, 'farm', at), null);
});

test('a building that would cut a builder off from the rest of the Map is refused', () => {
  // A yard with one way in, 16.5 m wide, on its east side.
  const wall = (id: string, x: number, z: number, hx: number, hz: number): Obstacle => ({ id, shape: 'box', x, z, hx, hz, yaw: 0 });
  const obstacles = [wall('west', 20, 60, 1, 30), wall('north', 40, 90, 21, 1), wall('south', 40, 30, 21, 1), wall('east-n', 60, 79.625, 1, 11.375), wall('east-s', 60, 40.375, 1, 11.375)];
  const w = kingdom({ version: 1, map: 'default', obstacles }); rich(w);
  finish(place(w, 'keep', spot(w, 'keep', start(w))));
  const door = { x: 60, z: 60 };
  assert.equal(reason(w, 'farm', door), null, 'nobody inside');
  const builder = unitOf(w, 0, 'builder');
  placeUnit(w, builder, { x: 40, z: 60 }); builder.goal = { x: 40, z: 60 };
  assert.equal(reason(w, 'farm', door), 'closes-in');
  assert.equal(reason(w, 'farm', { x: 80, z: 60 }), null, 'in front of the door there is room to pass');
  assert.equal(reason(w, 'farm', { x: 33, z: 75 }), null, 'inside the yard the way stays open');
});

test('an unfinished site is paid for, stands at a tenth of its health and blocks its turned footprint until it is gone', () => {
  const w = kingdom(), at = spot(w, 'keep', start(w)), player = w.players[0];
  const keep = place(w, 'keep', at);
  assert.deepEqual([player.gold, player.wood, player.ore], [300, 300, 100], 'a seat with no Keep pays nothing for one');
  assert.deepEqual(keep.build, { done: 0, need: 60, paid: { gold: 0, wood: 0, ore: 0 } });
  finish(keep);
  const yaw = Math.PI / 5, there = spot(w, 'barracks', MIDDLE, 0, yaw);
  const inCorner = (b: Unit) => ({ x: b.x + 8.5 * Math.cos(yaw) + 9 * Math.sin(yaw), z: b.z - 8.5 * Math.sin(yaw) + 9 * Math.cos(yaw) });
  const barracks = place(w, 'barracks', there, yaw);
  assert.deepEqual([player.gold, player.wood, player.ore], [240, 180, 100]);
  assert.deepEqual(barracks.footprint, { halfWidth: 9.375, halfDepth: 10, yaw });
  assert.equal(barracks.facing, yaw);
  assert.deepEqual([barracks.hp, barracks.maxHp], [160, 1600]);
  assert.equal(walkable(inCorner(barracks), w.map, w.structures, w.units), false);
  assert.equal(applyAction(w, 0, { type: 'cancelBuild', id: barracks.id }), true);
  assert.equal(w.units.includes(barracks), false);
  assert.equal(walkable(inCorner(barracks), w.map, w.structures, w.units), true);
  assert.deepEqual([player.gold, player.wood, player.ore], [300, 300, 100], 'all back: nothing was built');
});

test('cancel pays back the unbuilt share, to the owner only, and never for a finished building', () => {
  const w = kingdom(), player = w.players[0];
  finish(place(w, 'keep', spot(w, 'keep', start(w))));
  const barracks = place(w, 'barracks', spot(w, 'barracks', MIDDLE));
  barracks.build!.done = barracks.build!.need / 4;
  for (const id of [barracks.id + 100, 1.5, NaN]) assert.equal(applyAction(w, 0, { type: 'cancelBuild', id }), false);
  assert.equal(applyAction(w, 1, { type: 'cancelBuild', id: barracks.id }), false);
  assert.equal(applyAction(w, 0, { type: 'cancelBuild', id: unitOf(w, 0, 'base').id }), false);
  assert.equal(applyAction(w, 0, { type: 'cancelBuild', id: barracks.id }), true);
  assert.deepEqual([player.gold, player.wood], [285, 270]);
  assert.equal(unitOf(w, 0, 'builder').job, undefined);
});

test('the seat\'s and its allies\' bodies inside a new site are put on free ground', () => {
  const settings = defaultSettings(); settings.mode = 'kingdom'; settings.slots[1].alliance = settings.slots[0].alliance;
  const w = lit(createWorld(settings)); rich(w);
  finish(place(w, 'keep', spot(w, 'keep', start(w))));
  const at = spot(w, 'barracks', MIDDLE);
  const bodies = [unitOf(w, 0, 'hero'), unitOf(w, 0, 'builder'), spawn(w, 0, 'footman', at), spawn(w, 0, 'footman', { x: at.x + 9.6, z: at.z }), spawn(w, 1, 'footman', { x: at.x - 4, z: at.z + 4 })];
  placeUnit(w, bodies[0], { x: at.x + 2, z: at.z + 2 }); placeUnit(w, bodies[1], { x: at.x - 6, z: at.z - 6 });
  for (const body of bodies) body.goal = { x: body.x, z: body.z };
  const barracks = place(w, 'barracks', at);
  const clear = () => {
    for (const body of bodies) assert.ok(bodyFits(body, w.balance.stats[body.kind].radius, w.map, w.structures, w.units), `${body.kind} of ${body.team} at ${body.x}, ${body.z}`);
  };
  clear();
  run(w, 3);
  clear();
  assert.ok(barracks.hp > 0);
});

test('a mine snaps onto a free Deposit of its kind, and every Deposit of the default Map takes one', () => {
  const w = kingdom(); rich(w);
  for (const team of [0, 1, 2, 3]) finish(place(w, 'keep', spot(w, 'keep', start(w, team), team), 0, team));
  const gold = w.kingdom!.deposits.find(d => d.resource === 'gold')!;
  assert.equal(reason(w, 'goldmine', { x: gold.x + 13, z: gold.z }), 'needs-deposit');
  assert.equal(reason(w, 'quarry', gold), 'needs-deposit', 'the wrong kind');
  for (const deposit of w.kingdom!.deposits) {
    const team = Number(deposit.id.split('-')[1]), building = deposit.resource === 'gold' ? 'goldmine' : 'quarry';
    // However it is asked for, it turns to the nearest angle that fits: right on the Deposit nothing else could be done about the ground.
    for (let step = 0; step < 24; step++) assert.equal(reason(w, building, deposit, step * Math.PI / 12, team), null, `${deposit.id} at ${step * 15} degrees`);
    const shape: { boxes?: { yaw: number }[] } = {}, yaw = Math.PI / 4;
    assert.equal(buildRefusal(w, team, building, deposit, yaw, undefined, shape), null);
    const mine = place(w, building, { x: deposit.x + 7, z: deposit.z - 7 }, yaw, team);
    assert.deepEqual([mine.x, mine.z, mine.deposit], [deposit.x, deposit.z, deposit.id]);
    assert.equal(mine.footprint!.yaw, shape.boxes![0].yaw, 'it stands as it was previewed');
    assert.ok(Math.abs(mine.footprint!.yaw! - yaw) <= Math.PI / 4 + 1e-9, 'turned no further than it must be');
    assert.equal(reason(w, building, deposit, yaw, team), 'deposit-taken', 'a second one, while the first is being built');
    finish(mine);
  }
  const mine = w.units.find(u => u.deposit === gold.id)!;
  assert.equal(reason(w, 'goldmine', gold, 0, 1), 'deposit-taken', 'for anyone');
  w.units.splice(w.units.indexOf(mine), 1);
  assert.equal(reason(w, 'goldmine', gold), null, 'free again');
});

test('the listed builders, else the nearest free one, get the job; a move or hold order clears it', () => {
  const w = kingdom(); rich(w);
  const first = unitOf(w, 0, 'builder');
  const second = spawn(w, 0, 'builder', { x: first.x + 30, z: first.z - 30 }, -1);
  const keep = place(w, 'keep', spot(w, 'keep', start(w)));
  const [near, far] = [first, second].sort((a, b) => Math.hypot(a.x - keep.x, a.z - keep.z) - Math.hypot(b.x - keep.x, b.z - keep.z));
  assert.deepEqual([near.job, far.job], [keep.id, undefined]);
  finish(keep);
  const farm = place(w, 'farm', spot(w, 'farm', MIDDLE));
  assert.equal([first, second].filter(b => b.job === farm.id).length, 1, 'a job on a finished building is over');
  assert.equal(applyAction(w, 0, { type: 'order', ids: [first.id], order: 'follow' }), true);
  const job = first.job;
  assert.ok(job !== undefined, 'an order it ignores leaves the job');
  applyAction(w, 0, { type: 'order', ids: [first.id], order: 'move', point: MIDDLE });
  applyAction(w, 0, { type: 'order', ids: [second.id], order: 'hold' });
  assert.deepEqual([first.job, second.job], [undefined, undefined]);
  const at = spot(w, 'farm', MIDDLE);
  assert.equal(applyAction(w, 0, { type: 'build', building: 'farm', point: at, ids: [unitOf(w, 1, 'builder').id] }), false, 'another seat\'s builder');
  assert.equal(applyAction(w, 0, { type: 'build', building: 'farm', point: at, ids: 'all' }), false);
  assert.equal(applyAction(w, 0, { type: 'build', building: 'farm', point: at, ids: [first.id, second.id] }), true);
  const listed = w.units.at(-1)!;
  assert.deepEqual([first.job, second.job], [listed.id, listed.id]);
});

test('an unfinished Keep shoots nobody and is not home; a finished one does both', () => {
  const w = kingdom();
  const keep = place(w, 'keep', spot(w, 'keep', start(w)));
  assert.deepEqual([home(w, 0).base.x, home(w, 0).base.z], [start(w).x, start(w).z]);
  const enemy = unitOf(w, 1, 'hero');
  placeUnit(w, enemy, { x: keep.x + 18, z: keep.z }); enemy.goal = { x: enemy.x, z: enemy.z };
  for (const u of w.units) if (u.team === 0 && u !== keep) u.hp = 0;
  const shot = () => w.effects.some(effect => effect.source === keep.id);
  for (let i = 0; i < 100; i++) { step(w, 0.05); assert.equal(shot(), false); }
  finish(keep);
  let fired = false;
  for (let i = 0; i < 100 && !fired; i++) { step(w, 0.05); fired = shot(); }
  assert.ok(fired);
  assert.deepEqual([home(w, 0).base.x, home(w, 0).base.z], [keep.x, keep.z]);
});

test('a decoded World has the site, its Deposit, its footprint and the job as the server has them', () => {
  const w = kingdom(); rich(w); w.networked = true;
  const encoder = new SnapshotEncoder(), decoder = new SnapshotDecoder();
  encoder.next(w);
  decoder.full(JSON.parse(encoder.full(w)), encoder.seq);
  const send = () => {
    encoder.next(w);
    const { base, patch, fx } = JSON.parse(encoder.delta()!);
    const client = decoder.delta(encoder.seq, base, patch, fx)!;
    for (const unit of worldSnapshot(w).units) {
      const got = client.units.find(u => u.id === unit.id)!;
      assert.deepEqual([got.build, got.deposit, got.job], [unit.build, unit.deposit, unit.job], unit.kind);
      if (unit.footprint) for (const key of ['halfWidth', 'halfDepth', 'yaw'] as const) assert.ok(Math.abs(got.footprint![key] - unit.footprint[key]) <= 0.001);
    }
    assert.equal(client.units.length, w.units.length);
    return client;
  };
  const keep = place(w, 'keep', spot(w, 'keep', start(w)));
  send(); finish(keep);
  const gold = w.kingdom!.deposits.find(d => d.resource === 'gold')!;
  const mine = place(w, 'goldmine', gold);
  const client = send();
  assert.equal(client.units.find(u => u.id === mine.id)!.deposit, gold.id);
  assert.equal(client.units.find(u => u.id === mine.id)!.build!.need, 30);
  assert.equal(walkable(gold, client.map, client.structures, client.units), false);
  mine.build!.done = 12; send();
  finish(mine); send();
  const full = new SnapshotDecoder().full(JSON.parse(encoder.full(w)));
  assert.equal(full.units.find(u => u.id === mine.id)!.deposit, gold.id);
});

test('the server gets a coded reason, an AI player builds the same way and a classic match refuses both', () => {
  const w = kingdom();
  assert.equal(actionRefusal(w, 0, { type: 'build', building: 'farm', point: MIDDLE })?.reason, 'needs-keep');
  assert.equal(applyAction(w, 0, { type: 'build', building: 'farm', point: MIDDLE }), false);
  const ai = w.players.find(p => p.controller === 'ai')!.id;
  assert.equal(applyAiAction(w, ai, { type: 'build', building: 'keep', point: spot(w, 'keep', start(w, ai), ai) }), true);
  const site = w.units.at(-1)!;
  assert.equal(applyAiAction(w, ai, { type: 'cancelBuild', id: site.id }), true);

  const classic = createWorld(), before = classic.units.length;
  const build = { type: 'build', building: 'farm', point: MIDDLE }, cancel = { type: 'cancelBuild', id: unitOf(classic, 0, 'base').id };
  for (const action of [build, cancel]) {
    assert.equal(applyAction(classic, 0, action), false);
    assert.equal(actionRefusal(classic, 0, action)?.reason, 'not-kingdom');
  }
  assert.equal(classic.units.length, before);
});

test('whether a building closes ground in: looking close by first gives the answer of the whole walk grid', () => {
  const w = kingdom(); rich(w);
  raise(w, 'keep', start(w));
  for (const id of ['barracks', 'farm', 'farm', 'farm']) raise(w, id, start(w));
  const { starts, deposits, woods } = w.kingdom!, targets = [...starts, ...deposits, ...woods];
  let seed = 7, cut = 0;
  const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let i = 0; i < 400; i++) {
    // Every other one is a long bar, as only such a one cuts anything off.
    const box = { x: start(w).x + next() * 200 - 100, z: start(w).z + next() * 200 - 100, halfWidth: 2 + next() * (i % 2 ? 60 : 8), halfDepth: 1 + next() * 8, yaw: next() * 3 };
    const whole = footprintCutsOff(box, targets, w.map, w.structures, w.units);
    assert.equal(closesIn(w, box, targets, w.units), whole, JSON.stringify(box));
    cut += Number(whole);
  }
  assert.ok(cut > 3 && cut < 200, `${cut} cut something off`);
});
