import assert from 'node:assert/strict';
import test from 'node:test';
import { lit } from './fixtures/lit';
import { damageUnit } from '../src/game/combat';
import {
  actionRefusal, applyAction, boxDistance, createWorld, defaultSettings, distance, placeUnit, spawn, step,
  type GameAction, type Point, type Unit, type World,
} from '../src/game/core';
import { blowStopped, buildingBox, isDefence, shotStopped, wallRefusal } from '../src/game/kingdom';
import { isRangedTroopDefinition, unitDefinition, type Kind } from '../src/game/units';

// Kingdom mode (ADR 0016): walls, Towers and shut Gates stop shots, unless the shooter stands on top.

const run = (w: World, seconds: number, each?: () => void) => { for (let i = 0; i < Math.round(seconds / 0.05); i++) { step(w, 0.05); each?.(); } };
function until(w: World, limit: number, done: () => boolean, what: string, each?: () => void): number {
  const from = w.time;
  while (!done()) { assert.ok(w.time - from < limit, `${what}: not within ${limit} s`); step(w, 0.05); each?.(); }
  return w.time - from;
}
/** Seats with full stores; no hero or builder on the field. */
function field(): World {
  const w = lit(createWorld({ ...defaultSettings(), mode: 'kingdom' }));
  for (const p of w.players) { p.gold = p.wood = p.ore = 1e6; p.tier = 3; }
  for (const u of w.units) if (u.kind === 'hero') { u.hp = 0; w.players[u.team].respawn = 0; }
  return w;
}
const doAction = (w: World, seat: number, action: GameAction) => assert.equal(applyAction(w, seat, action), true, `${action.type}: ${actionRefusal(w, seat, action)?.reason}`);
const finishAll = (w: World) => { for (const u of w.units) if (u.build) { delete u.build; u.hp = u.maxHp; } };
const corners = (c: Point, radius: number, count = 4) => Array.from({ length: count }, (_, i) => ({ x: c.x + Math.cos(i / count * Math.PI * 2) * radius, z: c.z + Math.sin(i / count * Math.PI * 2) * radius }));
/** Open, level ground 45 m round. */
function ground(w: World): Point {
  for (let r = 0; r < 220; r += 4) for (let i = 0; i < 24; i++) {
    const c = { x: 60 + r * Math.cos(i / 24 * Math.PI * 2), z: 60 + r * Math.sin(i / 24 * Math.PI * 2) };
    if ([corners(c, 18), corners(c, 43, 12)].every(line => line.every((a, k) => !wallRefusal(w, 0, a, line[(k + 1) % line.length])))) return c;
  }
  throw new Error('no ground');
}
function put(w: World, team: number, kind: Kind, at: Point, regiment = 1): Unit {
  const u = spawn(w, team, kind, at, regiment);
  placeUnit(w, u, at); u.goal = { x: u.x, z: u.z };
  return u;
}
const men = (w: World, team: number, kind: Kind, count: number, at: Point, regiment = 1) => Array.from({ length: count }, (_, i) => put(w, team, kind, { x: at.x + (i % 6) * 1.5 - 3.75, z: at.z + Math.floor(i / 6) * 1.5 }, regiment));
const sturdy = (...units: Unit[]) => { for (const u of units) { u.hp = u.maxHp = 1e5; u.damage = 0; } };
const order = (w: World, units: readonly Unit[], kind: 'advance' | 'attack' | 'hold', point: Point, target?: number) => doAction(w, units[0].team, { type: 'order', ids: units.map(u => u.id), order: kind, point: { x: point.x, z: point.z }, target });
const line = (w: World, c: Point, half: number, material: 'timber' | 'stone' = 'stone') => doAction(w, 0, { type: 'buildWall', from: { x: c.x - half, z: c.z }, to: { x: c.x + half, z: c.z }, material });
/** Fails when a shot loosed since the last call by a man on the ground went through a wall; returns how many were loosed. */
function watchShots(w: World) {
  const seen = new Set<number>();
  return () => {
    for (const effect of w.effects) {
      if (effect.projectileId === undefined || !effect.to || effect.kind === 'stone' || seen.has(effect.projectileId)) continue;
      seen.add(effect.projectileId);
      const shooter = w.units.find(u => u.id === effect.source), target = w.units.find(u => u.id === effect.target);
      if (!shooter || !target || shooter.garrison !== undefined || target.garrison !== undefined || !isRangedTroopDefinition(shooter.kind)) continue;
      assert.ok(!blowStopped(w, effect, unitDefinition(target.kind).category === 'structure-unit' ? target : { ...target, ...effect.to }), `${shooter.kind} at ${effect.x.toFixed(1)},${effect.z.toFixed(1)} shot through a wall`);
    }
    return seen.size;
  };
}

