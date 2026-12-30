import assert from 'node:assert/strict';
import { lit } from './fixtures/lit';
import test from 'node:test';
import { damageUnit, ordinaryAttackModifier } from '../src/game/combat';
import { cast } from '../src/game/abilities';
import {
  actionRefusal, applyAction, bodyFits, boxDistance, createWorld, defaultSettings, freeGroundNear, placeUnit, spawn, step,
  type GameAction, type Point, type Unit, type World,
} from '../src/game/core';
import { blowStopped, buildingBox, canHurt, isDefence, sameGround, wallRefusal } from '../src/game/kingdom';
import { refreshStats, trainableTroopKinds, unitDefinition, statsFor, type Kind } from '../src/game/units';
import { SnapshotEncoder, SnapshotDecoder } from '../src/network/delta';

// Kingdom mode (ADR 0016): what breaks timber and stone, and how troops get into a closed base.

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
const run = (w: World, seconds: number, each?: () => void) => { for (let i = 0; i < Math.round(seconds / 0.05); i++) { step(w, 0.05); each?.(); } };
/** Steps until `done`; the simulated seconds it took. */
function until(w: World, limit: number, done: () => boolean, what = 'done'): number {
  const from = w.time;
  while (!done()) { assert.ok(w.time - from < limit, `${what}: not within ${limit} s`); step(w, 0.05); }
  return w.time - from;
}
function stand(w: World, team: number, kind: Kind, at: Point, yaw = 0): Unit {
  const unit = spawn(w, team, kind, at, -1);
  unit.footprint = { ...unitDefinition(kind).footprint!, yaw }; unit.facing = yaw;
  return unit;
}
/** Four seats with Keeps and full stores; heroes and builders are off the field unless kept. */
function field(keep = false): World {
  const w = lit(createWorld({ ...defaultSettings(), mode: 'kingdom' }));
  for (const p of w.players) { p.gold = p.wood = p.ore = 1e6; p.tier = 3; }
  if (!keep) for (const u of w.units) if (u.kind === 'hero') { u.hp = 0; w.players[u.team].respawn = 0; }
  return w;
}
const doAction = (w: World, seat: number, action: GameAction) => assert.equal(applyAction(w, seat, action), true, `${action.type}: ${actionRefusal(w, seat, action)?.reason}`);
const finishAll = (w: World) => { for (const u of w.units) if (u.build) { delete u.build; u.hp = u.maxHp; } };
const corners = (c: Point, radius: number, yaw: number, count = 4) => Array.from({ length: count }, (_, i) => ({ x: c.x + Math.cos(yaw + i / count * Math.PI * 2) * radius, z: c.z + Math.sin(yaw + i / count * Math.PI * 2) * radius }));
/** Open, level ground for a ring and for a siege round it. */
function groundFor(w: World, radius: number, yaw: number): Point {
  for (let r = 0; r < 220; r += 4) for (let i = 0; i < 24; i++) {
    const c = { x: 60 + r * Math.cos(i / 24 * Math.PI * 2), z: 60 + r * Math.sin(i / 24 * Math.PI * 2) };
    if ([corners(c, radius, yaw), corners(c, radius + 25, yaw, 12)].every(line => line.every((a, k) => !wallRefusal(w, 0, a, line[(k + 1) % line.length])))) return c;
  }
  throw new Error('no ground');
}
const RADIUS = 18;
/** A closed square of walls round `c`; side k runs from corner k to corner k + 1. */
function ring(w: World, seat: number, c: Point, yaw: number, material: (side: number) => 'timber' | 'stone' = () => 'timber', skip = -1): Unit[] {
  const points = corners(c, RADIUS, yaw), before = w.nextId;
  points.forEach((from, k) => { if (k !== skip) doAction(w, seat, { type: 'buildWall', from, to: points[(k + 1) % 4], material: material(k) }); });
  finishAll(w);
  return w.units.filter(u => u.id >= before);
}
/** A ring with a shut timber Gate of `seat` in side `side`: since #261 the way soldiers get in. Returns the wall pieces and the Gate. */
function gatedRing(w: World, seat: number, c: Point, yaw: number, side: number, material: 'timber' | 'stone' = 'timber'): { pieces: Unit[]; gate: Unit } {
  const pieces = ring(w, seat, c, yaw, () => material);
  const a = yaw + (side + 0.5) * Math.PI / 2, away = RADIUS / Math.SQRT2;
  doAction(w, seat, { type: 'build', building: 'gate', material: 'timber', point: { x: c.x + Math.cos(a) * away, z: c.z + Math.sin(a) * away } }); finishAll(w);
  return { pieces: pieces.filter(p => w.units.includes(p)), gate: w.units.find(u => u.team === seat && u.kind === 'timbergate')! };
}
/** A point `away` from the middle, out through the middle of side k. */
const outside = (c: Point, yaw: number, side: number, away: number) => { const a = yaw + (side + 0.5) * Math.PI / 2; return { x: c.x + Math.cos(a) * away, z: c.z + Math.sin(a) * away }; };
const men = (w: World, team: number, kind: Kind, count: number, at: Point, regiment = 1) =>
  Array.from({ length: count }, (_, i) => { const u = spawn(w, team, kind, { x: at.x + (i % 6) * 1.5 - 3.75, z: at.z + Math.floor(i / 6) * 1.5 }, regiment); placeUnit(w, u, u); u.goal = { x: u.x, z: u.z }; return u; });
const order = (w: World, units: readonly Unit[], kind: 'advance' | 'attack' | 'move', point: Point, target?: number) => doAction(w, units[0].team, { type: 'order', ids: units.map(u => u.id), order: kind, point: { x: point.x, z: point.z }, target });
const within = (c: Point, u: Unit) => distance(u, c) < RADIUS / Math.SQRT2 - 0.5;
const fallen = (pieces: readonly Unit[]) => pieces.filter(p => p.hp <= 0);
const told = (w: World, seat: number, text: RegExp) => (w.players[seat].notices ?? []).filter(line => text.test(line)).length;
const refusedFor = (w: World, seat: number, action: unknown) => actionRefusal(w, seat, action)?.reason ?? null;
const YAWS = [0, 0.4, 0.9];

test('walls and Towers fall to Catapults only, a timber Gate to melee too, a stone Gate to engines, arrows and shot do nothing', t => {
  const w = field(true), hero = w.units.find(u => u.kind === 'hero' && u.team === 1)!, lines: string[] = [];
  for (const kind of [...trainableTroopKinds(), 'hero' as const]) {
    const u = kind === 'hero' ? hero : spawn(w, 1, kind, { x: 60, z: 60 }, 1), shoots = kind === 'archer' || kind === 'musketeer', melee = unitDefinition(kind).attack.style === 'melee';
    for (const role of ['wall', 'gate', 'tower']) for (const material of ['timber', 'stone']) {
      const victim = stand(w, 0, `${material}${role}` as Kind, { x: 40, z: 40 }), factor = ordinaryAttackModifier(w, u, victim, melee), table = (melee ? w.balance.attackModifiers.melee : w.balance.attackModifiers.normal)[kind][victim.kind];
      const share = kind === 'catapult' || kind === 'ram' && role === 'gate' ? 1 : role === 'gate' && material === 'timber' && !shoots && kind !== 'ram' ? w.balance.kingdom.siege.timberMelee : 0;
      assert.ok(Math.abs(factor - table * share) < 1e-9, `${kind} ${victim.kind} ${factor}`);
      assert.equal(canHurt(w, u, victim), factor > 0);
      victim.hp = 0;
    }
    lines.push(`${kind} ${ordinaryAttackModifier(w, u, { kind: 'timbergate' } as Unit, melee).toFixed(2)}/${ordinaryAttackModifier(w, u, { kind: 'stonegate' } as Unit, melee).toFixed(2)}`);
    assert.equal(ordinaryAttackModifier(w, u, { kind: 'barracks' } as Unit, melee) > 0, kind !== 'ram', 'an ordinary building as ever, but for a Ram');
  }
  t.diagnostic(`share of strength against a timber/stone Gate: ${lines.join(', ')}`);
  w.players[1].siegeUntil = w.time + 100;
  assert.equal(ordinaryAttackModifier(w, { kind: 'archer', team: 1 } as Unit, { kind: 'timbergate' } as Unit), 0, 'nor with siege support');
});

test('20 footmen force a timber Gate in 100 to 140 s, and they and the hero do nothing to a stone one', t => {
  for (const tier of [1, 2, 3]) {
    const w = field(), c = groundFor(w, RADIUS, 0), gate = shutGate(w, c, 'timber');
    w.players[1].tier = tier;
    const troops = men(w, 1, 'footman', 20, { x: c.x, z: c.z - 12 });
    order(w, troops, 'attack', gate, gate.id);
    until(w, 30, () => gate.hp < gate.maxHp);
    const seconds = until(w, 200, () => forced(w, gate), 'the Gate');
    t.diagnostic(`Tier ${tier}, timber Gate, 20 footmen: ${seconds.toFixed(1)} s from the first blow`);
    assert.ok(seconds >= 100 && seconds <= 140, `Tier ${tier}: ${seconds}`);
  }
  const stone = field(true), at = groundFor(stone, RADIUS, 0), shut = shutGate(stone, at, 'stone'), army = men(stone, 1, 'footman', 20, { x: at.x, z: at.z - 12 });
  const hero = stone.units.find(u => u.kind === 'hero' && u.team === 1)!;
  stone.units.find(u => u.kind === 'hero' && u.team === 0)!.hp = 0;
  placeUnit(stone, hero, { x: at.x, z: at.z - 6 }); hero.goal = { x: hero.x, z: hero.z };
  order(stone, [...army, hero], 'advance', { x: at.x, z: at.z + 20 });
  run(stone, 60);
  assert.equal(shut.hp, shut.maxHp);
});

