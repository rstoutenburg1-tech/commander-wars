import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { observeAiActions } from '../src/game/ai';
import { applyAction, createWorld, defaultSettings, distance, home, placeUnit, spawn, step, type Point, type Unit, type World } from '../src/game/core';
import { canSee, forceOpen, isDefence, isFinished, isGate } from '../src/game/kingdom';
import { isTroopDefinition, type Kind } from '../src/game/units';
import { worldSnapshot } from '../src/network/delta';
import { put } from './fixtures/kingdom-base';
import { staff } from './fixtures/workers';

// Kingdom mode (ADR 0016): how the computer player defends, attacks, retreats and raids. Small scenes: seat 0 is the computer, the others stand idle.

const FOE = 1;
/** Regiments an attack is made of. */
const inArmy = (u: Unit) => u.regiment >= 5 && u.regiment <= 7;

/** These towns have no Farms, and the fighting is not to be decided by hunger (kingdom-food.test.ts has that). */
function unfed(w: World) {
  const eats = w.balance.kingdom.food.eats as Record<string, number>;
  for (const kind of Object.keys(eats)) eats[kind] = 0;
}
/** Seat 0 with a Keep and no building list, seat 1 with a Keep; the first attack may come at `first` seconds. */
function scene(first = Infinity): World {
  const settings = defaultSettings();
  settings.mode = 'kingdom';
  settings.slots.forEach((slot, seat) => { slot.controller = seat === 0 ? 'ai' : 'human'; });
  const w = createWorld(settings), ai = w.balance.kingdom.ai as unknown as { order: unknown[]; difficulty: Record<string, { attack: Record<string, number>; raid: Record<string, number> }> };
  ai.order = [];
  unfed(w);
  Object.assign(ai.difficulty.normal.attack, { first, size: 10, guard: 3, rest: 20 });
  ai.difficulty.normal.raid.from = Infinity;
  for (const seat of [0, FOE]) { Object.assign(w.players[seat], { gold: 0, wood: 0, ore: 0, tier: 2 }); }
  return w;
}
const run = (w: World, seconds: number, each?: () => void) => { for (let i = 0; i < Math.round(seconds / 0.05); i++) { step(w, 0.05); if (each && i % 20 === 0) each(); } };
/** Steps until `done`; fails after `limit` seconds. */
function until(w: World, limit: number, done: () => boolean, what: string, each?: () => void) {
  const from = w.time;
  for (let i = 0; !done(); i++) { assert.ok(w.time - from < limit, `${what}: not within ${limit} s (phase ${w.kingdomAi?.[0]?.war.phase})`); step(w, 0.05); if (i % 20 === 0) each?.(); }
}
const REGIMENT: Record<string, number> = { footman: 0, archer: 1, musketeer: 2, knight: 3, ram: 4, catapult: 4 };
function men(w: World, team: number, kind: Kind, count: number, at: Point): Unit[] {
  return Array.from({ length: count }, (_, i) => {
    const u = spawn(w, team, kind, { x: at.x + (i % 5) * 2.2 - 4.4, z: at.z + Math.floor(i / 5) * 2.2 }, REGIMENT[kind]);
    placeUnit(w, u, u); u.goal = { x: u.x, z: u.z };
    return u;
  });
}
/** A finished mine on the gold Deposit of the seat's start. */
function mineOf(w: World, seat: number): Unit {
  const deposit = w.kingdom!.deposits.find(d => d.id.startsWith(`deposit-${seat}-`) && d.resource === 'gold')!, mine = spawn(w, seat, 'goldmine', deposit, -1);
  mine.x = deposit.x; mine.z = deposit.z; mine.goal = { x: mine.x, z: mine.z }; mine.deposit = deposit.id;
  return mine;
}
const troops = (w: World, team = 0) => w.units.filter(u => u.team === team && u.hp > 0 && isTroopDefinition(u.kind));
const army = (w: World) => troops(w).filter(inArmy);
const middle = (units: readonly Point[]) => ({ x: units.reduce((s, u) => s + u.x, 0) / units.length, z: units.reduce((s, u) => s + u.z, 0) / units.length });
const keep = (w: World, team: number) => w.units.find(u => u.team === team && u.hp > 0 && u.kind === 'base');
const war = (w: World) => w.kingdomAi![0].war;
/** Seat 0 has once looked at these places, all at the same moment, and remembers the buildings there. */
function glimpse(w: World, ...places: Point[]) {
  const scouts = places.map(at => spawn(w, 0, 'hero', at, -1));
  step(w, 0.05);
  for (const scout of scouts) w.units.splice(w.units.indexOf(scout), 1);
}
const beside = (at: Point, dx: number, dz: number): Point => ({ x: at.x + dx, z: at.z + dz });
/** The enemy's hero and builder out of the way. */
const alone = (w: World) => { for (const u of w.units) if (u.team === FOE && (u.kind === 'hero' || u.kind === 'builder')) w.units.splice(w.units.indexOf(u), 1); };

test('a raid on a mine is answered, by those at home and the hero, who go home afterwards', () => {
  const w = scene(), mine = mineOf(w, 0), at = home(w, 0).rally;
  men(w, 0, 'footman', 8, at); men(w, 0, 'archer', 4, beside(at, 0, 6));
  const raiders = men(w, FOE, 'footman', 4, beside(mine, 0, -18));
  assert.ok(applyAction(w, FOE, { type: 'order', ids: raiders.map(u => u.id), order: 'attack', point: { x: mine.x, z: mine.z }, target: mine.id }));
  until(w, 90, () => raiders.every(u => u.hp <= 0), 'the raiders beaten');
  assert.ok(mine.hp > 0);
  assert.ok(troops(w).filter(u => distance(u, mine) < 45).length >= 8, 'they went out to the mine');
  run(w, 90);
  assert.ok(troops(w).every(u => distance(u, at) < 45), 'and home again');
});