test('no shot goes through a wall piece, a Tower or a shut Gate, either way; through an open Gate and a breach it does', () => {
  for (const kind of ['archer', 'musketeer'] as const) for (const barrier of ['wall', 'tower', 'gate'] as const) {
    const w = field(), c = ground(w);
    if (barrier === 'wall') line(w, c, 15); else doAction(w, 0, { type: 'build', building: barrier, material: 'stone', point: c, yaw: 0 });
    finishAll(w);
    if (barrier === 'gate') doAction(w, 0, { type: 'gate', action: 'lock', gate: w.gates[0].id });
    const inner = put(w, 0, kind, { x: c.x, z: c.z + 4.5 }), outer = put(w, 1, kind, { x: c.x, z: c.z - 4.5 });
    inner.speed = outer.speed = 0;
    run(w, 5);
    assert.ok(inner.hp === inner.maxHp && outer.hp === outer.maxHp, `${kind}, ${barrier}`);
    assert.ok(shotStopped(w, inner, outer) && shotStopped(w, outer, inner), `${kind} ${barrier}`);
    assert.ok(![...w.projectileHits].some(hit => hit.target === inner.id || hit.target === outer.id), 'none was loosed');
    if (barrier === 'gate') doAction(w, 0, { type: 'gate', action: 'holdOpen', gate: w.gates[0].id });
    else for (const u of w.units.filter(isDefence)) damageUnit(w, u, { ...outer, kind: 'ram' }, 1e6);
    run(w, 5);
    assert.ok(inner.hp < inner.maxHp && outer.hp < outer.maxHp, `${kind}, ${barrier} open`);
  }
});

test('a shut Gate in the line stops a shot past its posts too, and an unfinished piece stops it as a finished one', () => {
  const w = field(), c = ground(w);
  line(w, c, 15);
  const inner = put(w, 0, 'archer', { x: c.x + 3, z: c.z + 5 }), outer = put(w, 1, 'archer', { x: c.x - 3, z: c.z - 6 });
  run(w, 0.1);
  assert.ok(w.units.some(u => isDefence(u) && u.build) && shotStopped(w, inner, outer));
  doAction(w, 0, { type: 'build', building: 'gate', material: 'stone', point: c }); finishAll(w);
  doAction(w, 0, { type: 'gate', action: 'lock', gate: w.gates[0].id });
  run(w, 0.1);
  for (let x = -8; x <= 8; x++) assert.ok(shotStopped(w, { ...inner, x: c.x + x }, { ...outer, x: c.x + x }), `${x}`);
});

test('a man on a Tower shoots over walls and is shot at over them from the ground', () => {
  const w = field(), c = ground(w);
  line(w, c, 15);
  doAction(w, 0, { type: 'build', building: 'tower', material: 'stone', point: { x: c.x, z: c.z + 3.5 } }); finishAll(w);
  const tower = w.units.find(u => u.kind === 'stonetower')!, archer = put(w, 0, 'archer', { x: c.x, z: c.z + 9 }), foe = put(w, 1, 'archer', { x: c.x, z: c.z - 3 });
  doAction(w, 0, { type: 'garrison', unit: archer.id, tower: tower.id });
  assert.equal(archer.garrison, tower.id);
  foe.speed = 0;
  run(w, 5);
  assert.ok(foe.hp < foe.maxHp, 'over the wall');
  assert.ok(archer.hp < archer.maxHp, 'and back');
  assert.ok(!shotStopped(w, archer, foe) && !shotStopped(w, foe, archer));
});