test('a cleave is a melee blow: it cuts a timber Gate and no wall, and goes through neither', () => {
  const w = field(true), c = groundFor(w, RADIUS, 0), gate = shutGate(w, c, 'timber'), wall = stand(w, 0, 'timberwall', { x: c.x, z: c.z + 4 }), hero = w.units.find(u => u.kind === 'hero' && u.team === 1)!;
  placeUnit(w, hero, { x: c.x, z: c.z + 2 });
  for (const u of w.units) if (u.kind === 'builder') u.hp = 0;
  Object.assign(w.players[1], { mana: 1000, level: 10 }); w.players[1].skills.cleave = 1;
  const near = men(w, 0, 'footman', 1, { x: c.x, z: c.z - 1.9 })[0];
  assert.ok(blowStopped(w, hero, near));
  assert.equal(cast(w, 1, 'cleave'), true);
  assert.ok(Math.abs(gate.maxHp - gate.hp - 80 * w.balance.kingdom.siege.timberMelee) < 1e-6, `timber Gate ${gate.maxHp - gate.hp}`);
  assert.equal(wall.hp, wall.maxHp);
  assert.equal(near.hp, near.maxHp, 'not through the Gate');
});

test('an Attack on a defence nobody named can hurt is refused, and when some can the others go along', () => {
  const w = field(), c = groundFor(w, RADIUS, 0), timber = shutGate(w, c, 'timber'), wall = stand(w, 0, 'timberwall', { x: c.x + 14, z: c.z }), stone = Object.assign(stand(w, 0, 'stonegate', { x: c.x + 26, z: c.z }), { footprint: { halfWidth: 4, halfDepth: 0.75, yaw: 0 } });
  const footmen = men(w, 1, 'footman', 4, { x: c.x, z: c.z - 12 }), archers = men(w, 1, 'archer', 4, { x: c.x, z: c.z - 15 });
  const attack = (units: Unit[], target: Unit, regiments?: number[]) => ({ type: 'order' as const, ids: units.map(u => u.id), regiments, order: 'attack' as const, point: { x: target.x, z: target.z }, target: target.id });
  const message = (units: Unit[], target: Unit) => actionRefusal(w, 1, attack(units, target))?.message;
  assert.equal(refusedFor(w, 1, attack(archers, timber)), 'needs-siege');
  assert.equal(message(archers, timber), 'Arrows and shot do nothing to a Gate: send soldiers who fight hand to hand, a Ram or a Catapult');
  assert.equal(refusedFor(w, 1, attack(footmen, stone)), 'needs-siege');
  assert.equal(message(footmen, stone), 'Only a Ram or a Catapult can break a stone Gate');
  assert.equal(refusedFor(w, 1, attack([], stone, [1])), 'needs-siege');
  assert.equal(message(footmen, wall), 'Only a Catapult can break walls and Towers');
  assert.equal(applyAction(w, 1, attack(footmen, wall)), false);
  assert.equal(refusedFor(w, 1, attack(footmen, timber)), null);
  assert.equal(refusedFor(w, 1, attack([...footmen, ...archers], timber)), null);
  doAction(w, 1, attack([...footmen, ...archers], timber));
  run(w, 15);
  assert.ok(timber.hp < timber.maxHp);
  for (const u of archers) assert.ok(distance(u, timber) < 16 && u.z < c.z, `an archer went along: ${distance(u, timber).toFixed(1)}`);
  const enemy = men(w, 0, 'footman', 1, { x: c.x, z: c.z - 12 })[0];
  enemy.damage = 0; enemy.speed = 0;
  run(w, 6);
  assert.ok(!w.units.includes(enemy) || enemy.hp < enemy.maxHp, 'and fights');
  const [ram] = men(w, 1, 'ram', 1, { x: c.x + 12, z: c.z - 12 }), [catapult] = men(w, 1, 'catapult', 1, { x: c.x + 16, z: c.z - 12 });
  assert.equal(refusedFor(w, 1, attack([...footmen, ram], wall)), 'needs-siege', 'a Ram breaks no wall');
  assert.equal(refusedFor(w, 1, attack([...footmen, ram], stone)), null);
  assert.equal(refusedFor(w, 1, attack([...footmen, catapult], wall)), null);
});

test('no melee blow goes through a wall, a shut Gate or a Tower', () => {
  const kinds: Kind[] = [...trainableTroopKinds().filter(kind => unitDefinition(kind).attack.style === 'melee'), 'hero'];
  for (const kind of kinds) for (const barrier of ['stonewall', 'stonegate', 'stonetower'] as const) for (const yaw of [0, 0.7]) {
    const w = field(), c = groundFor(w, RADIUS, 0), normal = { x: Math.sin(yaw), z: Math.cos(yaw) };
    if (barrier === 'stonegate') { doAction(w, 0, { type: 'build', building: 'gate', material: 'stone', point: c, yaw }); finishAll(w); doAction(w, 0, { type: 'gate', action: 'lock', gate: w.gates[0].id }); } else stand(w, 0, barrier, c, yaw);
    const half = barrier === 'stonetower' ? 2.5 : 0.75, at = (metres: number) => ({ x: c.x + normal.x * metres, z: c.z + normal.z * metres });
    const u = spawn(w, 1, kind, c, 1), victim = spawn(w, 0, 'footman', c, 1);
    // As near as bodies come from either side.
    u.x = at(half + 0.15).x; u.z = at(half + 0.15).z; victim.x = at(-half - 0.15).x; victim.z = at(-half - 0.15).z;
    u.goal = { x: u.x, z: u.z }; victim.goal = { x: victim.x, z: victim.z }; victim.speed = 0; u.speed = 0; victim.damage = 0;
    if (kind === 'ram') u.attackTimer = 0;
    run(w, 6);
    assert.equal(victim.hp, victim.maxHp, `${kind} over a ${barrier}, ${yaw}`);
    assert.ok(blowStopped(w, u, victim));
    const free = spawn(w, 0, 'footman', c, 1);
    free.x = at(half + 1.6).x; free.z = at(half + 1.6).z; free.goal = { x: free.x, z: free.z }; free.speed = 0; free.damage = 0;
    run(w, 6);
    if (kind !== 'ram') assert.ok(free.hp < free.maxHp, `${kind} strikes on his own side`);
  }
});

test('archers do not shoot over a wall or a shut Gate, either way', () => {
  for (const barrier of ['wall', 'gate']) {
    const w = field(), c = groundFor(w, RADIUS, 0);
    if (barrier === 'wall') doAction(w, 0, { type: 'buildWall', from: { x: c.x - 15, z: c.z }, to: { x: c.x + 15, z: c.z }, material: 'stone' });
    else doAction(w, 0, { type: 'build', building: 'gate', material: 'stone', point: c, yaw: 0 });
    finishAll(w);
    if (barrier === 'gate') doAction(w, 0, { type: 'gate', action: 'lock', gate: w.gates[0].id });
    const inner = men(w, 0, 'archer', 1, { x: c.x + 4, z: c.z + 3 })[0], outer = men(w, 1, 'archer', 1, { x: c.x + 4, z: c.z - 3 })[0];
    inner.speed = outer.speed = 0;
    run(w, 4);
    assert.ok(inner.hp === inner.maxHp && outer.hp === outer.maxHp, barrier);
  }
});

test('footmen on an Advance to a point in a timber ring force its Gate, all go in and reach the point', t => {
  for (const yaw of YAWS) {
    const w = field(), c = groundFor(w, RADIUS, yaw), { pieces, gate } = gatedRing(w, 0, c, yaw, 2), troops = men(w, 1, 'footman', 12, outside(c, yaw, 1, 34));
    order(w, troops, 'advance', c);
    const seconds = until(w, 360, () => troops.every(u => within(c, u)), 'all in');
    run(w, 6);
    t.diagnostic(`yaw ${yaw}: all in after ${seconds.toFixed(1)} s`);
    assert.ok(forced(w, gate), 'the Gate');
    assert.ok(pieces.every(p => p.hp === p.maxHp), 'no wall touched');
    assert.ok(troops.filter(u => distance(u, c) < 6).length >= 10, troops.map(u => distance(u, c).toFixed(1)).join(' '));
    assert.equal(told(w, 1, /cannot get/), 0);
  }
});

