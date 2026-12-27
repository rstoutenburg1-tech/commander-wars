import assert from 'node:assert/strict';
import test from 'node:test';
import { lit } from './fixtures/lit';
import { staff } from './fixtures/workers';
import { damageUnit } from '../src/game/combat';
import {
  actionRefusal, applyAction, bodyFits, cardActions, createWorld, defaultSettings, distance, placeUnit, spawn, step, walkable,
  type GameAction, type Point, type Unit, type World,
} from '../src/game/core';
import { buildRefusal, canSee, felledTrees, kingdomBuildings, previewAction, stepSight, wallRefusal } from '../src/game/kingdom';
import { rallyPointRefusal } from '../src/game/core';
import { unitDefinition, type Kind } from '../src/game/units';
import { quantize, worldSnapshot } from '../src/network/delta';
import { seatSnapshot } from '../src/network/seat-snapshot';

// Kingdom mode (ADR 0016), fog of war: orders and refusals are answered by what the seat can see, and escorts.

function kingdom(): World {
  const settings = { ...defaultSettings(), mode: 'kingdom' as const };
  settings.slots.forEach((slot, i) => { slot.alliance = i; slot.controller = 'human'; });
  return createWorld(settings);
}
const run = (w: World, seconds: number, each?: () => void) => { for (let i = 0; i < Math.round(seconds / 0.05); i++) { step(w, 0.05); each?.(); } };
function until(w: World, limit: number, done: () => boolean, each?: () => void) {
  const from = w.time;
  while (!done()) { assert.ok(w.time - from < limit, `not done within ${limit} s`); step(w, 0.05); each?.(); }
}
/** Lets the sight be worked out again without the World playing on. */
function look(w: World) { w.step = (w.step ?? 0) + 1; w.time += 0.05; stepSight(w); }
function put(w: World, team: number, kind: Kind, at: Point, regiment = -1, yaw = 0): Unit {
  const troop = unitDefinition(kind).category === 'troop';
  const unit = spawn(w, team, kind, { x: at.x, z: at.z }, troop ? Math.max(0, regiment) : -1);
  unit.x = at.x; unit.z = at.z; unit.goal = { x: at.x, z: at.z };
  const footprint = unitDefinition(kind).footprint ?? (unitDefinition(kind).category === 'structure-unit' ? { halfWidth: 4, halfDepth: 1 } : undefined);
  if (footprint) unit.footprint = { ...footprint, yaw };
  return unit;
}
const act = (w: World, action: GameAction, seat = 0) => assert.equal(applyAction(w, seat, action), true, `${action.type}: ${actionRefusal(w, seat, action)?.reason}`);
const men = (w: World, team: number, kind: Kind, count: number, at: Point, regiment = 0) =>
  Array.from({ length: count }, (_, i) => { const u = put(w, team, kind, { x: at.x + (i % 4) * 1.6, z: at.z + Math.floor(i / 4) * 1.6 }, regiment); placeUnit(w, u, u); u.goal = { x: u.x, z: u.z }; return u; });
const centre = (units: readonly Unit[]) => ({ x: units.reduce((s, u) => s + u.x, 0) / units.length, z: units.reduce((s, u) => s + u.z, 0) / units.length });
const message = (w: World, seat = 0) => JSON.stringify(quantize(seatSnapshot(w, seat)));

/** Open ground: a point with room for a body from it to 70 m east and 12 m north and south. */
let cached: Point | undefined;
function openGround(): Point {
  if (cached) return cached;
  const w = kingdom();
  w.units.length = 0;
  const fits = (p: Point) => walkable(p, w.map, w.structures, w.units) && bodyFits(p, 1.5, w.map, w.structures, w.units) && Math.hypot(p.x - w.map.merchant.x, p.z - w.map.merchant.z) > w.map.merchant.radius + 10;
  for (let r = 0; r < 220; r += 6) for (let i = 0; i < 36; i++) {
    const at = { x: 40 + r * Math.cos(i / 36 * Math.PI * 2), z: 40 + r * Math.sin(i / 36 * Math.PI * 2) };
    let good = true;
    for (let x = -4; good && x <= 70; x += 3) for (let z = -12; good && z <= 12; z += 4) good = fits({ x: at.x + x, z: at.z + z });
    if (good) return cached = at;
  }
  throw new Error('no open ground');
}
const from = (dx: number, dz = 0) => ({ x: openGround().x + dx, z: openGround().z + dz });
/** Every seat has a builder far off, so that nobody is out of the match. */
function bare(): World {
  const w = kingdom();
  w.units = w.units.filter(u => u.kind === 'builder');
  return w;
}
/** Somewhere nobody of seat 0 near the open ground can see. */
const DARK = [{ x: -200, z: 200 }, { x: 200, z: -200 }, { x: -200, z: -200 }, { x: 200, z: 200 }];
function darkSpot(w: World, i: number): Point {
  const spot = DARK.filter(p => distance(p, openGround()) > 130 && w.units.filter(u => u.team === 0).every(u => distance(u, p) > 70))[i];
  assert.ok(spot);
  return spot;
}
function hide(w: World, unit: Unit, at: Point) { unit.x = at.x; unit.z = at.z; unit.goal = { x: at.x, z: at.z }; }