test('archers ordered at a man behind a wall go round its end to a line of fire and shoot him', t => {
  const w = field(), c = ground(w), shots = watchShots(w);
  line(w, c, 16); finishAll(w);
  const target = put(w, 0, 'footman', { x: c.x, z: c.z + 4 }), archers = men(w, 1, 'archer', 6, { x: c.x, z: c.z - 8 });
  sturdy(target); target.speed = 0;
  order(w, archers, 'attack', target, target.id);
  const hitters = new Set<number>(), seconds = until(w, 40, () => { for (const hit of w.projectileHits) if (hit.target === target.id) hitters.add(hit.attacker.id); return hitters.size === archers.length; }, 'every archer shoots', () => { shots(); });
  t.diagnostic(`all six shoot after ${seconds.toFixed(1)} s`);
  run(w, 5, () => { shots(); });
});

test('archers ordered at a man in a ring go in by the breach, and with footmen follow through the hole these make', t => {
  for (const breached of [true, false]) {
    const w = field(), c = ground(w), points = corners(c, 18), shots = watchShots(w);
    points.forEach((from, k) => doAction(w, 0, { type: 'buildWall', from, to: points[(k + 1) % 4], material: breached ? 'stone' : 'timber' }));
    // Soldiers get in by a timber Gate only; this one is nearly forced.
    if (!breached) doAction(w, 0, { type: 'build', building: 'gate', material: 'timber', point: { x: (points[0].x + points[1].x) / 2, z: (points[0].z + points[1].z) / 2 } });
    finishAll(w);
    for (const u of w.units) if (u.kind === 'timbergate') u.hp = 40;
    const pieces = w.units.filter(isDefence), out = { x: c.x + 22, z: c.z + 22 };
    // The hole is on the far side of the ring.
    if (breached) damageUnit(w, [...pieces].sort((a, b) => distance(b, out) - distance(a, out))[0], { ...pieces[0], team: 1, kind: 'ram' }, 1e6);
    const target = put(w, 0, 'footman', c), archers = men(w, 1, 'archer', 6, out), troops = breached ? archers : [...archers, ...men(w, 1, 'footman', 8, { x: out.x, z: out.z - 4 })];
    sturdy(target); target.speed = 0;
    order(w, troops, 'attack', target, target.id);
    const hitters = new Set<number>(), seconds = until(w, 90, () => { for (const hit of w.projectileHits) if (hit.target === target.id && isRangedTroopDefinition(hit.attacker.kind)) hitters.add(hit.attacker.id); return hitters.size === archers.length; }, `breached ${breached}`, () => { shots(); });
    t.diagnostic(`${breached ? 'a breach on the far side' : 'closed, with footmen'}: all six shoot after ${seconds.toFixed(1)} s`);
  }
});

test('a shooter takes the enemy he has a line of fire to and not a nearer one behind a wall', () => {
  const w = field(), c = ground(w);
  line(w, c, 12); finishAll(w);
  const archer = put(w, 1, 'archer', { x: c.x, z: c.z - 4 }), hidden = put(w, 0, 'footman', { x: c.x, z: c.z + 3 }), open = put(w, 0, 'footman', { x: c.x - 3, z: c.z - 11 });
  sturdy(hidden, open); hidden.speed = open.speed = 0; archer.speed = 0;
  run(w, 5);
  assert.equal(hidden.hp, hidden.maxHp);
  assert.ok(open.hp < open.maxHp);
  // The one he shoots at goes behind the wall too: the next in the open is taken.
  const other = put(w, 0, 'footman', { x: c.x + 3, z: c.z - 11 });
  sturdy(other); other.speed = 0;
  placeUnit(w, open, { x: c.x - 3, z: c.z + 3 });
  run(w, 6);
  assert.ok(other.hp < other.maxHp);
});