test('the weakest place is chosen: a half-broken piece, or timber in a stone wall; and an open gap before any', () => {
  // Walls fall to a Catapult only: one goes along, in a Regiment of its own.
  const start = (w: World, c: Point, yaw: number) => { const troops = men(w, 1, 'footman', 8, outside(c, yaw, 0, 32)); order(w, [...troops, ...men(w, 1, 'catapult', 1, outside(c, yaw, 0, 38), 2)], 'advance', c); return troops; };
  for (const yaw of YAWS) {
    {
      const w = field(), c = groundFor(w, RADIUS, yaw), pieces = ring(w, 0, c, yaw), near = outside(c, yaw, 1, RADIUS / Math.SQRT2);
      const weak = [...pieces].sort((a, b) => distance(a, near) - distance(b, near))[0];
      weak.hp *= 0.1;
      const troops = start(w, c, yaw);
      until(w, 120, () => troops.every(u => within(c, u)), 'in by the weak piece');
      assert.deepEqual(fallen(pieces), [weak]);
      assert.ok(pieces.every(p => p === weak || p.hp === p.maxHp));
    }
    {
      const w = field(), c = groundFor(w, RADIUS, yaw), pieces = ring(w, 0, c, yaw, side => side === 2 ? 'timber' : 'stone'), troops = start(w, c, yaw);
      until(w, 200, () => troops.every(u => within(c, u)), 'in through the timber');
      assert.deepEqual(fallen(pieces).map(p => p.kind), ['timberwall']);
    }
    {
      const w = field(), c = groundFor(w, RADIUS, yaw), pieces = ring(w, 0, c, yaw), open = outside(c, yaw, 2, RADIUS / Math.SQRT2);
      const gone = [...pieces].sort((a, b) => distance(a, open) - distance(b, open))[0];
      doAction(w, 0, { type: 'demolish', id: gone.id });
      const troops = start(w, c, yaw);
      until(w, 60, () => troops.every(u => within(c, u)), 'in by the gap');
      assert.ok(pieces.every(p => p === gone || p.hp === p.maxHp), 'nothing struck');
    }
  }
});

test('shut-out troops no longer wait at a Gate once it is forced open: they go through it', () => {
  const w = field(), c = groundFor(w, RADIUS, 0.4), { pieces, gate } = gatedRing(w, 0, c, 0.4, 1, 'timber');
  const stone = spawn(w, 1, 'ram', outside(c, 0.4, 1, 60), -1), archers = men(w, 1, 'archer', 8, outside(c, 0.4, 1, 34));
  order(w, archers, 'advance', c);
  run(w, 30);
  assert.ok(archers.every(u => !within(c, u)) && !sameGround(w, 1, archers[0], c), 'they wait outside');
  damageUnit(w, gate, stone, 1e9);
  w.units.splice(w.units.indexOf(stone), 1);
  until(w, 60, () => archers.every(u => within(c, u)), 'in');
  assert.ok(forced(w, gate) && pieces.every(p => p.hp === p.maxHp));
});

test('a shut enemy Gate is broken like a piece, walked round when there is a gap, and never walked into', () => {
  for (const [yaw, gap] of [[0, false], [0.4, false], [0, true], [0.4, true]] as const) {
    const w = field(), c = groundFor(w, RADIUS, yaw), pieces = ring(w, 0, c, yaw, () => 'stone', gap ? 2 : -1);
    doAction(w, 0, { type: 'build', building: 'gate', material: 'timber', point: outside(c, yaw, 0, RADIUS / Math.SQRT2) }); finishAll(w);
    const gate = w.units.find(u => u.kind === 'timbergate')!, troops = men(w, 1, 'footman', 8, outside(c, yaw, 0, 30));
    order(w, troops, 'advance', c);
    until(w, 300, () => troops.every(u => within(c, u)), `in, gap ${gap}`);
    assert.equal(!!gate.forced, !gap);
    if (gap) assert.equal(gate.hp, gate.maxHp);
    assert.ok(pieces.every(p => p.hp <= 0 || p.hp === p.maxHp));
  }
});

test('stone with no engine: they hold outside, still fight, and the owner hears it once; a catapult gets them in, and a Ram through a Gate', () => {
  const w = field(), c = groundFor(w, RADIUS, 0), pieces = ring(w, 0, c, 0, () => 'stone'), troops = men(w, 1, 'footman', 10, outside(c, 0, 1, 40));
  order(w, troops, 'advance', c);
  run(w, 30);
  const at = troops.map(u => ({ x: u.x, z: u.z }));
  for (const u of troops) assert.ok(pieces.every(p => boxDistance(u, buildingBox(w, p)!) > 2.5) && distance(u, c) < 40, `stands ${distance(u, c).toFixed(1)}`);
  run(w, 20);
  troops.forEach((u, i) => assert.ok(distance(u, at[i]) < 1, 'holds'));
  assert.equal(told(w, 1, /cannot get through the stone wall without a Catapult/), 1);
  assert.ok(pieces.every(p => p.hp === p.maxHp));
  const enemy = men(w, 0, 'footman', 1, { x: troops[0].x + 8, z: troops[0].z })[0];
  enemy.damage = 0;
  run(w, 15);
  assert.ok(enemy.hp <= 0 || !w.units.includes(enemy), 'fights what it can reach');
  for (const engine of ['ram', 'catapult'] as const) for (const yaw of YAWS) {
    // A Ram forces Gates only, so its ring has one.
    const w = field(), c = groundFor(w, RADIUS, yaw), pieces = ring(w, 0, c, yaw, () => 'stone'), troops = men(w, 1, 'footman', 8, outside(c, yaw, 1, 36));
    if (engine === 'ram') { doAction(w, 0, { type: 'build', building: 'gate', material: 'stone', point: outside(c, yaw, 1, RADIUS / Math.SQRT2) }); finishAll(w); }
    const gate = w.units.find(u => u.kind === 'stonegate'), standing = pieces.filter(p => p.hp > 0 && w.units.includes(p));
    // The engine is in a Regiment of its own, ordered with the others.
    const [siege] = men(w, 1, engine, 1, outside(c, yaw, 1, 42), 2);
    order(w, [...troops, siege], 'advance', c);
    until(w, engine === 'ram' ? 150 : 330, () => troops.every(u => within(c, u)), `${engine} ${yaw}`);
    if (gate) { assert.ok(forced(w, gate), 'the Gate'); assert.equal(fallen(standing).length, 0, 'no wall'); } else assert.equal(fallen(pieces).length, 1, engine);
  }
});

test('engines by themselves take the wall in the way before an ordinary building, a Ram only a Gate', () => {
  for (const engine of ['ram', 'catapult'] as const) {
    const w = field(), c = groundFor(w, RADIUS, 0), pieces = ring(w, 0, c, 0, () => 'stone'), at = outside(c, 0, 1, 36);
    const farm = stand(w, 0, 'farm', { x: outside(c, 0, 1, 28).x + 14, z: outside(c, 0, 1, 28).z }), [siege] = men(w, 1, engine, 1, at);
    if (engine === 'ram') { doAction(w, 0, { type: 'build', building: 'gate', material: 'stone', point: outside(c, 0, 1, RADIUS / Math.SQRT2) }); finishAll(w); }
    const gate = w.units.find(u => u.kind === 'stonegate');
    order(w, [siege], 'advance', c);
    until(w, 140, () => gate ? gate.hp < gate.maxHp : pieces.some(p => p.hp < p.maxHp), engine);
    assert.equal(farm.hp, farm.maxHp);
  }
});

test('shut in behind a ring they fight on inside, and break out by the Gate when ordered out', () => {
  const w = field(), c = groundFor(w, RADIUS, 0.4), { pieces, gate } = gatedRing(w, 0, c, 0.4, 1), troops = men(w, 1, 'footman', 8, c);
  const barracks = stand(w, 0, 'barracks', { x: c.x, z: c.z }, 0.4);
  order(w, troops, 'attack', barracks, barracks.id);
  run(w, 0.1);
  assert.equal(sameGround(w, 1, troops[0], outside(c, 0.4, 1, 40)), false, 'shut in');
  until(w, 90, () => barracks.hp <= 0, 'the Barracks');
  assert.equal(gate.hp, gate.maxHp, 'the Gate is left alone meanwhile');
  const out = outside(c, 0.4, 3, 40);
  order(w, troops, 'advance', out);
  until(w, 300, () => troops.every(u => distance(u, out) < 9), 'out');
  assert.ok(forced(w, gate), 'by the Gate');
  assert.ok(pieces.every(p => p.hp === p.maxHp));
});

test('a Barracks inside a ring is reached and destroyed under an Attack order, by a Regiment, by lone men and by the hero', () => {
  for (const who of ['regiment', 'lone', 'hero'] as const) {
    const w = field(who === 'hero'), c = groundFor(w, RADIUS, 0.9), { pieces, gate } = gatedRing(w, 0, c, 0.9, 1), barracks = stand(w, 0, 'barracks', c, 0.2), at = outside(c, 0.9, 0, 32);
    let units: Unit[];
    if (who === 'hero') { const hero = w.units.find(u => u.kind === 'hero' && u.team === 1)!; placeUnit(w, hero, at); units = [hero]; w.units.find(u => u.kind === 'hero' && u.team === 0)!.hp = 0; } else units = men(w, 1, 'footman', who === 'lone' ? 12 : 10, at);
    if (who === 'lone') { units = units.slice(0, 8); order(w, units, 'attack', barracks, barracks.id); assert.ok(units.every(u => u.tactical)); } else order(w, units, 'attack', barracks, barracks.id);
    const seconds = until(w, 500, () => barracks.hp <= 0, who);
    assert.ok(forced(w, gate) && pieces.every(p => p.hp === p.maxHp), `${who} ${seconds}: by the Gate`);
  }
});

