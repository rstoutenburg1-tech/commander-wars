import assert from 'node:assert/strict';
import test from 'node:test';
import { lit } from './fixtures/lit';
import {
  applyAction, bodyFits, createWorld, defaultSettings, distance, placeUnit, spawn, step, walkable,
  type GameAction, type Point, type Unit, type World,
} from '../src/game/core';
import { unitDefinition, type Kind } from '../src/game/units';

// Kingdom mode (ADR 0016): when a man fights although nobody named an enemy: the Attack-move, tracking off, and a computer player's men on their way home.

const FOE = 1;
/** Seat 0 is a player, seat 1 a computer player that here takes no decisions of its own. Every seat keeps only its builder. */
function scene(): World {
  const settings = { ...defaultSettings(), mode: 'kingdom' as const };
  settings.slots.forEach((slot, i) => { slot.alliance = i; slot.controller = i === FOE ? 'ai' : 'human'; });
  const w = lit(createWorld(settings));
  w.units = w.units.filter(u => u.kind === 'builder' || u.kind === 'base');
  return w;
}
let cached: Point | undefined;
/** Open ground: room for bodies from a point to 70 m east and 14 m north and south. */
function openGround(): Point {
  if (cached) return cached;
  const w = scene();
  w.units.length = 0;
  const fits = (p: Point) => walkable(p, w.map, w.structures, w.units) && bodyFits(p, 1.5, w.map, w.structures, w.units) && distance(p, w.map.merchant) > w.map.merchant.radius + 10;
  for (let r = 0; r < 220; r += 6) for (let i = 0; i < 36; i++) {
    const at = { x: 40 + r * Math.cos(i / 36 * Math.PI * 2), z: 40 + r * Math.sin(i / 36 * Math.PI * 2) };
    let good = true;
    for (let x = -4; good && x <= 70; x += 3) for (let z = -14; good && z <= 14; z += 4) good = fits({ x: at.x + x, z: at.z + z });
    if (good) return cached = at;
  }
  throw new Error('no open ground');
}
const from = (dx: number, dz = 0) => ({ x: openGround().x + dx, z: openGround().z + dz });
function put(w: World, team: number, kind: Kind, at: Point): Unit {
  const unit = spawn(w, team, kind, { ...at }, unitDefinition(kind).category === 'troop' ? 0 : -1);
  placeUnit(w, unit, at);
  unit.goal = { x: unit.x, z: unit.z };
  return unit;
}
const run = (w: World, seconds: number, each?: () => void) => { for (let i = 0; i < Math.round(seconds / 0.05); i++) { step(w, 0.05); each?.(); } };
function order(w: World, seat: number, units: readonly Unit[], name: 'move' | 'advance' | 'attack' | 'hold' | 'retreat', point?: Point, target?: number) {
  const action: GameAction = { type: 'order', ids: units.map(u => u.id), order: name, ...point && { point }, ...target !== undefined && { target } };
  assert.ok(applyAction(w, seat, action), `${name} refused`);
}
/** Far too strong to die in a scene. */
const sturdy = (...units: Unit[]) => units.forEach(u => { u.hp = u.maxHp = 1e5; });
const hurt = (...units: Unit[]) => units.filter(u => u.hp < u.maxHp);

test('tracking off: a hero on an Attack-move fights three footmen who are marching home, they fight him, and each goes on', () => {
  const w = scene(), hero = put(w, 0, 'hero', from(0));
  const men = [-3, 0, 3].map(z => put(w, FOE, 'footman', from(30, z)));
  sturdy(hero, ...men);
  w.players[0].autoTracking = false;
  order(w, 0, [hero], 'advance', from(45));
  order(w, FOE, men, 'move', from(0));
  run(w, 8);
  assert.ok(hurt(...men).length > 0, 'the hero struck');
  assert.ok(hurt(hero).length > 0, 'they struck him');
  men.forEach(u => u.hp = 0);
  run(w, 15);
  assert.ok(distance(hero, from(45)) < 3, `he goes on: ${distance(hero, from(45))}`);
});

test('tracking off: troops on an Attack-move go for an enemy off their way', () => {
  const w = scene(), men = [-2, 0, 2].map(z => put(w, 0, 'footman', from(0, z))), foe = put(w, FOE, 'footman', from(20, 8));
  sturdy(foe);
  w.players[0].autoTracking = false;
  order(w, 0, men, 'advance', from(45));
  run(w, 16);
  assert.ok(hurt(foe).length > 0);
});

test('a player’s plain move does not fight, and once it has arrived the man strikes what is in reach', () => {
  const w = scene(), hero = put(w, 0, 'hero', from(0)), foe = put(w, FOE, 'footman', from(15, 1.5));
  sturdy(hero, foe);
  order(w, FOE, [foe], 'hold');
  w.players[0].autoTracking = false;
  order(w, 0, [hero], 'move', from(40));
  run(w, 12);
  assert.equal(hurt(foe).length, 0);
  const near = put(w, FOE, 'footman', from(41.5));
  sturdy(near);
  run(w, 3);
  assert.equal(hurt(near).length, 1);
});