// Probing.

/** Seat 0 with a few things of its own, and enemy things it has never seen. */
function probeWorld() {
  const w = bare(), dark = darkSpot(w, 0);
  const keep = put(w, 0, 'base', from(-30)), hero = put(w, 0, 'hero', from(0)), builder = put(w, 0, 'builder', from(-2, 3));
  const troops = men(w, 0, 'footman', 4, from(2)), barracks = put(w, 0, 'barracks', from(-10, 25)), tower = put(w, 0, 'timbertower', from(-10, -20));
  const archer = put(w, 0, 'archer', from(-10, -16), 1);
  Object.assign(w.players[0], { gold: 1e5, wood: 1e5, ore: 1e5, tier: 3 });
  const hidden = [put(w, 1, 'footman', dark), put(w, 1, 'farm', { x: dark.x + 20, z: dark.z }), put(w, 1, 'timbergate', { x: dark.x, z: dark.z + 20 }),
    put(w, 1, 'cart', { x: dark.x + 8, z: dark.z }), put(w, 1, 'timbertower', { x: dark.x - 20, z: dark.z }), put(w, 1, 'hero', { x: dark.x + 4, z: dark.z + 4 })];
  look(w);
  for (const u of hidden) assert.equal(canSee(w, 0, u), false, u.kind);
  return { w, keep, hero, builder, troops, barracks, tower, archer, hidden };
}

test('an id the seat does not know of is answered as an id that does not exist, for every action and card that takes one', () => {
  const point = () => from(20);
  type Make = (s: ReturnType<typeof probeWorld>, id: number) => unknown;
  const mine = (s: ReturnType<typeof probeWorld>) => s.troops.map(u => u.id);
  const actions: Record<string, Make> = {
    ...Object.fromEntries(['move', 'advance', 'attack', 'hold', 'retreat', 'follow'].flatMap(order => [
      [`${order} troops`, ((s, id) => ({ type: 'order', ids: mine(s), order, point: point(), target: id })) as Make],
      [`${order} one`, ((s, id) => ({ type: 'order', ids: [s.troops[0].id], order, point: point(), target: id })) as Make],
      [`${order} hero`, ((s, id) => ({ type: 'order', ids: [s.hero.id], order, point: point(), target: id })) as Make],
      [`${order} regiment`, ((_s, id) => ({ type: 'order', ids: [], regiments: [0], order, point: point(), target: id })) as Make],
    ])),
    'order ids': (s, id) => ({ type: 'order', ids: [s.hero.id, id], order: 'move', point: point() }),
    assign: (_s, id) => ({ type: 'assign', ids: [id], index: 2 }),
    'assign with own': (s, id) => ({ type: 'assign', ids: [s.troops[0].id, id], index: 2 }),
    escort: (s, id) => ({ type: 'escort', ids: [s.troops[0].id, id] }),
    rejoin: (_s, id) => ({ type: 'rejoin', ids: [id] }),
    'work target': (s, id) => ({ type: 'work', ids: [s.builder.id], target: id }),
    'work builder': (s, id) => ({ type: 'work', ids: [id], target: s.barracks.id }),
    demolish: (_s, id) => ({ type: 'demolish', id }),
    cancelBuild: (_s, id) => ({ type: 'cancelBuild', id }),
    train: (_s, id) => ({ type: 'train', building: id, kind: 'footman' }),
    cancelTrain: (_s, id) => ({ type: 'cancelTrain', building: id, index: 0 }),
    buildingRegiment: (_s, id) => ({ type: 'buildingRegiment', id, index: 1 }),
    rallyPoint: (_s, id) => ({ type: 'rallyPoint', source: id, point: point() }),
    gate: (_s, id) => ({ type: 'gate', action: 'lock', gate: id }),
    'garrison tower': (s, id) => ({ type: 'garrison', unit: s.archer.id, tower: id }),
    'garrison unit': (s, id) => ({ type: 'garrison', unit: id, tower: s.tower.id }),
    dismount: (_s, id) => ({ type: 'dismount', unit: id }),
    upgradeStructure: (_s, id) => ({ type: 'upgradeStructure', id }),
    'build ids': (_s, id) => ({ type: 'build', building: 'farm', point: from(0, -25), ids: [id] }),
    'buildWall ids': (_s, id) => ({ type: 'buildWall', from: from(14, -8), to: from(14, 8), ids: [id] }),
  };
  const answer = (make: Make, pick: (s: ReturnType<typeof probeWorld>) => number) => {
    const s = probeWorld(), action = make(s, pick(s));
    const refusal = actionRefusal(s.w, 0, action), accepted = applyAction(s.w, 0, action);
    return JSON.stringify([accepted, refusal, quantize(worldSnapshot(s.w))]);
  };
  const card = (slot: string, pick: (s: ReturnType<typeof probeWorld>) => number, ids: (s: ReturnType<typeof probeWorld>) => number[]) => {
    const s = probeWorld(), list = cardActions(s.w, 0, { ids: new Set(ids(s)) }, slot, { point: point(), target: pick(s) });
    return JSON.stringify([list.map(a => [applyAction(s.w, 0, a), actionRefusal(s.w, 0, a), a.type === 'order' && a.order]), quantize(worldSnapshot(s.w))]);
  };
  const nothing = 99999, count = probeWorld().hidden.length;
  for (const [name, make] of Object.entries(actions)) {
    const expected = answer(make, () => nothing);
    for (let i = 0; i < count; i++) assert.equal(answer(make, s => s.hidden[i].id), expected, `${name}: ${probeWorld().hidden[i].kind}`);
  }
  for (const ids of [mine, (s: ReturnType<typeof probeWorld>) => [s.hero.id], (s: ReturnType<typeof probeWorld>) => [s.troops[0].id]]) for (const slot of ['move', 'attackMove', 'stop', 'hold', 'retreat', 'escort']) {
    const expected = card(slot, () => nothing, ids);
    for (let i = 0; i < count; i++) assert.equal(card(slot, s => s.hidden[i].id, ids), expected, `card ${slot}`);
  }
});