test('those at home do not go after an enemy far from everything of theirs', () => {
  const w = scene(), at = home(w, 0).rally;
  men(w, 0, 'footman', 8, at);
  men(w, FOE, 'footman', 3, beside(keep(w, 0)!, 90, -90));
  run(w, 40);
  assert.ok(troops(w).every(u => distance(u, at) < 45));
});

test('an army gathers outside, goes in one body, leaves a guard, and takes a Cart on its way', t => {
  const w = scene(5), at = home(w, 0).rally, target = keep(w, FOE)!;
  alone(w);
  men(w, 0, 'footman', 8, at); men(w, 0, 'archer', 6, beside(at, 0, 6)); men(w, 0, 'knight', 4, beside(at, 0, 12)); men(w, 0, 'ram', 1, beside(at, 8, 0));
  glimpse(w, beside(target, 30, 0));
  until(w, 150, () => war(w).phase === 'march', 'the march');
  const out = army(w), way = war(w).way;
  assert.ok(out.length >= 10, `${out.length} went`);
  assert.ok(troops(w).length - out.length >= 3, 'a guard stays');
  assert.ok(distance(middle(out), home(w, 0).base) > 50, 'they gathered outside');
  assert.ok(new Set(out.map(u => u.kind)).size >= 4, 'all arms together');
  // A Cart with a load, standing on their way.
  const place = way[Math.min(4, way.length - 1)], cart = spawn(w, FOE, 'cart', place, -1);
  cart.producer = mineOf(w, FOE).id; cart.carrying = { resource: 'gold', amount: 40 };
  let spread = 0, looks = 0;
  until(w, 400, () => target.hp < target.maxHp - 1, 'the Keep attacked', () => {
    if (cart.hp > 0) placeUnit(w, cart, place);
    if (war(w).phase !== 'march') return;
    const going = army(w), body = middle(going);
    looks++; if (going.filter(u => distance(u, body) <= 35).length >= going.length * 0.8) spread++;
  });
  t.diagnostic(`${spread} of ${looks} looks found them together`);
  assert.ok(looks > 30 && spread >= looks * 0.9, `${spread} of ${looks}`);
  assert.ok(cart.hp <= 0, 'the Cart was taken');
  assert.ok((w.players[0].plundered?.gold ?? 0) >= 40);
});

test('the first attack waits until a guard that can hold the town stays behind', () => {
  const w = scene(5), at = home(w, 0).rally, target = keep(w, FOE)!;
  // The guard the game plays with, not the scene's.
  const { guard } = createWorld().balance.kingdom.ai.difficulty.normal.attack;
  (w.balance.kingdom.ai.difficulty.normal.attack as { guard: number }).guard = guard;
  alone(w);
  men(w, 0, 'footman', 14, at);
  glimpse(w, beside(target, 30, 0));
  run(w, 60);
  assert.equal(army(w).length, 0, 'not with fewer than the guard and an army');
  men(w, 0, 'footman', 8, beside(at, 0, 8));
  until(w, 150, () => war(w).phase === 'march', 'the march');
  assert.ok(guard >= 7 && troops(w).length - army(w).length >= guard, `${troops(w).length - army(w).length} stay`);
});

test('it waits for more men before it goes against an army it has seen to be too strong', () => {
  const w = scene(5), at = home(w, 0).rally, target = keep(w, FOE)!;
  alone(w);
  men(w, 0, 'footman', 14, at);
  const theirs = men(w, FOE, 'knight', 16, beside(target, 20, 30));
  glimpse(w, beside(target, 30, 0), beside(target, 20, 34));
  run(w, 60);
  assert.ok(war(w).phase === 'home' && !army(w).length, 'too strong for fourteen footmen');
  assert.ok(theirs.every(u => u.hp > 0));
  until(w, 400, () => war(w).phase === 'march', 'it goes all the same after a long wait');
});

test('an army that is outmatched goes home, and comes back larger', () => {
  const w = scene(5), at = home(w, 0).rally, target = keep(w, FOE)!;
  men(w, 0, 'footman', 10, at); men(w, 0, 'archer', 4, beside(at, 0, 6));
  const guards = men(w, FOE, 'knight', 16, beside(target, 20, 30));
  glimpse(w, beside(target, 30, 0));
  until(w, 150, () => war(w).phase === 'march', 'the march');
  const first = army(w).length;
  until(w, 400, () => war(w).phase === 'return', 'the retreat');
  assert.equal(war(w).failed[FOE], 1);
  until(w, 400, () => war(w).phase === 'home', 'home');
  // No attack with what is left, and one with more when there are more.
  run(w, 60);
  assert.ok(war(w).phase === 'home' && !army(w).length);
  men(w, 0, 'footman', 20, at); men(w, 0, 'knight', 8, beside(at, 0, 12));
  for (const u of guards) u.hp = Math.min(u.hp, 1);
  until(w, 240, () => war(w).phase === 'march', 'the second march');
  assert.ok(army(w).length > first, `${army(w).length} after ${first}`);
  assert.equal(war(w).attacks, 2);
});