test('defenders behind a closed ring do not hold a Regiment that has something else to do', () => {
  for (const order_ of ['advance', 'attack'] as const) {
    const w = field(), c = groundFor(w, RADIUS, 0), pieces = ring(w, 0, c, 0, () => 'stone'), side = (away: number) => outside(c, 0, 1, away);
    const inside = men(w, 0, 'footman', 8, side(9)), troops = men(w, 1, 'footman', 8, side(17));
    for (const u of inside) doAction(w, 0, { type: 'order', ids: [u.id], order: 'hold' });
    // Something reachable at the other end of the open ground, past the wall.
    const goal = { x: side(17).x + 30, z: side(17).z + 4 }, farm = stand(w, 0, 'farm', freeGroundNear(w, goal, 7) ?? goal);
    order(w, troops, order_, farm, order_ === 'attack' ? farm.id : undefined);
    until(w, 40, () => farm.hp < farm.maxHp, order_);
    const r = w.regiments.find(r => r.team === 1 && r.index === 1)!;
    assert.ok(r.engagedUntil === undefined || r.engagedUntil < w.time, 'not engaged');
    assert.ok(pieces.every(p => p.hp === p.maxHp));
    until(w, 120, () => farm.hp <= 0, 'the Farm falls');
  }
});

test('soldiers who can be reached come before the wall', () => {
  const w = field(), c = groundFor(w, RADIUS, 0), { gate } = gatedRing(w, 0, c, 0, 1), troops = men(w, 1, 'footman', 10, outside(c, 0, 1, 34));
  order(w, troops, 'advance', c);
  until(w, 60, () => gate.hp < gate.maxHp);
  run(w, 3);
  const enemies = men(w, 0, 'footman', 3, outside(c, 0, 1, 24));
  for (const u of enemies) u.damage = 0;
  until(w, 40, () => enemies.every(u => u.hp <= 0), 'the sally is met');
  until(w, 300, () => troops.every(u => within(c, u)), 'then in');
});

test('move never attacks: it ends at the nearest ground, before a wall or a shut enemy Gate', () => {
  for (const gate of [false, true]) {
    const w = field(), c = groundFor(w, RADIUS, 0), pieces = ring(w, 0, c, 0);
    if (gate) { doAction(w, 0, { type: 'build', building: 'gate', point: outside(c, 0, 1, RADIUS / Math.SQRT2) }); finishAll(w); }
    const troops = men(w, 1, 'footman', 8, outside(c, 0, 1, 32));
    order(w, troops, 'move', c);
    run(w, 60);
    assert.ok(w.units.filter(isDefence).every(p => p.hp === p.maxHp), 'nothing struck');
    for (const u of troops) assert.ok(!within(c, u) && distance(u, c) < 34);
    const at = troops.map(u => ({ x: u.x, z: u.z }));
    run(w, 10);
    troops.forEach((u, i) => assert.ok(distance(u, at[i]) < 1, 'stands'));
    assert.equal(told(w, 1, /cannot get/), 0);
    assert.ok(pieces.length);
  }
});

test('a Regiment ordered out through its own locked Gate waits at it, the owner hears once, and it goes when the Gate opens', () => {
  for (const kind of ['advance', 'move'] as const) {
    const w = field(), c = groundFor(w, RADIUS, 0.4), pieces = ring(w, 1, c, 0.4), door = outside(c, 0.4, 0, RADIUS / Math.SQRT2);
    doAction(w, 1, { type: 'build', building: 'gate', point: door }); finishAll(w);
    const gate = w.gates[0], troops = men(w, 1, 'footman', 8, c), out = outside(c, 0.4, 2, 40);
    doAction(w, 1, { type: 'gate', action: 'lock', gate: gate.id });
    order(w, troops, kind, out);
    run(w, 40);
    assert.ok(w.units.filter(isDefence).every(p => p.hp === p.maxHp), 'never its own walls');
    for (const u of troops) assert.ok(distance(u, gate) < 15 && distance(u, c) < RADIUS, `waits at the Gate: ${distance(u, gate).toFixed(1)}`);
    assert.equal(told(w, 1, /locked Gate/), 1);
    doAction(w, 1, { type: 'gate', action: 'auto', gate: gate.id });
    until(w, 60, () => troops.every(u => distance(u, out) < 9), 'out');
    assert.ok(pieces.length);
  }
});

test('retreating troops shut in or out go as far as the wall and stand clear of it', () => {
  for (const inside of [true, false]) {
    const w = field(), c = groundFor(w, RADIUS, 0);
    let at: Point;
    if (inside) { ring(w, 0, c, 0, () => 'stone'); at = c; }
    else {
      // The Regiment's own base is shut, with nobody to open it.
      const start = w.kingdom!.starts[1]; at = c;
      const r = 40, line = corners(start, r, Math.PI / 4);
      line.forEach((from, k) => applyAction(w, 1, { type: 'buildWall', from, to: line[(k + 1) % 4], material: 'stone' }));
      finishAll(w);
    }
    const troops = men(w, 1, 'footman', 8, at);
    run(w, 0.5);
    doAction(w, 1, { type: 'order', ids: troops.map(u => u.id), order: 'retreat' });
    let pressed = 0, last = troops.map(u => ({ x: u.x, z: u.z }));
    run(w, 60, () => {
      const stuck = troops.some((u, i) => distance(u, u.goal) > 1 && distance(u, last[i]) < 0.01); last = troops.map(u => ({ x: u.x, z: u.z }));
      pressed = stuck ? pressed + 0.05 : 0;
      assert.ok(pressed < 6, 'pressing on a wall');
    });
    assert.ok(w.units.filter(isDefence).every(p => p.hp === p.maxHp));
  }
});

test('a line that meets the side of a wall joins it at any angle and leaves no gap', () => {
  for (const yaw of [0, 0.35, 1.2]) for (const angle of [30, 50, 70, 90, 115, 145]) for (const short of [0.4, 1.8, 3]) {
    const w = field(), c = groundFor(w, RADIUS, 0), axis = { x: Math.cos(yaw), z: Math.sin(yaw) };
    const at = (s: number) => ({ x: c.x + axis.x * s, z: c.z + axis.z * s });
    doAction(w, 0, { type: 'buildWall', from: at(-16), to: at(16) });
    const turned = yaw + angle * Math.PI / 180, dir = { x: Math.cos(turned), z: Math.sin(turned) }, foot = at(3.6);
    const end = (s: number) => ({ x: foot.x + dir.x * s, z: foot.z + dir.z * s });
    // `short` metres off the face, measured along the line.
    const before = w.nextId;
    doAction(w, 0, { type: 'buildWall', from: end(20), to: end(short) });
    const line = w.units.filter(u => u.id >= before), wall = w.units.filter(u => u.id < before && isDefence(u));
    finishAll(w);
    // Along the line as it was built, from its end at the wall: no body gets between.
    const tips = line.flatMap(u => { const box = buildingBox(w, u)!; return [-1, 1].map(k => ({ x: u.x + Math.cos(box.yaw) * box.halfWidth * k, z: u.z - Math.sin(box.yaw) * box.halfWidth * k })); }).sort((a, b) => distance(a, foot) - distance(b, foot));
    assert.ok(wall.some(u => boxDistance(tips[0], buildingBox(w, u)!) < 0.05), `ends in the wall, ${angle} degrees, short ${short}`);
    const far = tips[tips.length - 1], length = distance(tips[0], far);
    for (let s = 0; s <= 3; s += 0.1) assert.ok(!bodyFits({ x: tips[0].x + (far.x - tips[0].x) * s / length, z: tips[0].z + (far.z - tips[0].z) * s / length }, 0.5, w.map, w.structures, w.units), `a body fits ${s.toFixed(1)} m out, ${angle} degrees, short ${short}`);
  }
});

test('what the siege keeps is not sent, and the decoded World is the server\'s', () => {
  const w = field(), c = groundFor(w, RADIUS, 0); gatedRing(w, 0, c, 0, 1);
  const troops = men(w, 1, 'footman', 8, outside(c, 0, 1, 30));
  order(w, troops, 'advance', c);
  run(w, 5);
  assert.ok(troops.every(u => u.breach?.piece !== undefined));
  const encoder = new SnapshotEncoder(); encoder.next(w);
  const text = encoder.full(w);
  assert.ok(!/"breach"/.test(text));
  const client = new SnapshotDecoder().full(JSON.parse(text));
  run(client, 1);
  assert.ok(client.units.filter(u => u.kind === 'footman' && u.team === 1).every(u => u.breach?.piece === troops[0].breach!.piece), 'a predicting client picks the same piece');
});

/**
 * Four seats, each with a base closed by a ring of 40 pieces, and 50 soldiers a seat: 30 footmen, 18 archers and 2 rams. One Regiment of 25 (with a ram) goes for the
 * Barracks in the next seat's base, the other stays at home.
 */