// Chasing.

const CASES: { name: string; kind: Kind; count: number; ordered: number; away: number }[] = [
  { name: 'a Regiment', kind: 'footman', count: 6, ordered: 6, away: 32 },
  { name: 'a lone soldier', kind: 'footman', count: 6, ordered: 1, away: 32 },
  { name: 'the hero', kind: 'hero', count: 1, ordered: 1, away: 36 },
  { name: 'a siege engine', kind: 'catapult', count: 2, ordered: 2, away: 46 },
  { name: 'archers', kind: 'archer', count: 6, ordered: 6, away: 32 },
];

/** The attackers, an enemy builder in sight of them (he never fights back), and the order to attack him, one step old. */
function chase(c: typeof CASES[number]) {
  const w = bare();
  const own = c.kind === 'hero' ? [put(w, 0, 'hero', from(0))] : men(w, 0, c.kind, c.count, from(0));
  const quarry = put(w, 1, 'builder', from(c.away, 2));
  quarry.hp = quarry.maxHp = 1e6;
  look(w);
  act(w, { type: 'order', ids: own.slice(0, c.ordered).map(u => u.id), order: 'attack', point: { x: quarry.x, z: quarry.z }, target: quarry.id });
  step(w, 0.05);
  return { w, own, ordered: own.slice(0, c.ordered), quarry, seen: { x: quarry.x, z: quarry.z } };
}

for (const c of CASES) test(`${c.name} goes on to where the enemy was last seen, and nothing it is sent follows him`, () => {
  // Three worlds that differ only in what becomes of him out of sight.
  const worlds = [0, 1, 2].map(() => chase(c));
  const [a, b, dead] = worlds;
  hide(a.w, a.quarry, darkSpot(a.w, 0)); hide(b.w, b.quarry, darkSpot(b.w, 1));
  hide(dead.w, dead.quarry, darkSpot(dead.w, 0));
  const lone = c.ordered < c.count || c.kind === 'hero';
  const done = () => a.ordered.every(u => u.order === 'advance' && u.target === undefined);
  let ticks = 0;
  for (; !done() && ticks < 1200; ticks++) {
    for (const s of worlds) step(s.w, 0.05);
    // Once he has been out of sight for a step, he dies there.
    if (ticks === 1) { dead.quarry.hp = 0; dead.w.units.splice(dead.w.units.indexOf(dead.quarry), 1); }
    hide(a.w, a.quarry, { x: darkSpot(a.w, 0).x - ticks % 40, z: darkSpot(a.w, 0).z });
    hide(b.w, b.quarry, { x: darkSpot(b.w, 1).x, z: darkSpot(b.w, 1).z + ticks % 30 });
    assert.equal(message(b.w), message(a.w), `another place out of sight, tick ${ticks}`);
    assert.equal(message(dead.w), message(a.w), `dead out of sight, tick ${ticks}`);
    for (const u of a.ordered) assert.ok(distance(u.goal, a.seen) < 12, `the goal stays at the last sighting: ${distance(u.goal, a.seen).toFixed(1)} m`);
  }
  assert.ok(done(), 'gave the chase up');
  const reached = centre(a.ordered);
  assert.ok(distance(reached, a.seen) < (c.name === 'a siege engine' ? 12 : 9), `stands where he was last seen: ${distance(reached, a.seen).toFixed(1)} m`);
  if (!lone) assert.equal(a.w.regiments.find(r => r.team === 0 && r.index === 0)!.movement, 'advance');
  run(a.w, 5);
  assert.ok(distance(centre(a.ordered), reached) < 4, 'and stays');
});