/** Wider than a Catapult throws from outside: the Keep is out of its reach until a piece is open. */
const WIDE = 60;
/** A closed ring round this Keep of seat 1, with a shut Gate toward seat 0's town when asked for; its wall pieces and Gate. */
function wallIn(w: World, target: Unit, material: 'timber' | 'stone' = 'timber', gate?: 'timber' | 'stone', radius = 34): { pieces: Unit[]; gate?: Unit; corners: Point[] } {
  const corners = Array.from({ length: 8 }, (_, i) => ({ x: target.x + Math.cos((i + 0.5) / 8 * Math.PI * 2) * radius, z: target.z + Math.sin((i + 0.5) / 8 * Math.PI * 2) * radius }));
  Object.assign(w.players[FOE], { gold: 5000, wood: 5000, ore: 5000 });
  const worker = spawn(w, FOE, 'builder', beside(target, 20, 0), -1);
  // A wide ring lies partly out of the Keep's sight: somebody looks at each stretch while it is put up.
  const lookers = radius > 34 ? corners.map((from, i) => spawn(w, FOE, 'builder', middle([from, corners[(i + 1) % 8]]), -1)) : [];
  if (lookers.length) step(w, 0.05);
  corners.forEach((from, i) => assert.ok(applyAction(w, FOE, { type: 'buildWall', from, to: corners[(i + 1) % 8], material, ids: [worker.id] })));
  const finish = () => { for (const u of w.units) if (u.build) { delete u.build; u.hp = u.maxHp; } };
  finish();
  if (gate) {
    const sides = corners.map((from, i) => middle([from, corners[(i + 1) % 8]])), door = sides.sort((a, b) => distance(a, home(w, 0).rally) - distance(b, home(w, 0).rally))[0];
    assert.ok(applyAction(w, FOE, { type: 'build', building: 'gate', material: gate, point: door, ids: [worker.id] }), 'a Gate');
    finish();
  }
  Object.assign(w.players[FOE], { gold: 0, wood: 0, ore: 0 });
  for (const u of [worker, ...lookers]) w.units.splice(w.units.indexOf(u), 1);
  const pieces = w.units.filter(u => u.team === FOE && isDefence(u) && u.hp > 0);
  assert.ok(pieces.length >= 16);
  return { pieces: pieces.filter(u => !isGate(u)), gate: pieces.find(isGate), corners };
}
const standing = (pieces: readonly Unit[]) => pieces.filter(u => u.hp > 0).length;
/** It has ordered nothing the rules would not take. */
const nothingRefused = (w: World) => assert.equal(w.kingdomAi![0].worstRefused, 0, `refused: ${w.kingdomAi![0].refused?.key}`);
/** Until the Keep falls; how many wall pieces stood, and whether the Gate still held (a Gate is forced open, not removed, #272), when last looked at. A seat that is out loses everything at once. */
function keepFalls(w: World, target: Unit, ring: { pieces: Unit[]; gate?: Unit }, limit: number) {
  const last = { pieces: ring.pieces.length, gate: !!ring.gate };
  until(w, limit, () => target.hp <= 0, 'the Keep fallen', () => { if (target.hp > 0) { last.pieces = standing(ring.pieces); last.gate = !!ring.gate && ring.gate.hp > 0 && !ring.gate.forced; } });
  nothingRefused(w);
  return last;
}

test('a walled town is attacked with Rams, which force its stone Gate, and its Keep falls', () => {
  const w = scene(5), at = home(w, 0).rally, target = keep(w, FOE)!;
  alone(w);
  const ring = wallIn(w, target, 'timber', 'stone');
  men(w, 0, 'footman', 14, at); men(w, 0, 'archer', 6, beside(at, 0, 8)); men(w, 0, 'ram', 2, beside(at, 8, 0));
  glimpse(w, beside(target, 40, 0), beside(ring.gate!, -12, 0));
  until(w, 150, () => war(w).phase === 'march', 'the march');
  assert.equal(army(w).filter(u => u.kind === 'ram').length, 2);
  const last = keepFalls(w, target, ring, 700);
  assert.equal(last.gate, false, 'the Gate forced');
  assert.equal(last.pieces, ring.pieces.length, 'no wall piece touched');
});

test('a timber Gate is hacked down by those who fight hand to hand, with no engine', () => {
  const w = scene(5), at = home(w, 0).rally, target = keep(w, FOE)!;
  alone(w);
  const ring = wallIn(w, target, 'timber', 'timber');
  men(w, 0, 'footman', 24, at); men(w, 0, 'archer', 6, beside(at, 0, 12));
  glimpse(w, beside(target, 40, 0), beside(ring.gate!, -12, 0));
  const last = keepFalls(w, target, ring, 900);
  assert.equal(last.gate, false, 'the Gate hacked down');
  assert.equal(last.pieces, ring.pieces.length);
});

test('slow engines stay at home when the Gate is timber and its men can hack it', () => {
  const w = scene(5), at = home(w, 0).rally, target = keep(w, FOE)!;
  alone(w);
  const ring = wallIn(w, target, 'timber', 'timber');
  men(w, 0, 'footman', 20, at); men(w, 0, 'archer', 6, beside(at, 0, 12)); men(w, 0, 'ram', 2, beside(at, 8, 0));
  glimpse(w, beside(target, 40, 0), beside(ring.gate!, -12, 0));
  until(w, 150, () => war(w).phase === 'march', 'the march');
  assert.ok(army(w).length >= 10);
  assert.equal(army(w).filter(u => u.kind === 'ram').length, 0);
});

test('an attack on a walled town waits for a Ram the computer trains itself, and brings it', t => {
  const w = scene(5), at = home(w, 0).rally, target = keep(w, FOE)!;
  alone(w);
  w.players[0].tier = 3;
  for (const building of ['barracks', 'siegeworkshop']) put(w, building);
  Object.assign(w.players[0], { gold: 600, wood: 600, ore: 200 });
  // Farms that feed them all, though nobody eats here: it trains nobody they could not feed.
  staff(w, put(w, 'farm'));
  const ring = wallIn(w, target, 'timber', 'stone');
  men(w, 0, 'footman', 14, at); men(w, 0, 'archer', 6, beside(at, 0, 8));
  glimpse(w, beside(target, 40, 0), beside(ring.gate!, -12, 0));
  until(w, 400, () => war(w).phase === 'march', 'the march');
  t.diagnostic(`marches at ${w.time.toFixed(0)} s with ${army(w).length}`);
  assert.ok(army(w).filter(u => u.kind === 'ram').length >= 1, 'a Ram goes with it');
  nothingRefused(w);
});