function fourSieges(walls: boolean) {
  const w = field(), barracks: Unit[] = [], armies: { away: Unit[]; homeMen: Unit[] }[] = [], middles = [{ x: -130, z: 130 }, { x: -130, z: -130 }, { x: 130, z: -130 }, { x: 130, z: 130 }];
  for (let seat = 0; seat < 4; seat++) {
    // The pieces are put straight on the ground: 40 pieces of 8 m on a circle of 40 corners, a stone stretch in the timber, and one of them a Gate.
    const c = middles[seat], radius = 4 / Math.tan(Math.PI / 40);
    if (walls) for (let k = 0; k < 40; k++) {
      const a = k / 40 * Math.PI * 2, at = { x: c.x + Math.cos(a) * radius, z: c.z + Math.sin(a) * radius }, yaw = Math.PI / 2 - a;
      if (k !== 5) { stand(w, seat, k % 4 === 0 ? 'stonewall' : 'timberwall', at, yaw); continue; }
      const gate = stand(w, seat, 'timbergate', at, Math.atan2(c.x - at.x, c.z - at.z)), half = w.balance.kingdom.gates.opening / 2;
      gate.opening = half; gate.footprint = { halfWidth: 4, halfDepth: 0.75, yaw: gate.facing };
      w.gates.push({ id: gate.id, site: -1, owner: seat, mode: 'auto', open: false, tower: false, towerRemaining: 0, garrison: [], x: at.x, z: at.z, facing: gate.facing, openingHalf: half, lineHalf: gate.footprint!.halfWidth, passageHalf: half });
    }
    barracks.push(stand(w, seat, 'barracks', c, 0.3));
  }
  for (let seat = 0; seat < 4; seat++) {
    const c = middles[seat], next = middles[(seat + 1) % 4], way = { x: (next.x - c.x) / 260, z: (next.z - c.z) / 260 }, at = (metres: number) => ({ x: c.x + way.x * metres, z: c.z + way.z * metres });
    const away = [...men(w, seat, 'footman', 15, at(75), 1), ...men(w, seat, 'archer', 9, at(70), 1), ...men(w, seat, 'ram', 1, at(64), 2)];
    const homeMen = [...men(w, seat, 'footman', 15, at(24), 3), ...men(w, seat, 'archer', 9, at(18), 3), ...men(w, seat, 'ram', 1, at(-24), 4)];
    armies.push({ away, homeMen });
  }
  return { w, barracks, armies };
}
const send = ({ w, barracks, armies }: ReturnType<typeof fourSieges>) => armies.forEach(({ away }, seat) => {
  const target = barracks[(seat + 1) % 4], units = away.filter(u => u.hp > 0);
  if (units.length) doAction(w, seat, { type: 'order', ids: units.map(u => u.id), order: 'advance', point: { x: target.x, z: target.z + 9 } });
});

test('ten minutes of four seats besieging each other: nothing throws and nobody stands idle in reach of work', t => {
  const scene = fourSieges(true), { w, barracks, armies } = scene, pieces = w.units.filter(isDefence);
  send(scene);
  // Looked at every second. Idle: how long he has neither struck nor gone a metre while something he could strike or shoot from where he stands was there all the time.
  // A Regiment with a piece to break is idle for as long as none of its men has struck or gone a metre since it was given that piece.
  const last = new Map<number, { x: number; z: number; at: number; since: number; piece?: number }>();
  let worst = 0, worstGroup = 0;
  for (let tick = 0; tick < 12000; tick++) {
    step(w, 0.05);
    if (tick % 1200 === 1199) {
      // Fresh men every minute, and the broken pieces put up again.
      for (const piece of pieces) if (piece.hp <= 0 && !w.units.some(u => u.id === piece.id) && !w.units.some(u => u.hp > 0 && !isDefence(u) && boxDistance(u, { x: piece.x, z: piece.z, halfWidth: piece.footprint!.halfWidth, halfDepth: piece.footprint!.halfDepth, yaw: piece.footprint!.yaw! }) < 2)) {
        const again = stand(w, piece.team, piece.kind, piece, piece.footprint!.yaw!); again.footprint = { ...piece.footprint! }; pieces[pieces.indexOf(piece)] = again;
      }
      for (let seat = 0; seat < 4; seat++) {
        if (barracks[seat].hp <= 0) barracks[seat] = stand(w, seat, 'barracks', barracks[seat], 0.3);
        const living = armies[seat].away.filter(u => u.hp > 0), start = w.kingdom!.starts[seat];
        if (living.length < 15) armies[seat].away = [...living, ...men(w, seat, 'footman', 10, { x: start.x * 0.8, z: start.z * 0.8 }, 1), ...men(w, seat, 'ram', 1, { x: start.x * 0.78, z: start.z * 0.78 }, 2)];
      }
      send(scene);
    }
    if (tick % 20) continue;
    const working = new Map<string, number>();
    for (const u of w.units) {
      if (u.hp <= 0 || !unitDefinition(u.kind).trainable || u.garrison !== undefined || u.order !== 'advance' && u.order !== 'attack') { last.delete(u.id); continue; }
      const known = last.get(u.id);
      if (!known || u.attackTimer > 0 || distance(u, known) > 1 || known.piece !== u.breach?.piece) last.set(u.id, { x: u.x, z: u.z, at: w.time, since: w.time, piece: u.breach?.piece });
      const own = last.get(u.id)!, name = `${u.team}:${u.regiment}`;
      if (u.breach?.piece !== undefined) working.set(name, Math.min(working.get(name) ?? Infinity, w.time - own.at));
      const melee = unitDefinition(u.kind).attack.style === 'melee', artillery = u.kind === 'catapult';
      const work = !artillery && w.units.some(e => e.team !== u.team && e.hp > 0 && distance(u, e) < 16 && e.garrison === undefined && unitDefinition(e.kind).category !== 'boss' && (!isDefence(e) || e.id === u.breach?.piece) && canHurt(w, u, e) && (u.kind !== 'ram' || !!e.footprint)
        && (e.footprint ? boxDistance(u, buildingBox(w, e)!) : distance(u, e) - statsFor(w, e.kind).radius) <= u.range && !(melee && blowStopped(w, u, e)));
      if (!work) own.since = w.time;
      worst = Math.max(worst, w.time - own.since);
    }
    for (const idle of working.values()) worstGroup = Math.max(worstGroup, idle);
  }
  t.diagnostic(`longest idle in reach of work ${worst.toFixed(1)} s, longest idle Regiment with a piece to break ${worstGroup.toFixed(1)} s`);
  assert.ok(worst <= 15, `${worst}`);
  assert.ok(worstGroup <= 15, `Regiment ${worstGroup}`);
});

test('what the way-in searches cost: four ringed bases, 200 soldiers, half of them besieging', t => {
  const measure = (walls: boolean) => {
    const scene = fourSieges(walls), times: number[] = [];
    run(scene.w, 1); send(scene);
    for (let i = 0; i < 1200; i++) { const from = performance.now(); step(scene.w, 0.05); times.push(performance.now() - from); }
    times.sort((a, b) => a - b);
    return [times[600], times[1188], times[1199]];
  };
  measure(true); // warm
  const plain = measure(false), walled = measure(true), text = (ms: number[]) => ms.map(x => x.toFixed(1)).join(' / ');
  t.diagnostic(`median / 99th / worst step in ms: no walls ${text(plain)}, walls ${text(walled)}`);
  assert.ok(walled[0] < 25, 'inside the tick');
});

test('a Ram and a catapult get through a hole a man gets through, though it is narrower than they are', () => {
  const yaw = 0.4;
  for (const engine of ['footman', 'ram', 'catapult'] as const) {
    const w = field(), c = groundFor(w, RADIUS, yaw), points = corners(c, RADIUS, yaw), [from, to] = points;
    ring(w, 0, c, yaw, undefined, 0);
    // The open side is walled but for 2.6 m in its middle.
    const along = (metres: number) => { const t = 0.5 + metres / distance(from, to); return { x: from.x + (to.x - from.x) * t, z: from.z + (to.z - from.z) * t }; };
    doAction(w, 0, { type: 'buildWall', from, to: along(-1.3) }); doAction(w, 0, { type: 'buildWall', from: along(1.3), to });
    finishAll(w);
    const [u] = men(w, 0, engine, 1, c), goal = outside(c, yaw, 0, 34);
    order(w, [u], 'move', goal);
    until(w, 90, () => distance(u, goal) < 4, engine);
  }
});