for (const c of CASES) test(`${c.name} takes the chase up again when he is seen again on the way`, () => {
  const s = chase(c);
  hide(s.w, s.quarry, darkSpot(s.w, 0));
  run(s.w, 1);
  const again = from(c.away, -10);
  hide(s.w, s.quarry, again);
  until(s.w, 3, () => canSee(s.w, 0, s.quarry));
  const hp = s.quarry.hp;
  until(s.w, 60, () => s.quarry.hp < hp);
  assert.ok(s.ordered.every(u => u.target === s.quarry.id));
});

test('an enemy seen to die is given up as ever, and only then', () => {
  const s = chase(CASES[0]), r = s.w.regiments.find(r => r.team === 0 && r.index === 0)!;
  damageUnit(s.w, s.quarry, s.ordered[0], 1e7);
  run(s.w, 0.2);
  assert.equal(r.target, undefined);
  assert.ok(distance(r.goal, centre(s.ordered)) < 6, 'fights on where it is');
});

test('automatic targets and tower men are only enemies in sight', () => {
  const w = bare();
  const own = men(w, 0, 'archer', 4, from(0));
  const enemy = put(w, 1, 'footman', from(8));
  run(w, 0.2);
  assert.ok(own.some(u => u.autoTarget === enemy.id), 'in sight and in reach');
  // As if unseen: the alliance's last look did not have him.
  const sight = w.fog!.alliances[0];
  sight.visible = []; sight.revealed = {};
  const goals = JSON.stringify(own.map(u => u.goal));
  const hp = enemy.hp;
  hide(w, enemy, darkSpot(w, 0));
  run(w, 1);
  assert.ok(own.every(u => u.autoTarget === undefined));
  assert.equal(JSON.stringify(own.map(u => u.goal)), goals);
  assert.ok(enemy.hp <= hp);
});

test('a building remembered but gone is marched at, and found gone only when its spot is seen', () => {
  const make = (stands: boolean) => {
    const w = bare();
    const own = men(w, 0, 'footman', 6, from(0)), scout = put(w, 0, 'footman', from(40, 8), 1);
    const farm = put(w, 1, 'farm', from(62, 0));
    look(w);
    assert.equal(canSee(w, 0, farm), true);
    hide(w, scout, darkSpot(w, 1)); w.units.splice(w.units.indexOf(scout), 1);
    look(w);
    assert.equal(canSee(w, 0, farm), false);
    if (!stands) w.units.splice(w.units.indexOf(farm), 1);
    look(w);
    act(w, { type: 'order', ids: own.map(u => u.id), order: 'attack', point: from(0, 10), target: farm.id });
    return { w, own, farm, r: w.regiments.find(r => r.team === 0 && r.index === 0)! };
  };
  const there = make(true), gone = make(false);
  assert.equal(actionRefusal(gone.w, 0, { type: 'order', ids: gone.own.map(u => u.id), order: 'attack', point: from(0), target: gone.farm.id }), null);
  assert.ok(distance(gone.r.goal, gone.farm) < 22, `toward where it was seen, not to the click: ${distance(gone.r.goal, gone.farm).toFixed(1)} m`);
  let ticks = 0;
  for (; ticks < 600 && !canSee(there.w, 0, there.farm); ticks++) {
    assert.equal(message(gone.w), message(there.w), `told nothing before the spot is seen, tick ${ticks}`);
    step(there.w, 0.05); step(gone.w, 0.05);
  }
  assert.ok(canSee(there.w, 0, there.farm));
  until(gone.w, 60, () => gone.r.movement === 'advance' && gone.r.target === undefined);
  assert.ok(distance(centre(gone.own), gone.farm) < 25, 'as an advance to that point');
  const hp = there.farm.hp;
  until(there.w, 90, () => there.farm.hp < hp);
});