test('a ring with no Gate is left alone while there is another town to go for', () => {
  const w = scene(5), at = home(w, 0).rally, target = keep(w, FOE)!, other = 2;
  alone(w);
  wallIn(w, target);
  men(w, 0, 'footman', 14, at); men(w, 0, 'archer', 6, beside(at, 0, 8)); men(w, 0, 'ram', 2, beside(at, 8, 0));
  glimpse(w, beside(target, 40, 0));
  glimpse(w, beside(keep(w, other)!, 30, 0));
  until(w, 150, () => war(w).phase === 'march', 'the march');
  assert.equal(war(w).target, other);
});

test('against a ring with no Gate it trains a Catapult, and does not march without it', t => {
  const w = scene(5), at = home(w, 0).rally, target = keep(w, FOE)!;
  alone(w);
  w.players[0].tier = 3;
  for (const building of ['barracks', 'siegeworkshop']) put(w, building);
  staff(w, put(w, 'farm'));
  wallIn(w, target);
  men(w, 0, 'footman', 14, at); men(w, 0, 'archer', 6, beside(at, 0, 8)); men(w, 0, 'ram', 1, beside(at, 8, 0));
  glimpse(w, beside(target, 40, 0));
  run(w, 90);
  assert.equal(war(w).phase, 'home', 'it waits');
  Object.assign(w.players[0], { gold: 600, wood: 600, ore: 200 });
  until(w, 100, () => war(w).phase === 'march', 'the march');
  t.diagnostic(`marches at ${w.time.toFixed(0)} s with ${army(w).length}`);
  assert.ok(army(w).some(u => u.kind === 'catapult'), 'a Catapult goes with it');
});

test('a Catapult opens a ring with no Gate, and the Keep falls', t => {
  const w = scene(5), at = home(w, 0).rally, target = keep(w, FOE)!;
  alone(w);
  const ring = wallIn(w, target, 'timber', undefined, WIDE);
  men(w, 0, 'footman', 16, at); men(w, 0, 'archer', 6, beside(at, 0, 8)); men(w, 0, 'catapult', 2, beside(at, 8, 0));
  glimpse(w, beside(target, 20, 0), beside(target, WIDE + 6, 0));
  const last = keepFalls(w, target, ring, 900);
  t.diagnostic(`the Keep fell at ${w.time.toFixed(0)} s, ${last.pieces} of ${ring.pieces.length} pieces standing`);
  assert.ok(last.pieces < ring.pieces.length && last.pieces >= ring.pieces.length - 8, `${last.pieces} of ${ring.pieces.length}: a hole, not the whole wall`);
});

test('a Catapult working on a stone wall for minutes is not taken for stuck', t => {
  const w = scene(5), at = home(w, 0).rally, target = keep(w, FOE)!;
  alone(w);
  const ring = wallIn(w, target, 'stone', undefined, WIDE);
  men(w, 0, 'footman', 16, at); men(w, 0, 'catapult', 1, beside(at, 8, 0));
  glimpse(w, beside(target, 20, 0), beside(target, WIDE + 6, 0));
  until(w, 500, () => war(w).phase === 'fight', 'the fight');
  const began = w.time;
  until(w, 400, () => standing(ring.pieces) < ring.pieces.length, 'a piece down', () => assert.equal(war(w).phase, 'fight'));
  t.diagnostic(`a stone piece down after ${(w.time - began).toFixed(0)} s`);
  assert.ok(w.time - began > w.balance.kingdom.ai.war.stuck * 2);
  nothingRefused(w);
});

test('Catapults throw at a manned Tower by the Gate first, and the others wait for them to set up', () => {
  const w = scene(5), at = home(w, 0).rally, target = keep(w, FOE)!;
  alone(w);
  const ring = wallIn(w, target, 'timber', 'timber'), gate = ring.gate!, out = distance(gate, target);
  const place = { x: gate.x + (gate.x - target.x) / out * 6 + (gate.z - target.z) / out * 8, z: gate.z + (gate.z - target.z) / out * 6 - (gate.x - target.x) / out * 8 };
  const tower = spawn(w, FOE, 'stonetower', place, -1);
  tower.footprint = { halfWidth: 2.5, halfDepth: 2.5, yaw: 0 };
  const [archer] = men(w, FOE, 'archer', 1, beside(place, 0, 3));
  archer.garrison = tower.id;
  men(w, 0, 'footman', 16, at); const [gun] = men(w, 0, 'catapult', 1, beside(at, 8, 0));
  glimpse(w, beside(target, 40, 0), beside(gate, -12, 0));
  until(w, 500, () => war(w).guns?.id === tower.id, 'the Tower chosen');
  until(w, 60, () => gun.setUp === 'set-up', 'set up');
  assert.equal(gun.target, tower.id);
  nothingRefused(w);
});

test('late in the match it does not send half an army against one it does not know to be weaker', () => {
  const w = scene(5), at = home(w, 0).rally;
  (w.balance.kingdom.ai.difficulty.normal.attack as { late: number }).late = 5;
  alone(w);
  men(w, 0, 'footman', 12, at); men(w, 0, 'archer', 8, beside(at, 0, 6)); men(w, 0, 'ram', 1, beside(at, 8, 0));
  glimpse(w, beside(keep(w, FOE)!, 30, 0));
  for (let i = 0; i < 150 * 20 && war(w).phase !== 'march'; i++) step(w, 0.05);
  assert.equal(war(w).phase, 'home', 'it waits for more men');
});