test('archers on guard in their own ring do not go out through their own Gate after an enemy before the wall', () => {
  const w = field(), c = ground(w), points = corners(c, 18);
  points.forEach((from, k) => doAction(w, 0, { type: 'buildWall', from, to: points[(k + 1) % 4], material: 'stone' }));
  const side = { x: (points[0].x + points[1].x) / 2, z: (points[0].z + points[1].z) / 2 };
  doAction(w, 0, { type: 'build', building: 'gate', material: 'stone', point: side }); finishAll(w);
  const archers = men(w, 0, 'archer', 6, c), foe = put(w, 1, 'footman', { x: c.x - 13, z: c.z - 13 });
  sturdy(foe); foe.speed = 0;
  run(w, 15);
  assert.ok(archers.every(u => distance(u, c) < 11), archers.map(u => distance(u, c).toFixed(1)).join(' '));
  assert.equal(w.gates[0].open, false);
  // Ordered, they go.
  order(w, archers, 'attack', foe, foe.id);
  until(w, 40, () => foe.hp < foe.maxHp, 'an ordered Attack is carried out');
});

test('in a fight for a ring with a Gate no shot goes through a wall, and nobody who can shoot stands idle', t => {
  const w = field(), c = ground(w), points = corners(c, 18), shots = watchShots(w);
  points.forEach((from, k) => doAction(w, 0, { type: 'buildWall', from, to: points[(k + 1) % 4], material: 'timber' }));
  doAction(w, 0, { type: 'build', building: 'gate', material: 'timber', point: { x: (points[0].x + points[1].x) / 2, z: (points[0].z + points[1].z) / 2 } }); finishAll(w);
  // Nearly forced: a whole one holds the footmen longer than this test watches.
  for (const u of w.units) if (u.kind === 'timbergate') u.hp = 80;
  const inside = [...men(w, 0, 'archer', 9, { x: c.x, z: c.z - 3 }, 1), ...men(w, 0, 'footman', 9, { x: c.x, z: c.z + 3 }, 2)];
  const outside = [...men(w, 1, 'archer', 12, { x: c.x + 24, z: c.z + 22 }, 1), ...men(w, 1, 'footman', 18, { x: c.x + 20, z: c.z + 18 }, 2)];
  order(w, outside, 'advance', c);
  const idle = new Map<number, number>();
  let worst = 0, loosed = 0;
  run(w, 60, () => {
    loosed = shots();
    for (const u of w.units) {
      if (u.hp <= 0 || !isRangedTroopDefinition(u.kind)) continue;
      const could = w.units.some(e => e.hp > 0 && e.team !== u.team && e.team < 2 && !isDefence(e) && unitDefinition(e.kind).category === 'troop' && distance(u, e) - 0.5 <= u.range && !shotStopped(w, u, e));
      const since = !could || u.attackTimer > 0 || u.order === 'move' || u.order === 'retreat' ? w.time : idle.get(u.id) ?? w.time;
      idle.set(u.id, since); worst = Math.max(worst, w.time - since);
    }
  });
  t.diagnostic(`${loosed} shots, longest idle with a line of fire ${worst.toFixed(1)} s`);
  assert.ok(loosed > 40, `${loosed} shots`);
  assert.ok(worst <= 3, `${worst}`);
  assert.ok(inside.some(u => u.hp <= 0) && outside.some(u => distance(u, c) < 12 || u.hp <= 0), 'they came to blows');
});

test('a building behind a wall is shot at once some of its side can be seen', () => {
  const w = field(), c = ground(w);
  line(w, c, 12); finishAll(w);
  const farm = spawn(w, 0, 'farm', { x: c.x, z: c.z + 9 }, -1); farm.footprint = { ...unitDefinition('farm').footprint!, yaw: 0 };
  const archers = men(w, 1, 'archer', 3, { x: c.x, z: c.z - 4 });
  order(w, archers, 'attack', farm, farm.id);
  run(w, 2);
  assert.equal(farm.hp, farm.maxHp);
  until(w, 40, () => farm.hp < farm.maxHp, 'round the end');
  assert.ok(archers.some(u => boxDistance(u, buildingBox(w, farm)!) <= u.range));
});