test('tracking off: standing, a man does not go to an enemy a few metres off who leaves him alone', () => {
  for (const name of ['hold', 'advance'] as const) {
    const w = scene(), hero = put(w, 0, 'hero', from(0)), men = [put(w, 0, 'footman', from(0, 8))];
    const foe = put(w, FOE, 'footman', from(7));
    sturdy(hero, foe);
    order(w, FOE, [foe], 'hold');
    w.players[0].autoTracking = false;
    for (const u of [hero, ...men]) order(w, 0, [u], name, { x: u.x, z: u.z });
    const posts = [hero, ...men].map(u => ({ x: u.x, z: u.z }));
    run(w, 6);
    assert.equal(hurt(foe).length, 0, name);
    [hero, ...men].forEach((u, i) => assert.ok(distance(u, posts[i]) < 1.5, name));
  }
});

test('tracking off: he answers whoever strikes him from close by, and does not chase', () => {
  const w = scene(), hero = put(w, 0, 'hero', from(10)), archer = put(w, FOE, 'archer', from(16)), far = put(w, FOE, 'archer', from(10, 13));
  sturdy(hero, archer, far);
  order(w, FOE, [archer, far], 'hold');
  w.players[0].autoTracking = false;
  // Guarding, as after a move that has arrived; under a Hold he does not leave his spot.
  order(w, 0, [hero], 'advance', from(10));
  run(w, 8);
  assert.equal(hurt(archer).length, 1, 'the archer 6 m off is answered');
  assert.equal(hurt(far).length, 0);
  // He runs: the hero stays by his place.
  order(w, FOE, [archer], 'move', from(50));
  let furthest = 0;
  run(w, 8, () => { furthest = Math.max(furthest, distance(hero, from(10))); });
  assert.ok(furthest < 9, `led ${furthest} m away`);
});

test('tracking off: one shot from far off does not draw him', () => {
  const w = scene(), hero = put(w, 0, 'hero', from(10)), archer = put(w, FOE, 'archer', from(10, 9.5));
  sturdy(hero, archer);
  order(w, FOE, [archer], 'hold');
  w.players[0].autoTracking = false;
  order(w, 0, [hero], 'advance', from(10));
  run(w, 8);
  assert.equal(hurt(hero).length, 1);
  assert.ok(distance(hero, from(10)) < 1);
});

test('a computer player’s men on their way home fight a hero beside the way, then go on', () => {
  const w = scene(), hero = put(w, 0, 'hero', from(20, 4)), men = [-2, 0, 2].map(z => put(w, FOE, 'footman', from(0, z)));
  sturdy(hero, ...men);
  order(w, 0, [hero], 'hold');
  order(w, FOE, men, 'move', from(55));
  run(w, 12);
  assert.ok(hurt(hero).length > 0, 'he is not walked past');
  hero.hp = 0;
  run(w, 20);
  for (const u of men) assert.ok(distance(u, from(55)) < 6, `home: ${distance(u, from(55))}`);
});

test('a computer player’s men on their way home are not led off by one who runs', () => {
  const w = scene(), men = [-2, 0, 2].map(z => put(w, FOE, 'footman', from(10, z))), hero = put(w, 0, 'hero', from(10, 5));
  sturdy(hero, ...men);
  order(w, FOE, men, 'move', from(55));
  order(w, 0, [hero], 'move', from(-4, 14));
  run(w, 25);
  for (const u of men) assert.ok(distance(u, from(55)) < 6, `home: ${distance(u, from(55))}`);
});

test('a computer player’s men who flee swing at a lone hero as they pass and keep running', () => {
  const w = scene(), hero = put(w, 0, 'hero', from(20, 2)), men = [-2, 0, 2].map(z => put(w, FOE, 'footman', from(0, z)));
  sturdy(hero, ...men);
  order(w, 0, [hero], 'hold');
  // Their retreat goes to their rally point, wherever that is: the scene puts the goal east of the hero.
  order(w, FOE, men, 'retreat');
  const rally = w.regiments.find(r => r.team === FOE && r.index === 0)!.goal, away = distance(hero, rally);
  const dir = { x: (rally.x - hero.x) / away, z: (rally.z - hero.z) / away };
  // Put them behind him on their way to it, on whatever side of the open ground that is.
  men.forEach((u, i) => placeUnit(w, u, { x: hero.x - dir.x * 12 - dir.z * (i - 1) * 1.6, z: hero.z - dir.z * 12 + dir.x * (i - 1) * 1.6 }));
  const before = men.map(u => distance(u, rally));
  run(w, 10);
  assert.ok(hurt(hero).length > 0, 'swung at');
  men.forEach((u, i) => assert.ok(before[i] - distance(u, rally) > 15, `ran on: ${before[i] - distance(u, rally)}`));
});

test('a player’s Attack on a soldier who marches away stays an Attack until he is dead', () => {
  const w = scene(), hero = put(w, 0, 'hero', from(0, -6)), men = [0, 2].map(z => put(w, 0, 'footman', from(0, z)));
  const foe = put(w, FOE, 'footman', from(10));
  // Somebody who does not fight back as he walks, so that he gets far.
  w.players[FOE].controller = 'human';
  sturdy(hero, foe, ...men);
  foe.speed = 3;
  order(w, FOE, [foe], 'move', from(68));
  order(w, 0, [hero, ...men], 'attack', foe, foe.id);
  run(w, 25, () => {
    for (const u of [hero, ...men]) { assert.equal(u.order, 'attack'); assert.equal(u.target, foe.id); }
  });
  assert.ok(distance(foe, from(10)) > w.balance.utility.attackChaseLimit + 10);
  assert.ok(hurt(foe).length > 0);
});