test('in the town an army breaks the Keep and leaves the open buildings before it alone: the seat is out', () => {
  const w = scene(5), at = home(w, 0).rally, target = keep(w, FOE)!;
  alone(w);
  const others = [mineOf(w, FOE), ...['barracks', 'farm'].map(id => put(w, id, 0, FOE))];
  men(w, 0, 'footman', 14, at); men(w, 0, 'archer', 6, beside(at, 0, 8)); men(w, 0, 'knight', 6, beside(at, 0, 14));
  glimpse(w, beside(target, 30, 0));
  let least = Infinity;
  until(w, 700, () => target.hp <= 0, 'the Keep fallen', () => { least = Math.min(least, ...others.map(u => u.hp / u.maxHp)); });
  step(w, 0.05);
  assert.equal(w.players[FOE].eliminated, true);
  assert.ok(least > 0.9, `a building beside it was down to ${least}`);
});

test('late in the match it goes with all the troops it can have, whatever it knows', () => {
  const w = scene(5), at = home(w, 0).rally;
  (w.balance.kingdom.ai.difficulty.normal.attack as { late: number }).late = 5;
  men(w, 0, 'footman', 47, at);
  glimpse(w, beside(keep(w, FOE)!, 30, 0));
  until(w, 150, () => war(w).phase === 'march', 'the march');
  assert.ok(army(w).length >= 40, `${army(w).length}`);
});

test('with no enemy town known somebody goes to look, and knows it then', () => {
  const w = scene(200), at = home(w, 0).rally;
  men(w, 0, 'knight', 3, at); men(w, 0, 'footman', 6, beside(at, 0, 6));
  until(w, 60, () => w.kingdomAi?.[0]?.party?.task === 'scout', 'scouts');
  until(w, 260, () => !!w.fog?.alliances[w.players[0].alliance]?.memory[keep(w, FOE)!.id], 'the Keep seen');
  assert.ok(canSee(w, 0, keep(w, FOE)!));
});

test('raiders take a Cart at a mine they know, and run from soldiers', () => {
  const play = (guarded: boolean) => {
    const w = scene(), at = home(w, 0).rally, mine = mineOf(w, FOE);
    alone(w); staff(w, mine);
    w.balance.kingdom.ai.difficulty.normal.raid.from = 5 as never;
    men(w, 0, 'knight', 4, at); men(w, 0, 'footman', 6, beside(at, 0, 6));
    if (guarded) men(w, FOE, 'knight', 8, beside(mine, -12, 14));
    glimpse(w, beside(mine, 0, 25));
    until(w, 60, () => w.kingdomAi?.[0]?.party?.task === 'raid', 'the raid');
    until(w, 400, () => !w.kingdomAi![0].party, 'its end');
    return w;
  };
  const open = play(false);
  assert.ok((open.players[0].plundered?.gold ?? 0) > 0, 'a load taken');
  const closed = play(true);
  assert.ok(troops(closed).filter(u => u.kind === 'knight').length >= 2, 'they got away');
});

test('nothing hidden is known: unseen enemies moved about change nothing it does', () => {
  const play = (move: boolean) => {
    const w = scene(5), at = home(w, 0).rally, actions: string[] = [];
    men(w, 0, 'footman', 10, at); men(w, 0, 'archer', 4, beside(at, 0, 6));
    // Idle troops of the two seats it does not attack, and of the one it does, in the far corner.
    const foes = [2, 3, FOE].flatMap(team => men(w, team, 'footman', 8, { x: 200, z: team * 12 }));
    glimpse(w, beside(keep(w, FOE)!, 30, 0));
    const stop = observeAiActions((_seat, action, accepted) => actions.push(JSON.stringify([w.step, action, accepted])));
    let turn = 0, unseen = 0;
    run(w, 200, () => {
      if (!move || ++turn % 7) return;
      for (const u of foes) {
        if (canSee(w, 0, u)) continue;
        placeUnit(w, u, { x: 190 + 50 * Math.cos(turn / 7 + u.id), z: 20 + 60 * Math.sin(turn / 7 + u.id) }); u.goal = { x: u.x, z: u.z };
        unseen++;
      }
    });
    stop();
    assert.ok(!move || unseen > 100);
    return actions;
  };
  const still = play(false);
  assert.ok(still.some(line => line.includes('"advance"')));
  assert.deepEqual(play(true), still);
});

test('a replay of an attack gives the same result', () => {
  const play = () => {
    const w = scene(5), at = home(w, 0).rally;
    men(w, 0, 'footman', 10, at); men(w, 0, 'archer', 4, beside(at, 0, 6)); men(w, FOE, 'footman', 6, beside(keep(w, FOE)!, 0, 40));
    glimpse(w, beside(keep(w, FOE)!, 30, 0));
    run(w, 240);
    return createHash('sha256').update(JSON.stringify([worldSnapshot(w), w.kingdomAi])).digest('hex');
  };
  assert.equal(play(), play());
});

test('archers man the stone Tower, and the Market sells what there is too much of', () => {
  const w = scene(), at = home(w, 0).rally, market = put(w, 'market'), tower = spawn(w, 0, 'stonetower', beside(at, 30, 0), -1);
  tower.footprint = { halfWidth: 2.5, halfDepth: 2.5, yaw: 0 };
  assert.ok(isFinished(market) && isFinished(tower));
  men(w, 0, 'archer', 8, at);
  w.players[0].ore = 1500;
  until(w, 90, () => w.units.filter(u => u.garrison === tower.id).length === 2, 'two men in the Tower');
  assert.equal(market.trade?.sell, 'ore');
  w.players[0].ore = 100; w.players[0].wood = 100;
  run(w, 10);
  assert.equal(market.trade?.sell, 'off');
});