test('Gates, walls and other buildings take the same damage at minute 60 as at minute 5', () => {
  const w = field(), c = groundFor(w, RADIUS, 0), wall = shutGate(w, c, 'timber'), keep = w.units.find(u => u.team === 0 && u.kind === 'base')!;
  const kinds = ['footman', 'knight', 'archer', 'ram', 'catapult'] as const, attackers = kinds.map((kind, i) => men(w, 1, kind, 1, { x: c.x + 40 + i * 4, z: c.z })[0]);
  const shares = () => attackers.flatMap(u => [wall, keep].map(victim => ordinaryAttackModifier(w, u, victim, unitDefinition(u.kind).attack.style === 'melee')));
  w.time = 5 * 60; const early = shares();
  assert.ok(early[0] > 0); assert.equal(early[4], 0, 'arrows do nothing to timber');
  w.time = 60 * 60; assert.deepEqual(shares(), early);
  // And in blows struck: the health six footmen take from a wall in 20 seconds, from the first blow on.
  const taken = (minute: number) => {
    const w = field(), c = groundFor(w, RADIUS, 0), piece = shutGate(w, c, 'timber'), troops = men(w, 1, 'footman', 6, { x: c.x, z: c.z - 4 });
    w.time = minute * 60;
    order(w, troops, 'attack', piece, piece.id);
    until(w, 20, () => piece.hp < piece.maxHp);
    run(w, 20);
    return piece.maxHp - piece.hp;
  };
  const young = taken(5), old = taken(60);
  assert.ok(young > 0); assert.ok(Math.abs(old - young) < 1e-6, `${old} for ${young}`);
});

test('a man whose way grazes the post of his own Gate steps round it and goes through', () => {
  for (const along of [-2.8, -2.6, 2.6, 2.8]) {
    const w = field(), yaw = 0.785, c = groundFor(w, RADIUS, yaw), pieces = ring(w, 0, c, yaw);
    assert.ok(pieces.length); doAction(w, 0, { type: 'build', building: 'gate', point: outside(c, yaw, 1, RADIUS / Math.SQRT2) });
    finishAll(w);
    const gate = w.units.find(u => u.kind === 'timbergate')!, turn = gate.footprint!.yaw, across = { x: Math.cos(turn), z: -Math.sin(turn) };
    const out = Math.sign((gate.x - c.x) * Math.sin(turn) + (gate.z - c.z) * Math.cos(turn)), ahead = { x: Math.sin(turn) * out, z: Math.cos(turn) * out };
    const [u] = men(w, 0, 'footman', 1, c);
    u.x = gate.x + across.x * along - ahead.x * 1.4; u.z = gate.z + across.z * along - ahead.z * 1.4;
    const goal = { x: u.x + ahead.x * 20, z: u.z + ahead.z * 20 };
    order(w, [u], 'advance', goal);
    until(w, 30, () => distance(u, goal) < 4, `${along} m from the middle`);
  }
});

/** A finished, shut Gate of seat 0 in open ground, with its Unit. */
function shutGate(w: World, c: Point, material: 'timber' | 'stone') {
  doAction(w, 0, { type: 'build', building: 'gate', material, point: c, yaw: 0 }); finishAll(w);
  doAction(w, 0, { type: 'gate', action: 'lock', gate: w.gates[0].id });
  return w.units.find(u => u.kind === `${material}gate`)!;
}
const gone = (w: World, u: Unit) => u.hp <= 0 || !w.units.includes(u);
/** A finished Gate is never gone when it is broken: it stands forced open (ADR 0016). */
const forced = (w: World, u: Unit) => !!u.forced && w.units.includes(u);

test('a Ram damages Gates only', () => {
  const w = field(true), c = groundFor(w, RADIUS, 0), [ram] = men(w, 1, 'ram', 1, c);
  for (const kind of ['base', 'farm', 'barracks', 'siegeworkshop', 'timberwall', 'stonewall', 'timbertower', 'stonetower', 'timbergate', 'stonegate'] as const) {
    const victim = stand(w, 0, kind, { x: c.x, z: c.z + 6 }), gate = kind.endsWith('gate');
    assert.equal(ordinaryAttackModifier(w, ram, victim, true) > 0, gate, kind);
    assert.equal(canHurt(w, ram, victim), gate, kind);
    victim.hp = 0;
  }
});

test('a Ram takes no Keep, building, wall or Tower, ordered or not', () => {
  for (const kind of ['base', 'barracks', 'timberwall', 'stonewall', 'timbertower', 'stonetower'] as const) {
    const w = field(), c = groundFor(w, RADIUS, 0), victim = stand(w, 0, kind, { x: c.x, z: c.z + 6 });
    const [ram] = men(w, 1, 'ram', 1, { x: c.x, z: c.z + 6 - (victim.footprint!.halfDepth + 3) });
    const attack = { type: 'order' as const, ids: [ram.id], order: 'attack' as const, point: { x: victim.x, z: victim.z }, target: victim.id };
    assert.equal(refusedFor(w, 1, attack), 'gates-only', kind);
    assert.match(actionRefusal(w, 1, attack)!.message, /Ram can only strike Gates/);
    assert.equal(applyAction(w, 1, attack), false, kind);
    order(w, [ram], 'advance', victim);
    run(w, 15);
    assert.equal(victim.hp, victim.maxHp, kind);
    assert.notEqual(ram.autoTarget, victim.id, kind);
  }
});

test('a Ram ordered at a soldier is refused, and goes along when others are named with it', () => {
  const w = field(), c = groundFor(w, RADIUS, 0), [ram] = men(w, 1, 'ram', 1, c), footmen = men(w, 1, 'footman', 3, { x: c.x + 5, z: c.z }, 2);
  const [enemy] = men(w, 0, 'footman', 1, { x: c.x, z: c.z + 10 }), farm = stand(w, 0, 'farm', { x: c.x + 10, z: c.z + 14 });
  const attack = (units: Unit[], target: Unit) => ({ type: 'order' as const, ids: units.map(u => u.id), order: 'attack' as const, point: { x: target.x, z: target.z }, target: target.id });
  assert.equal(refusedFor(w, 1, attack([ram], enemy)), 'gates-only');
  assert.equal(refusedFor(w, 1, attack([ram, ...footmen], enemy)), null);
  assert.equal(refusedFor(w, 1, attack([ram, ...footmen], farm)), null);
});

test('a Kingdom Ram rolls at 1.0 m/s, the Classic one as before', () => {
  const classic = createWorld(defaultSettings());
  assert.equal(statsFor(classic, 'ram').speed, 1.5);
  const w = field(), c = groundFor(w, RADIUS, 0), [ram] = men(w, 1, 'ram', 1, c);
  assert.equal(statsFor(w, 'ram').speed, 1);
  refreshStats(w, 1);
  assert.equal(ram.speed, 1);
  order(w, [ram], 'move', { x: c.x + 20, z: c.z });
  run(w, 2);
  const from = { x: ram.x, z: ram.z };
  run(w, 10);
  assert.ok(Math.abs(distance(from, ram) - 10) < 0.5, `${distance(from, ram)} m in 10 s`);
});

test('one Ram undisturbed forces a timber Gate in about 20 s and a stone Gate in about a minute', t => {
  // A Ram is trained only from Tier 2, and its blows grow with the Tier.
  for (const tier of [2, 3]) for (const [material, least, most] of [['timber', 18, 22], ['stone', 55, 65]] as const) {
    const w = field(), c = groundFor(w, RADIUS, 0), gate = shutGate(w, c, material);
    w.players[1].tier = tier;
    const [ram] = men(w, 1, 'ram', 1, { x: c.x, z: c.z - 4 });
    order(w, [ram], 'attack', gate, gate.id);
    const seconds = until(w, 120, () => forced(w, gate), material);
    t.diagnostic(`Tier ${tier}, ${material} Gate: ${seconds.toFixed(2)} s from the order`);
    assert.ok(seconds >= least && seconds <= most, `Tier ${tier} ${material}: ${seconds}`);
  }
});

test('a Kingdom Ram does not strike while a defender stands at the passage', () => {
  const w = field(), c = groundFor(w, RADIUS, 0), gate = shutGate(w, c, 'timber'), [ram] = men(w, 1, 'ram', 1, { x: c.x, z: c.z - 4 });
  const [defender] = men(w, 0, 'footman', 1, { x: c.x + 4, z: c.z - 3 });
  defender.damage = 0; defender.speed = 0; defender.hp = defender.maxHp = 1e6;
  order(w, [ram], 'attack', gate, gate.id);
  run(w, 10);
  assert.equal(gate.hp, gate.maxHp);
  defender.hp = 0;
  run(w, 5);
  assert.ok(gate.hp < gate.maxHp);
});

test('soldiers wreck a Kingdom Ram with no escort', t => {
  const w = field(), c = groundFor(w, RADIUS, 0), [ram] = men(w, 1, 'ram', 1, c), troops = men(w, 0, 'footman', 6, { x: c.x, z: c.z + 6 });
  order(w, troops, 'advance', c);
  t.diagnostic(`${until(w, 120, () => gone(w, ram), 'wrecked').toFixed(1)} s`);
  assert.ok(troops.every(u => u.hp === u.maxHp));
});

// The Catapult (ADR 0011, #263): it sets up, throws slowly and never aims at troops on the ground.