test('a hero sent at a building out of sight goes there, not to where his last enemy was seen', () => {
  const w = bare(), hero = put(w, 0, 'hero', from(0)), farm = put(w, 1, 'farm', from(62, 0)), scout = put(w, 0, 'footman', from(40, 8), 1), enemy = put(w, 1, 'footman', from(-14, 0));
  look(w);
  act(w, { type: 'order', ids: [hero.id], order: 'attack', point: from(-14), target: enemy.id });
  step(w, 0.05);
  hide(w, scout, darkSpot(w, 1)); w.units.splice(w.units.indexOf(scout), 1); hide(w, enemy, darkSpot(w, 2));
  look(w);
  assert.equal(canSee(w, 0, farm), false);
  act(w, { type: 'order', ids: [hero.id], order: 'attack', point: farm, target: farm.id });
  step(w, 0.05);
  assert.ok(distance(hero.goal, farm) < 22, `${distance(hero.goal, farm).toFixed(1)} m from it`);
});

// Refusals.

test('two Worlds that differ only in hidden things refuse the same, for every building, wall line and Rally Point', t => {
  const make = (hidden: boolean) => {
    const w = kingdom(), start = w.kingdom!.starts[0];
    Object.assign(w.players[0], { gold: 1e5, wood: 1e5, ore: 1e5, tier: 3 });
    const keep = put(w, 0, 'base', start), barracks = put(w, 0, 'barracks', { x: start.x + (start.x < 0 ? 24 : -24), z: start.z });
    look(w);
    let added = 0;
    if (hidden) {
      const kinds: Kind[] = ['farm', 'timberwall', 'timbertower', 'goldmine', 'footman', 'timbergate', 'barracks', 'ram'];
      let i = 0;
      const mine = w.units.filter(u => u.team === 0), before = w.nextId;
      for (let x = -130; x <= 130; x += 11) for (let z = -130; z <= 130; z += 11) put(w, 1, kinds[i++ % kinds.length], { x: start.x + x, z: start.z + z });
      // Only what seat 0 cannot see, and nothing on top of its own.
      look(w);
      w.units = w.units.filter(u => u.id < before || !canSee(w, 0, u) && mine.every(own => distance(own, u) > 25));
      added += w.units.filter(u => u.id >= before).length;
      for (const deposit of w.kingdom!.deposits) {
        const mine = put(w, 1, deposit.resource === 'gold' ? 'goldmine' : 'quarry', deposit);
        mine.deposit = deposit.id;
        look(w);
        if (canSee(w, 0, mine)) w.units.splice(w.units.indexOf(mine), 1); else added++;
      }
      look(w);
    }
    return { w, start, keep, barracks, added };
  };
  const clean = make(false), laden = make(true);
  assert.ok(laden.added > 100, `${laden.added} hidden things`);
  look(clean.w);
  const buildings = [...kingdomBuildings().map(b => b.id), 'gate', 'tower'];
  const counts: Record<string, number> = {};
  const same = (what: string, ask: (s: ReturnType<typeof make>) => unknown) => {
    const a = ask(clean) as { reason: string } | null, b = ask(laden);
    assert.deepEqual(b, a, what);
    counts[a?.reason ?? 'accepted'] = (counts[a?.reason ?? 'accepted'] ?? 0) + 1;
  };
  for (let x = -96; x <= 96; x += 24) for (let z = -96; z <= 96; z += 24) {
    const at = { x: clean.start.x + x, z: clean.start.z + z };
    for (const id of buildings) same(`${id} at ${x}, ${z}`, s => buildRefusal(s.w, 0, id, at, 0));
    for (const to of [{ x: at.x + 30, z: at.z }, { x: at.x, z: at.z + 90 }]) same(`wall at ${x}, ${z}`, s => wallRefusal(s.w, 0, at, to));
    same(`rally at ${x}, ${z}`, s => rallyPointRefusal(s.w, 0, s.barracks.id, at));
  }
  for (const deposit of clean.w.kingdom!.deposits) same(`mine ${deposit.id}`, s => buildRefusal(s.w, 0, deposit.resource === 'gold' ? 'goldmine' : 'quarry', deposit, 0));
  t.diagnostic(JSON.stringify(counts));
  assert.ok(counts.accepted > 40 && counts.blocked > 20);
});