test('archers man the gatehouses as they man the Towers', () => {
  const w = scene(), at = home(w, 0).rally, tower = spawn(w, 0, 'stonetower', beside(at, 30, 0), -1), gate = spawn(w, 0, 'timbergate', beside(at, 0, 34), -1);
  tower.footprint = { halfWidth: 2.5, halfDepth: 2.5, yaw: 0 };
  gate.footprint = { halfWidth: 4, halfDepth: 0.75, yaw: Math.PI }; gate.facing = Math.PI; gate.opening = 3;
  w.gates.push({ id: gate.id, site: -1, owner: 0, mode: 'auto', open: false, tower: false, towerRemaining: 0, garrison: [], x: gate.x, z: gate.z, facing: Math.PI, openingHalf: 3, lineHalf: 4, passageHalf: 3 });
  men(w, 0, 'archer', 8, at);
  const on = (building: Unit) => w.units.filter(u => u.garrison === building.id).length;
  until(w, 120, () => on(tower) === 2 && on(gate) === 2, 'two men on each');
});

test('four alike computer players each look at another start first, and no seat is everybody\'s enemy by its number', () => {
  const settings = defaultSettings();
  settings.mode = 'kingdom';
  settings.slots.forEach(slot => { slot.controller = 'ai'; });
  const w = createWorld(settings), ai = w.balance.kingdom.ai as unknown as { order: unknown[]; difficulty: Record<string, { attack: Record<string, number>; raid: Record<string, number> }> };
  ai.order = [];
  unfed(w);
  Object.assign(ai.difficulty.normal.attack, { first: 5, size: 10 });
  ai.difficulty.normal.raid.from = Infinity;
  for (const seat of [0, 1, 2, 3]) { men(w, seat, 'footman', 14, home(w, seat).rally); Object.assign(w.players[seat], { gold: 0, wood: 0, ore: 0 }); }
  const looked = new Map<number, number>(), chosen = new Map<number, number>();
  run(w, 240, () => {
    for (const seat of [0, 1, 2, 3]) {
      const state = w.kingdomAi?.[seat];
      if (!state) continue;
      const { party, war: { phase, target } } = state;
      if (party?.task === 'scout' && !looked.has(seat)) looked.set(seat, party.seat!);
      if (phase === 'gather' && !chosen.has(seat)) chosen.set(seat, target!);
    }
  });
  assert.deepEqual([...looked.values()].sort(), [0, 1, 2, 3], JSON.stringify([...looked]));
  assert.deepEqual([...chosen.values()].sort(), [0, 1, 2, 3], JSON.stringify([...chosen]));
});

/** A finished Gate or wall piece of seat 0, facing down the Map. */
function defence(w: World, kind: Kind, at: Point): Unit {
  const unit = spawn(w, 0, kind, at, -1);
  unit.footprint = { halfWidth: kind.endsWith('wall') ? 3 : 4, halfDepth: 0.75, yaw: Math.PI }; unit.facing = Math.PI;
  if (isGate(unit)) {
    unit.opening = 3;
    w.gates.push({ id: unit.id, site: -1, owner: 0, mode: 'auto', open: false, tower: false, towerRemaining: 0, garrison: [], x: unit.x, z: unit.z, facing: Math.PI, openingHalf: 3, lineHalf: 4, passageHalf: 3 });
  }
  return unit;
}

test('it mans the gatehouse and the Tower before the wall beside the Gate, and no wall far from a Gate', () => {
  const w = scene(), at = home(w, 0).rally, gate = defence(w, 'stonegate', beside(at, 0, 34));
  const tower = spawn(w, 0, 'stonetower', beside(at, 30, 0), -1);
  tower.footprint = { halfWidth: 2.5, halfDepth: 2.5, yaw: 0 };
  const near = defence(w, 'stonewall', beside(gate, 7, 0)), far = defence(w, 'stonewall', beside(at, -34, 0));
  men(w, 0, 'archer', 12, at);
  const on = (building: Unit) => w.units.filter(u => u.garrison === building.id).length;
  until(w, 150, () => on(gate) === 2 && on(tower) === 2, 'two men on each', () => assert.equal(on(near), 0, 'the wall only after them'));
  run(w, 20);
  assert.equal(on(near) + on(far), 0, 'no more than its set number go up');
  (w.balance.kingdom.ai.defend as { towerMen: number }).towerMen = 8;
  until(w, 150, () => on(near) === 2, 'two men on the wall beside the Gate');
  run(w, 20);
  assert.equal(on(far), 0);
  nothingRefused(w);
});

test('its forced Gate is repaired once the enemy near it has gone', () => {
  const w = scene(), gate = defence(w, 'timbergate', beside(home(w, 0).rally, 0, 34));
  Object.assign(w.players[0], { gold: 600, wood: 600, ore: 200 });
  forceOpen(w, gate);
  const foes = men(w, FOE, 'footman', 2, beside(gate, 0, 18));
  for (const u of foes) u.damage = u.meleeDamage = 0;
  const hero = w.units.find(u => u.team === 0 && u.kind === 'hero')!;
  hero.damage = hero.meleeDamage = 0;
  run(w, 40, () => { for (const u of foes) u.hp = u.maxHp; });
  assert.ok(gate.forced && gate.hp === 1, `nobody sent while they are there: ${gate.hp}`);
  for (const u of foes) w.units.splice(w.units.indexOf(u), 1);
  until(w, 400, () => !gate.forced, 'repaired');
  nothingRefused(w);
});