/** Game seconds at which each stone left the catapults, while `seconds` pass. */
function throwsIn(w: World, seconds: number) {
  const at: number[] = [], seen = new Set<number>();
  run(w, seconds, () => { for (const hit of w.projectileHits) if (hit.area && !seen.has(hit.projectileId)) { seen.add(hit.projectileId); at.push(w.time); } });
  return at;
}
/** One catapult and a finished farm of seat 0 `gap` metres along +z of it. */
function battery(gap = 30, kind: Kind = 'farm') {
  const w = field(true), c = groundFor(w, RADIUS, 0);
  for (const u of w.units) if (u.kind === 'builder') u.hp = 0;
  const [gun] = men(w, 1, 'catapult', 1, { x: c.x, z: c.z - 20 });
  const target = stand(w, 0, kind, { x: gun.x, z: gun.z + gap });
  target.hp = target.maxHp = 1e6;
  return { w, gun, target };
}
const near = (value: number, expected: number, what: string, slack = 0.11) => assert.ok(Math.abs(value - expected) <= slack, `${what}: ${value} for ${expected}`);
const state = (u: Unit) => u.setUp ?? 'packed';
/** What his side's difficulty makes of every number of damage: today's is measured with it too. */
const boost = (w: World, u: Unit) => u.damage / statsFor(w, u.kind).damage;

test('a Kingdom catapult in reach sets up for 8 s, neither moving nor throwing, and then throws every 15 s', () => {
  const { w, gun, target } = battery();
  assert.equal(state(gun), 'packed');
  order(w, [gun], 'attack', target, target.id);
  until(w, 1, () => state(gun) === 'setting-up');
  const from = w.time, place = { x: gun.x, z: gun.z };
  near(gun.setUpLeft!, 8, 'seconds left');
  run(w, 4);
  near(gun.setUpLeft!, 4, 'half way');
  const stones = throwsIn(w, 40);
  near(stones[0] - from, 8, 'first stone');
  near(stones[1] - stones[0], 15, 'second stone');
  near(stones[2] - stones[1], 15, 'third stone');
  assert.ok(distance(gun, place) < 0.1, 'it stands');
  assert.equal(state(gun), 'set-up'); assert.equal(gun.setUpLeft, undefined);
});

test('a Move order makes it pack up for 5 s and then move', () => {
  const { w, gun, target } = battery();
  order(w, [gun], 'attack', target, target.id);
  until(w, 10, () => state(gun) === 'set-up');
  const place = { x: gun.x, z: gun.z }, from = w.time;
  order(w, [gun], 'move', { x: gun.x, z: gun.z - 30 });
  until(w, 1, () => state(gun) === 'packing-up');
  near(gun.setUpLeft!, 5, 'seconds left', 0.2);
  until(w, 6, () => state(gun) === 'packed');
  assert.ok(distance(gun, place) < 0.1, 'it has not moved meanwhile');
  near(w.time - from, 5, 'packing', 0.2);
  assert.equal(gun.setUpLeft, undefined);
  assert.equal(throwsIn(w, 8).length, 0, 'under a Move it does not throw');
  assert.ok(distance(gun, place) > 7, 'and it goes');
  assert.equal(state(gun), 'packed');
});

test('a Move order while it is setting up packs it up too, and one given to a packed catapult starts it at once', () => {
  const { w, gun, target } = battery();
  order(w, [gun], 'attack', target, target.id);
  run(w, 3);
  order(w, [gun], 'move', { x: gun.x, z: gun.z - 30 });
  until(w, 1, () => state(gun) === 'packing-up');
  until(w, 6, () => state(gun) === 'packed');
  run(w, 2);
  assert.equal(state(gun), 'packed', 'the farm in reach does not stop a Move');
  const fresh = battery();
  order(fresh.w, [fresh.gun], 'move', { x: fresh.gun.x, z: fresh.gun.z - 20 });
  const start = fresh.gun.z;
  run(fresh.w, 2);
  assert.ok(start - fresh.gun.z > 2);
});

test('an Attack on a target out of range packs up, moves and sets up again', () => {
  const { w, gun, target } = battery();
  order(w, [gun], 'attack', target, target.id);
  until(w, 10, () => state(gun) === 'set-up');
  const far = stand(w, 0, 'farm', { x: gun.x, z: gun.z - 80 }), place = { x: gun.x, z: gun.z };
  far.hp = far.maxHp = 1e6;
  order(w, [gun], 'attack', far, far.id);
  until(w, 1, () => state(gun) === 'packing-up');
  until(w, 6, () => state(gun) === 'packed');
  assert.ok(distance(gun, place) < 0.1);
  until(w, 90, () => state(gun) === 'setting-up', 'sets up again');
  assert.ok(distance(gun, place) > 20 && boxDistance(gun, buildingBox(w, far)!) <= gun.range + 1e-6, 'in reach of the new one');
  until(w, 10, () => state(gun) === 'set-up');
});

test('it never aims at a troop, hero, Builder, Cart or Caravan on the ground, and an order to is refused with a reason', () => {
  for (const kind of ['footman', 'archer', 'catapult', 'hero', 'builder', 'cart', 'caravan'] as const) {
    const w = field(true), c = groundFor(w, RADIUS, 0);
    const victim = kind === 'hero' ? w.units.find(u => u.kind === 'hero' && u.team === 0)! : spawn(w, 0, kind, { x: c.x, z: c.z + 10 }, -1);
    Object.assign(victim, { x: c.x, z: c.z + 10, goal: { x: c.x, z: c.z + 10 }, speed: 0, damage: 0, meleeDamage: 0, hp: 1e5, maxHp: 1e5 });
    // A Caravan with no Market is taken off the field; its Market is far out of the catapult's reach.
    if (kind === 'caravan') victim.market = stand(w, 0, 'market', { x: c.x, z: c.z + 150 }).id;
    const [gun] = men(w, 1, 'catapult', 1, { x: c.x, z: c.z - 15 });
    const action = { type: 'order' as const, ids: [gun.id], order: 'attack' as const, point: { x: victim.x, z: victim.z }, target: victim.id };
    assert.deepEqual(actionRefusal(w, 1, action), { reason: 'no-ground-targets', message: 'A Catapult cannot aim at troops on the ground: order it at a building, a wall or a Tower' }, kind);
    assert.equal(applyAction(w, 1, action), false);
    run(w, 20);
    assert.equal(state(gun), 'packed', kind);
    assert.equal(gun.autoTarget, undefined, kind);
    assert.equal(victim.hp, victim.maxHp, kind);
  }
  const w = field(), c = groundFor(w, RADIUS, 0), [gun] = men(w, 1, 'catapult', 1, c), footmen = men(w, 1, 'footman', 3, { x: c.x + 5, z: c.z }, 2), [ram] = men(w, 1, 'ram', 1, { x: c.x - 6, z: c.z });
  const [enemy] = men(w, 0, 'footman', 1, { x: c.x, z: c.z + 20 });
  const attack = (units: Unit[]) => ({ type: 'order' as const, ids: units.map(u => u.id), order: 'attack' as const, point: { x: enemy.x, z: enemy.z }, target: enemy.id });
  assert.equal(refusedFor(w, 1, attack([gun, ...footmen])), null, 'the others go along');
  assert.equal(refusedFor(w, 1, attack([gun, ram])), 'no-ground-targets');
});

test('a stone beside units on the ground does a quarter of what a stone did before', () => {
  for (const kind of ['footman', 'archer', 'knight', 'hero', 'builder', 'cart'] as const) {
    const { w, gun, target } = battery();
    const victim = kind === 'hero' ? w.units.find(u => u.kind === 'hero' && u.team === 0)! : spawn(w, 0, kind, target, -1);
    Object.assign(victim, { x: target.x, z: target.z - 8, goal: { x: target.x, z: target.z - 8 }, speed: 0, damage: 0, meleeDamage: 0, hp: 1e5, maxHp: 1e5 });
    const modifier = ordinaryAttackModifier(w, gun, victim);
    const before = victim.hp;
    w.projectileHits.push({ projectileId: w.nextProjectileId++, attacker: structuredClone(gun), target: target.id, remaining: 0, damage: gun.damage, area: { x: victim.x, z: victim.z, radius: 3 } });
    step(w, 0.05);
    const dealt = before - victim.hp, today = w.balance.stats.catapult.damage * boost(w, gun) * modifier;
    assert.ok(dealt > 0 && dealt <= today * 0.25 + 1e-6, `${kind} ${dealt} of ${today}`);
    if (kind !== 'hero') near(dealt, today * 0.25, kind, 1e-6);
  }
});

test('against the Keep, ordinary buildings and Gates its damage a minute is what it was', t => {
  const lines: string[] = [];
  for (const kind of ['base', 'farm', 'barracks', 'timbergate', 'stonegate'] as const) {
    const scene = battery(30, kind), { w, gun } = scene;
    let { target } = scene;
    // A Gate is built, so that it has its entry.
    if (kind.endsWith('gate')) {
      const at = { x: target.x, z: target.z };
      target.hp = 0;
      const builder = spawn(w, 0, 'builder', { x: at.x + 8, z: at.z }, -1);
      doAction(w, 0, { type: 'build', building: 'gate', material: kind === 'timbergate' ? 'timber' : 'stone', point: at, yaw: 0 }); finishAll(w); builder.hp = 0;
      target = w.units.find(u => u.kind === kind && u.hp > 0)!;
      target.hp = target.maxHp = 1e6;
    }
    const old = w.balance.stats.catapult, today = old.damage * boost(w, gun) * ordinaryAttackModifier(w, gun, target) * 60 / old.cooldown;
    const stone = gun.damage * ordinaryAttackModifier(w, gun, target), struck = stone, now = stone * 60 / gun.cooldown;
    near(now, today, kind, today * 0.001);
    order(w, [gun], 'attack', target, target.id);
    until(w, 15, () => target.hp < target.maxHp, `${kind} struck`);
    near(target.maxHp - target.hp, struck, `${kind} one stone`, 1e-6);
    lines.push(`${kind} ${today.toFixed(0)} -> ${now.toFixed(0)}`);
  }
  t.diagnostic(`damage a minute: ${lines.join(', ')}`);
});