test('an enemy mill nobody has seen does not show by the trees it felled', () => {
  const at = from(20), foe = from(38);
  // Trees round both mills; the enemy's stands on some of them, which seat 0's would have counted.
  const obstacles = Array.from({ length: 77 }, (_, i) => ({ id: `tree-${i}`, shape: 'circle' as const, x: at.x - 10 + i % 11 * 4, z: at.z - 12 + Math.floor(i / 11) * 4, r: 0.6 }));
  const make = (mill: boolean) => {
    const settings = { ...defaultSettings(), mode: 'kingdom' as const };
    settings.slots.forEach((slot, i) => { slot.alliance = i; slot.controller = 'human'; });
    const w = createWorld(settings, { obstacles: { version: 1, map: 'default', obstacles } });
    w.units = w.units.filter(u => u.kind === 'builder');
    Object.assign(w.players[0], { gold: 1e5, wood: 1e5, ore: 1e5, tier: 3 });
    put(w, 0, 'base', w.kingdom!.starts[0]);
    if (mill) put(w, 1, 'lumbermill', foe);
    look(w);
    return w;
  };
  const without = make(false), hidden = make(true), standing = hidden.units.find(u => u.kind === 'lumbermill')!;
  assert.ok(!canSee(hidden, 0, standing) && felledTrees(hidden).size > 5);
  const ask = (w: World, dx: number, dz: number, seat = 0) => previewAction(w, seat, { type: 'build', building: 'lumbermill', point: { x: at.x + dx, z: at.z + dz } });
  const felled = new Set([...felledTrees(hidden)].map(i => hidden.obstacleRules!.entries[i].tree!).map(t => `${t.x},${t.z}`));
  /** How many of the felled trees the answers name. */
  const named = () => {
    let count = 0;
    for (let dx = -18; dx <= 18; dx += 6) for (let dz = -18; dz <= 18; dz += 6) count += ask(hidden, dx, dz).trees!.filter(t => felled.has(`${t.x},${t.z}`)).length;
    return count;
  };
  for (let dx = -18; dx <= 18; dx += 6) for (let dz = -18; dz <= 18; dz += 6) assert.deepEqual(ask(hidden, dx, dz), ask(without, dx, dz), `${dx}, ${dz}`);
  assert.ok(named() > 5);
  // Seen, and remembered after, it has felled them for seat 0 as well.
  const scout = put(hidden, 0, 'footman', { x: foe.x, z: foe.z + 16 });
  look(hidden);
  assert.ok(canSee(hidden, 0, standing));
  assert.equal(named(), 0);
  hide(hidden, scout, hidden.kingdom!.starts[0]); look(hidden);
  assert.ok(!canSee(hidden, 0, standing));
  assert.equal(named(), 0);
});

test('the first Keep can be placed at the start, at once', () => {
  const w = kingdom(), start = w.kingdom!.starts[0];
  let spot: Point | undefined;
  for (let ring = 0; ring < 30 && !spot; ring += 2) for (let i = 0; i < 24 && !spot; i++) {
    const at = { x: start.x + ring * Math.cos(i / 24 * Math.PI * 2), z: start.z + ring * Math.sin(i / 24 * Math.PI * 2) };
    if (!buildRefusal(w, 0, 'keep', at, 0)) spot = at;
  }
  assert.ok(spot, 'a Keep near the start');
  act(w, { type: 'build', building: 'keep', point: spot!, yaw: 0 });
  assert.ok(w.units.some(u => u.team === 0 && u.kind === 'base' && u.build));
});

test('troops advance through the dark into walls they have never seen, see them, and break in', () => {
  const w = bare(), at = from(75);
  Object.assign(w.players[1], { gold: 1e6, wood: 1e6, ore: 1e6, tier: 3 });
  const balance = w.balance;
  lit(w);
  put(w, 1, 'base', { x: w.kingdom!.starts[1].x, z: w.kingdom!.starts[1].z });
  const corners = [[-9, -9], [9, -9], [9, 9], [-9, 9]].map(([x, z]) => ({ x: at.x + x, z: at.z + z }));
  const before = w.nextId;
  corners.forEach((a, i) => act(w, { type: 'buildWall', from: a, to: corners[(i + 1) % 4] }, 1));
  w.balance = balance;
  const pieces = w.units.filter(u => u.id >= before);
  for (const u of pieces) { delete u.build; u.hp = u.maxHp = 120; }
  const own = men(w, 0, 'footman', 8, from(0));
  look(w);
  assert.ok(pieces.every(u => !canSee(w, 0, u)));
  act(w, { type: 'order', ids: own.map(u => u.id), order: 'advance', point: at });
  let chosen = false;
  until(w, 150, () => own.every(u => distance(u, at) < 9), () => {
    for (const u of own) if (u.breach?.piece !== undefined) { chosen = true; const piece = w.units.find(p => p.id === u.breach!.piece); if (piece && u.hp > 0) assert.ok(canSee(w, 0, piece) || w.fog!.alliances[0].memory[piece.id], 'only a piece seen or remembered'); }
  });
  assert.ok(chosen);
});