test('an army goes in through a forced Gate without attacking it, and the Keep falls', () => {
  const w = scene(5), at = home(w, 0).rally, target = keep(w, FOE)!;
  alone(w);
  const ring = wallIn(w, target, 'timber', 'stone');
  forceOpen(w, ring.gate!);
  men(w, 0, 'footman', 16, at); men(w, 0, 'archer', 6, beside(at, 0, 8));
  glimpse(w, beside(target, 40, 0), beside(ring.gate!, -12, 0));
  const last = keepFalls(w, target, ring, 500);
  assert.equal(last.pieces, ring.pieces.length, 'no wall piece touched');
});

/** A stone Gate in a timber ring, and a town with a Gunsmith, the price of two Powder kegs and no Siege Workshop. */
function kegScene() {
  const w = scene(5), at = home(w, 0).rally, target = keep(w, FOE)!;
  alone(w);
  spawn(w, 0, 'gunsmith' as Kind, beside(at, -24, 0), -1);
  // Gold for the workers it trains meanwhile, ore for two kegs and no more.
  Object.assign(w.players[0], { gold: 500, ore: 2 * w.balance.kingdom.keg.price.ore });
  const ring = wallIn(w, target, 'timber', 'stone');
  men(w, 0, 'footman', 14, at); men(w, 0, 'archer', 6, beside(at, 0, 8));
  glimpse(w, beside(target, 40, 0), beside(ring.gate!, -12, 0));
  return { w, target, ring };
}

test('with no Ram and no Siege Workshop it buys two Powder kegs for a stone Gate, the Gate is forced and the Keep falls', t => {
  const { w, target, ring } = kegScene();
  until(w, 200, () => war(w).phase === 'march', 'the march');
  assert.equal(w.players[0].ore, 0, 'two kegs bought');
  assert.equal(troops(w).filter(u => u.keg === 'carried').length, 2);
  assert.equal(new Set(troops(w).filter(u => u.keg).map(u => u.regiment)).size, 2);
  until(w, 400, () => !!ring.gate!.forced, 'the Gate forced');
  t.diagnostic(`forced at ${w.time.toFixed(0)} s, ${troops(w).length} men left`);
  const last = keepFalls(w, target, ring, 500);
  assert.equal(last.pieces, ring.pieces.length);
});

test('it buys no keg against a full Garrison without a Catapult', () => {
  const { w, ring } = kegScene();
  const up = men(w, FOE, 'archer', 4, beside(ring.gate!, 0, 3));
  for (const u of up) { u.garrison = ring.gate!.id; u.x = ring.gate!.x; u.z = ring.gate!.z; }
  const before = w.players[0].ore;
  for (const u of up) u.damage = u.meleeDamage = 0;
  // Looked at once, and remembered while the army gathers out of sight of it.
  const scout = spawn(w, 0, 'hero', beside(ring.gate!, -12, 0), -1);
  run(w, 4);
  w.units.splice(w.units.indexOf(scout), 1);
  assert.equal(w.kingdomAi![0].garrisons[ring.gate!.id]?.men, 4);
  until(w, 200, () => war(w).phase === 'march', 'the march');
  assert.equal(w.players[0].ore, before);
});

test('a computer player\'s Regiments keep to their order while their hero is far away', () => {
  const w = scene(), at = home(w, 0).rally, hero = w.units.find(u => u.team === 0 && u.kind === 'hero')!;
  (w.balance.kingdom.ai.raid as { heroFar: number; regimentFar: number }).heroFar = 1000;
  (w.balance.kingdom.ai.raid as { regimentFar: number }).regimentFar = 1000;
  const squad = men(w, 0, 'footman', 8, at), place = beside(at, 0, 20);
  placeUnit(w, hero, beside(at, 80, 0)); hero.goal = { x: hero.x, z: hero.z };
  assert.ok(applyAction(w, 0, { type: 'order', ids: [], regiments: [0], order: 'move', point: place }));
  run(w, 45, () => { placeUnit(w, hero, beside(at, 80, 0)); hero.goal = { x: hero.x, z: hero.z }; });
  assert.ok(distance(middle(squad), place) < 10, `${distance(middle(squad), place)}`);
});

test('one Powder keg for a timber Gate it could hack, since that is quicker', () => {
  const w = scene(5), at = home(w, 0).rally, target = keep(w, FOE)!;
  alone(w);
  spawn(w, 0, 'gunsmith' as Kind, beside(at, -24, 0), -1);
  Object.assign(w.players[0], { gold: 500, ore: 2 * w.balance.kingdom.keg.price.ore });
  const ring = wallIn(w, target, 'timber', 'timber');
  men(w, 0, 'footman', 14, at); men(w, 0, 'archer', 6, beside(at, 0, 8));
  glimpse(w, beside(target, 40, 0), beside(ring.gate!, -12, 0));
  until(w, 200, () => war(w).phase === 'march', 'the march');
  assert.equal(w.players[0].ore, w.balance.kingdom.keg.price.ore);
  until(w, 250, () => !!ring.gate!.forced, 'the Gate forced');
  nothingRefused(w);
});

test('with men above the Gate the others wait out of their reach while the Catapult clears them', t => {
  const w = scene(5), at = home(w, 0).rally, target = keep(w, FOE)!;
  alone(w);
  const ring = wallIn(w, target, 'timber', 'timber'), gate = ring.gate!;
  const up = men(w, FOE, 'archer', 4, beside(gate, 0, 3));
  for (const u of up) { u.garrison = gate.id; u.x = gate.x; u.z = gate.z; }
  men(w, 0, 'footman', 16, at); men(w, 0, 'ram', 1, beside(at, -8, 0)); men(w, 0, 'catapult', 2, beside(at, 8, 0));
  glimpse(w, beside(target, 40, 0), beside(gate, -12, 0));
  until(w, 500, () => war(w).held !== undefined, 'held back');
  const since = w.time;
  let nearest = Infinity;
  until(w, 150, () => up.every(u => u.hp <= 0) || w.time - since > w.balance.kingdom.ai.war.clearWait, 'cleared, or waited long enough', () => {
    for (const u of army(w)) if (u.kind !== 'catapult' && w.time - since > 15) nearest = Math.min(nearest, distance(u, gate));
  });
  t.diagnostic(`${up.filter(u => u.hp > 0).length} left up after ${(w.time - since).toFixed(0)} s, nearest ${nearest.toFixed(0)} m`);
  assert.ok(nearest > 15, `${nearest}`);
  nothingRefused(w);
});