test('two stones at most kill a Garrison of four archers or musketeers on a Tower', t => {
  const lines: string[] = [];
  for (const tier of [1, 3]) for (const material of ['timber', 'stone'] as const) for (const kind of ['archer', 'musketeer'] as const) {
    const { w, gun, target: tower } = battery(30, `${material}tower`);
    w.players[0].tier = tier;
    const garrison = men(w, 0, kind, 4, { x: tower.x, z: tower.z + 4 });
    for (const u of garrison) doAction(w, 0, { type: 'garrison', tower: tower.id, unit: u.id });
    assert.ok(garrison.every(u => u.garrison === tower.id));
    for (const u of garrison) u.damage = 0;
    order(w, [gun], 'attack', tower, tower.id);
    const flying = new Set<number>(), full = garrison[0].maxHp;
    if (tier === 1) assert.equal(full, kind === 'archer' ? 145 : 110);
    until(w, 60, () => { for (const hit of w.projectileHits) flying.add(hit.projectileId); return garrison.some(u => u.hp < full); }, `${material} ${kind} first stone`);
    assert.ok(garrison.every(u => !gone(w, u)), `${material} ${kind}: all live through the first stone`);
    const left = garrison.map(u => u.hp.toFixed(1)).join('/');
    until(w, 60, () => { for (const hit of w.projectileHits) flying.add(hit.projectileId); return garrison.every(u => gone(w, u)); }, `${material} ${kind}`);
    assert.ok(flying.size <= 2, `${material} ${kind}: ${flying.size}`);
    lines.push(`Tier ${tier} ${material} ${kind} ${flying.size}, after one ${left} of ${full}`);
  }
  t.diagnostic(`stones: ${lines.join(', ')}`);
});

test('one Catapult takes down a timber wall piece or Tower in 80 to 100 s from its first stone, and a stone one in 220 to 260 s', t => {
  const lines: string[] = [];
  for (const [material, least, most] of [['timber', 80, 100], ['stone', 220, 260]] as const) for (const role of ['wall', 'tower'] as const) {
    const { w, gun, target } = battery(30, `${material}${role}`);
    target.hp = target.maxHp = w.balance.stats[`${material}${role}`].hp;
    order(w, [gun], 'attack', target, target.id);
    until(w, 20, () => target.hp < target.maxHp, 'the first stone');
    const seconds = until(w, 400, () => gone(w, target), `${material} ${role}`);
    lines.push(`${material} ${role} ${seconds.toFixed(1)} s`);
    assert.ok(seconds >= least && seconds <= most, `${material} ${role}: ${seconds}`);
  }
  t.diagnostic(lines.join(', '));
});

test('at a stone Gate with no Ram the shut-out wait before the Gate and are told once, and a Ram then gets them in', () => {
  for (const yaw of YAWS) {
    const w = field(), c = groundFor(w, RADIUS, yaw), pieces = ring(w, 0, c, yaw, () => 'stone');
    doAction(w, 0, { type: 'build', building: 'gate', material: 'stone', point: outside(c, yaw, 2, RADIUS / Math.SQRT2) }); finishAll(w);
    const gate = w.units.find(u => u.kind === 'stonegate')!, troops = men(w, 1, 'footman', 8, outside(c, yaw, 0, 34));
    order(w, troops, 'advance', c);
    run(w, 70);
    for (const u of troops) assert.ok(distance(u, gate) < 18 && !within(c, u), `${yaw}: waits at the Gate, ${distance(u, gate).toFixed(1)}`);
    assert.equal(told(w, 1, /cannot get through the stone gate without a Ram or a Catapult/), 1);
    assert.equal(gate.hp, gate.maxHp);
    assert.ok(pieces.every(p => p.hp === p.maxHp));
    const [ram] = men(w, 1, 'ram', 1, outside(c, yaw, 2, 36), 2);
    order(w, [...troops, ram], 'advance', c);
    until(w, 200, () => troops.every(u => within(c, u)), `${yaw} in`);
    assert.equal(told(w, 1, /cannot get/), 1);
  }
});

test('the wire carries the state and the seconds left of a Kingdom catapult only', () => {
  const { w, gun, target } = battery();
  const encoder = new SnapshotEncoder(), decoder = new SnapshotDecoder();
  const sent = () => {
    encoder.next(w);
    const body = encoder.delta(), message = body ? JSON.parse(body) : undefined;
    const world = message ? decoder.delta(message.base + 1, message.base, message.patch, message.fx) : decoder.full(JSON.parse(encoder.full(w)), 1);
    return world!.units.find(u => u.id === gun.id)!;
  };
  assert.ok(!('setUp' in sent()) && !('setUpLeft' in sent()), 'packed: neither field');
  order(w, [gun], 'attack', target, target.id);
  run(w, 2);
  let seen = sent();
  assert.equal(seen.setUp, 'setting-up'); near(seen.setUpLeft!, 6, 'left', 0.2);
  until(w, 10, () => state(gun) === 'set-up');
  seen = sent();
  assert.equal(seen.setUp, 'set-up'); assert.ok(!('setUpLeft' in seen));
  order(w, [gun], 'move', { x: gun.x, z: gun.z - 30 });
  run(w, 1);
  seen = sent();
  assert.equal(seen.setUp, 'packing-up'); near(seen.setUpLeft!, 4, 'left', 0.2);
  until(w, 10, () => state(gun) === 'packed');
  assert.ok(!('setUp' in sent()) && !('setUpLeft' in sent()));
});

test('Classic keeps its catapult: it throws at once, at soldiers too, every 7 s', () => {
  const w = lit(createWorld()), [gun] = men(w, 1, 'catapult', 1, { x: 60, z: 60 });
  assert.equal(gun.damage, w.balance.stats.catapult.damage);
  assert.equal(gun.cooldown, 7);
  assert.equal(gun.setUp, undefined);
});

test('two stones at most kill the two men of a stone wall piece, and the first leaves them alive', () => {
  for (const kind of ['archer', 'musketeer'] as const) {
    const { w, gun, target: wall } = battery(30, 'stonewall');
    const garrison = men(w, 0, kind, 2, { x: wall.x, z: wall.z + 4 });
    for (const u of garrison) doAction(w, 0, { type: 'garrison', tower: wall.id, unit: u.id });
    assert.ok(garrison.every(u => u.garrison === wall.id));
    for (const u of garrison) u.damage = 0;
    order(w, [gun], 'attack', wall, wall.id);
    const flying = new Set<number>(), full = garrison[0].maxHp;
    until(w, 60, () => { for (const hit of w.projectileHits) flying.add(hit.projectileId); return garrison.some(u => u.hp < full); }, 'first stone');
    assert.ok(garrison.every(u => !gone(w, u)));
    until(w, 60, () => { for (const hit of w.projectileHits) flying.add(hit.projectileId); return garrison.every(u => gone(w, u)); }, 'second stone');
    assert.ok(flying.size <= 2 && !gone(w, wall));
  }
});

test('a Ram alone at a stone Gate with four men above it is destroyed before the Gate is forced; with none it forces it', t => {
  const lines: string[] = [];
  for (const kind of ['archer', 'musketeer', undefined] as const) {
    const w = field(), c = groundFor(w, RADIUS, 0);
    doAction(w, 0, { type: 'buildWall', from: { x: c.x - 15, z: c.z }, to: { x: c.x + 15, z: c.z }, material: 'stone' });
    doAction(w, 0, { type: 'build', building: 'gate', material: 'stone', point: c }); finishAll(w);
    const gate = w.units.find(u => u.kind === 'stonegate')!, out = -Math.cos(gate.footprint!.yaw!);
    if (kind) for (const u of men(w, 0, kind, 4, { x: c.x, z: c.z - out * 6 })) doAction(w, 0, { type: 'garrison', tower: gate.id, unit: u.id });
    doAction(w, 0, { type: 'gate', action: 'lock', gate: gate.id });
    const [ram] = men(w, 1, 'ram', 1, { x: c.x, z: c.z + out * 25 });
    order(w, [ram], 'attack', gate, gate.id);
    const seconds = until(w, 300, () => ram.hp <= 0 || !!gate.forced, 'an end');
    assert.equal(!!gate.forced, !kind, `${kind}`);
    assert.equal(ram.hp > 0, !kind);
    lines.push(`${kind ?? 'none'} ${seconds.toFixed(1)} s, ram ${Math.max(0, ram.hp).toFixed(0)}, gate ${gate.hp.toFixed(0)}`);
  }
  t.diagnostic(lines.join('; '));
});