// Escorts.

/** A Keep inside a ring of walls with one Gate, a mine outside, and two Regiments of seat 0. */
function caravanWorld() {
  const w = kingdom(), balance = w.balance, start = w.kingdom!.starts[0];
  Object.assign(w.players[0], { gold: 1e5, wood: 1e5, ore: 1e5, tier: 3 });
  lit(w);
  put(w, 0, 'base', start);
  const inward = Math.atan2(-start.z, -start.x);
  const corners = Array.from({ length: 4 }, (_, i) => ({ x: start.x + Math.cos(inward + Math.PI / 4 + i * Math.PI / 2) * 40, z: start.z + Math.sin(inward + Math.PI / 4 + i * Math.PI / 2) * 40 }));
  corners.forEach((a, i) => act(w, { type: 'buildWall', from: a, to: corners[(i + 1) % 4] }));
  const side = 40 * Math.cos(Math.PI / 4);
  act(w, { type: 'build', building: 'gate', point: { x: start.x + Math.cos(inward) * side, z: start.z + Math.sin(inward) * side } });
  for (const u of w.units) if (u.build) { delete u.build; u.hp = u.maxHp; }
  for (const u of w.units) delete u.job;
  w.balance = balance;
  let mine: Unit | undefined;
  for (let away = 100; !mine && away < 200; away += 6) for (const turn of [0, 0.15, -0.15, 0.3, -0.3]) {
    const at = { x: start.x + Math.cos(inward + turn) * away, z: start.z + Math.sin(inward + turn) * away };
    if (bodyFits(at, 14, w.map, w.structures, w.units)) { mine = put(w, 0, 'goldmine', at); break; }
  }
  assert.ok(mine);
  staff(w, mine);
  run(w, 0.1);
  const gate = w.gates[0];
  return { w, start, mine: mine!, gate, carts: () => w.units.filter(u => u.producer === mine!.id && u.hp > 0) };
}

test('a Regiment escorts a Cart through a Kingdom Gate and back, never in its way, fights what comes at it, and holds when it is gone', t => {
  const bare = caravanWorld(), c = caravanWorld(), { w, start, carts } = c;
  run(w, 8); run(bare.w, 8);
  const cart = carts()[0];
  const own = men(w, 0, 'footman', 10, { x: cart.x + 3, z: cart.z + 3 });
  const second = men(w, 0, 'footman', 4, { x: cart.x - 6, z: cart.z + 3 }, 1);
  look(w);
  act(w, { type: 'order', ids: [...own, ...second].map(u => u.id), order: 'follow', target: cart.id });
  const r = w.regiments.find(r => r.team === 0 && r.index === 0)!;
  assert.deepEqual([r.movement, r.target], ['follow', cart.id]);
  const seen = seatSnapshot(w, 0).regiments.find(x => x.team === 0 && x.index === 0)!;
  assert.deepEqual([seen.movement, seen.target], ['follow', cart.id]);
  assert.ok(seatSnapshot(w, 1).regiments.every(x => x.team !== 0 || x.target === undefined && x.movement === 'hold'), 'others learn nothing of it');
  const trips = (world: World, watched: () => Unit[], steps: number, each?: () => void) => {
    let count = 0, held = watched().map(u => u.carrying);
    run(world, steps, () => { const now = watched().map(u => u.carrying); now.forEach((load, i) => { if (!load && held[i]) count++; }); held = now; each?.(); });
    return count;
  };
  let crossings = 0, inside = distance(cart, start) < 28, worst = 0, sum = 0, ticks = 0, still = 0, longest = 0, last = { x: cart.x, z: cart.z };
  const loads = trips(w, carts, 240, () => {
    const now = distance(cart, start) < 28;
    if (now !== inside) { crossings++; inside = now; }
    const gap = distance(centre(own), cart);
    worst = Math.max(worst, gap); sum += gap; ticks++;
    if (cart.order === 'move' && distance(cart, last) < 0.01) still += 0.05; else still = 0;
    longest = Math.max(longest, still);
    last = { x: cart.x, z: cart.z };
  });
  const alone = trips(bare.w, bare.carts, 240);
  t.diagnostic(`loads in 4 minutes: ${loads} escorted, ${alone} alone; Cart crossed the yard ${crossings} times; escort ${(sum / ticks).toFixed(1)} m off on average, ${worst.toFixed(0)} m at worst; longest standstill ${longest.toFixed(1)} s`);
  assert.ok(carts().includes(cart));
  assert.ok(crossings >= 4, 'through the Gate and back');
  assert.ok(loads >= alone - 1, 'not held up');
  assert.ok(longest < 4);
  assert.ok(sum / ticks < 22);
  // Attacked on the way.
  until(w, 90, () => distance(cart, start) > 55 && cart.order === 'move');
  const raiders = men(w, 1, 'footman', 2, { x: cart.x + 9, z: cart.z + 4 });
  for (const u of raiders) u.hp = u.maxHp = 150;
  look(w);
  until(w, 90, () => raiders.every(u => u.hp <= 0));
  assert.ok(cart.hp > 0, 'the Cart was saved');
  until(w, 60, () => distance(centre(own.filter(u => u.hp > 0)), cart) < 16);
  // Its loss.
  w.players[0].notices = [];
  damageUnit(w, cart, w.units.find(u => u.team === 1 && u.kind === 'hero')!, 1e6);
  run(w, 2);
  assert.deepEqual([r.movement, r.target], ['hold', undefined]);
  assert.equal(w.players[0].notices!.filter(n => /escorting/.test(n)).length, 1);
  const where = centre(own.filter(u => u.hp > 0));
  run(w, 10);
  assert.ok(distance(centre(own.filter(u => u.hp > 0)), where) < 3, 'holds where it is');
  assert.equal(w.players[0].notices!.filter(n => /escorting/.test(n)).length, 1, 'told once');
});