test('with defenders on the ground beside the Gate the man with the keg is left to his errand while the others fight, and the Gate is forced', t => {
  const { w, ring } = kegScene(), gate = ring.gate!, keep_ = keep(w, FOE)!, out = distance(gate, keep_);
  // Some who stay, to one side of the doors and off the carrier's way: they stand fast, hard to kill and doing little harm, so the army always has somebody near to be ordered at.
  const side = { x: (gate.z - keep_.z) / out, z: -(gate.x - keep_.x) / out }, outward = { x: (gate.x - keep_.x) / out, z: (gate.z - keep_.z) / out };
  const at = { x: gate.x - side.x * 20 + outward.x * 3, z: gate.z - side.z * 20 + outward.z * 3 };
  for (const u of men(w, FOE, 'footman', 6, at)) { u.hp = u.maxHp = 100_000; u.damage = u.meleeDamage = 1; u.speed = 0; }
  let blasts = 0;
  const seen = new Set<object>();
  until(w, 500, () => { for (const e of w.effects) if (e.kind === 'keg' && !seen.has(e)) { seen.add(e); blasts++; } return !!gate.forced; }, 'the Gate forced');
  t.diagnostic(`forced at ${w.time.toFixed(0)} s`);
  assert.ok(blasts >= 1, 'by a keg');
  nothingRefused(w);
});

test('the computer forces a Gate with defenders at its doors: the man with the keg walks through them to set it', t => {
  const { w, ring } = kegScene(), gate = ring.gate!, keep_ = keep(w, FOE)!, out = distance(gate, keep_);
  const outward = { x: (gate.x - keep_.x) / out, z: (gate.z - keep_.z) / out };
  // They stand fast, hard to kill and doing little harm.
  const foes = [-1.5, 0, 1.5].flatMap(across => men(w, FOE, 'footman', 1, { x: gate.x + outward.x * 1.7 + outward.z * across, z: gate.z + outward.z * 1.7 - outward.x * across }));
  for (const u of foes) { u.hp = u.maxHp = 100_000; u.damage = u.meleeDamage = 1; u.speed = 0; }
  let blasts = 0;
  const seen = new Set<object>();
  until(w, 500, () => { for (const e of w.effects) if (e.kind === 'keg' && !seen.has(e)) { seen.add(e); blasts++; } return !!gate.forced; }, 'the Gate forced');
  t.diagnostic(`forced at ${w.time.toFixed(0)} s`);
  assert.ok(blasts >= 1, 'by a keg');
  nothingRefused(w);
});

/** #278: two bands of enemies who meet the army on its way: footmen, archers and knights of each, and how far along the way each stands. */
const AMBUSHES: readonly [footmen: number, archers: number, knights: number, first: number, second: number][] = [[16, 0, 0, 0.35, 0.65], [10, 6, 0, 0.35, 0.65], [0, 0, 10, 0.35, 0.65], [12, 6, 0, 0.4, 0.6], [10, 0, 5, 0.4, 0.7], [8, 10, 0, 0.35, 0.7]];

test('the man with the keg walks behind the army, and in most set-ups one arrives at the Gate though enemies meet it on the way', t => {
  const arrived = AMBUSHES.map(([footmen, archers, knights, first, second]) => {
    const { w, ring } = kegScene(), gate = ring.gate!;
    until(w, 200, () => war(w).phase === 'march', 'the march');
    const way = war(w).way;
    for (const along of [first, second]) {
      const at = way[Math.min(way.length - 1, Math.max(1, Math.round((way.length - 1) * along)))];
      men(w, FOE, 'footman', footmen, at); men(w, FOE, 'archer', archers, beside(at, 0, 6)); men(w, FOE, 'knight', knights, beside(at, 0, -6));
    }
    // Every ten seconds of the march: how much farther from the Gate the man with the keg is than the middle of the others.
    let lost = 0;
    const behind: number[] = [];
    for (let i = 0; i < 20 * 600 && !gate.forced && !w.effects.some(e => e.kind === 'keg'); i++) {
      step(w, 0.05);
      if (!lost && !troops(w).some(u => u.keg)) lost = w.time;
      const carriers = army(w).filter(u => u.keg), others = army(w).filter(u => !u.keg);
      if (i % 200 === 199 && war(w).phase === 'march' && carriers.length && others.length) behind.push(...carriers.map(u => distance(u, gate) - distance(middle(others), gate)));
    }
    const trails = behind.length ? behind.reduce((a, b) => a + b) / behind.length : 0;
    const forced = !!gate.forced || w.effects.some(e => e.kind === 'keg');
    t.diagnostic(`${footmen}f ${archers}a ${knights}k at ${first} and ${second}: ${forced ? `a keg went off at ${w.time.toFixed(0)} s` : lost ? `kegs lost at ${lost.toFixed(0)} s` : 'no keg arrived'}, ${troops(w).length} of 20 left, ${war(w).attacks} attacks, carriers ${trails.toFixed(0)} m behind on the march`);
    assert.ok(trails > 8, `the carriers keep behind: ${trails}`);
    return forced;
  });
  assert.ok(arrived.filter(Boolean).length > AMBUSHES.length / 2, `${arrived}`);
});