test('what may be escorted: own and allied workers and heroes, and nothing else', () => {
  const settings = { ...defaultSettings(), mode: 'kingdom' as const };
  settings.slots.forEach((slot, i) => { slot.alliance = i < 2 ? 0 : i; slot.controller = 'human'; });
  const w = createWorld(settings);
  men(w, 0, 'footman', 4, from(0));
  const allied = [put(w, 1, 'hero', from(12)), put(w, 1, 'builder', from(14)), put(w, 0, 'cart', from(16)), put(w, 0, 'builder', from(18))];
  const not = [put(w, 0, 'base', from(40)), put(w, 0, 'footman', from(10, 8), 1), put(w, 2, 'builder', from(8, -8)), put(w, 2, 'hero', darkSpot(w, 0))];
  look(w);
  const order = (target: number): GameAction => ({ type: 'order', ids: [], regiments: [0], order: 'follow', target });
  for (const unit of allied) { act(w, order(unit.id)); assert.equal(w.regiments.find(r => r.team === 0 && r.index === 0)!.target, unit.id, unit.kind); }
  for (const id of [...not.map(u => u.id), 99999]) {
    assert.equal(applyAction(w, 0, order(id)), false);
    assert.equal(actionRefusal(w, 0, order(id))?.reason, 'cannot-escort');
  }
  // Without a target it follows the hero, as before; stopping the hero's escorts leaves other escorts be.
  act(w, order(allied[1].id));
  act(w, { type: 'stopEscorts' });
  const r = w.regiments.find(r => r.team === 0 && r.index === 0)!;
  assert.deepEqual([r.movement, r.target], ['follow', allied[1].id]);
  act(w, { type: 'order', ids: [], regiments: [0], order: 'follow' });
  assert.deepEqual([r.movement, r.target], ['follow', undefined]);
});

test('what was plundered is shown to the taker\'s side and the loser\'s alone', () => {
  const w = bare();
  const hero = put(w, 0, 'hero', from(0)), farm = put(w, 1, 'farm', from(12));
  put(w, 1, 'footman', from(20)); put(w, 2, 'footman', from(16, 8));
  look(w);
  damageUnit(w, farm, hero, 1e7);
  const effects = (seat: number) => seatSnapshot(w, seat).effects.filter(e => e.kind === 'plunder');
  assert.equal(effects(0).length, 1);
  assert.equal(effects(1).length, 1);
  assert.equal(effects(2).length, 0, 'a third side that saw the building fall');
  assert.ok(seatSnapshot(w, 2).effects.length > 0);
});

test('a fallen hero\'s wait, which tells his Tier, is told to his own seat only', () => {
  const w = bare();
  const hero = put(w, 0, 'hero', from(0)), enemy = put(w, 1, 'hero', from(3));
  damageUnit(w, enemy, hero, 1e7);
  assert.ok(w.players[1].notices!.some(n => /Respawning in/.test(n)));
  assert.ok(w.players[0].notices!.some(n => /commander fell\.$/.test(n)));
});
