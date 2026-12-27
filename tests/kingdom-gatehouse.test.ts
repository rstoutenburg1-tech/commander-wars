import assert from 'node:assert/strict';
import test from 'node:test';
import { lit } from './fixtures/lit';
import { damageUnit } from '../src/game/combat';
import {
  actionRefusal, applyAction, bodyFits, boxDistance, createWorld, defaultSettings, distance, home, placeUnit, spawn, step,
  type GameAction, type Point, type Unit, type World,
} from '../src/game/core';
import { buildingBox, stationHeight, wallRefusal } from '../src/game/kingdom';
import type { Kind } from '../src/game/units';
import { seatSnapshot } from '../src/network/seat-snapshot';

// Kingdom mode (ADR 0016): archers and musketeers on a gatehouse, by the rules of a Tower.

const run = (w: World, seconds: number, each?: () => void) => { for (let i = 0; i < Math.round(seconds / 0.05); i++) { step(w, 0.05); each?.(); } };
const doAction = (w: World, action: GameAction, seat = 0) => assert.equal(applyAction(w, seat, action), true, `${action.type}: ${actionRefusal(w, seat, action)?.reason}`);
const finishAll = (w: World) => { for (const u of w.units) if (u.build) { delete u.build; u.hp = u.maxHp; } };
/** A Gate in a stone wall on open ground, turned by `yaw`; `at(across, out)` is a point along the line and out from it on the inner side. */
function scene(yaw = 0, finished = true) {
  const w = lit(createWorld({ ...defaultSettings(), mode: 'kingdom' }));
  for (const p of w.players) { p.gold = p.wood = p.ore = 1e6; p.tier = 3; }
  for (const u of w.units) if (u.kind === 'hero') { u.hp = 0; w.players[u.team].respawn = 0; }
  const line = (c: Point, out: number) => [-15, 15].map(s => ({ x: c.x + s * Math.cos(yaw) + out * Math.sin(yaw), z: c.z - s * Math.sin(yaw) + out * Math.cos(yaw) }));
  let c: Point | undefined;
  for (let r = 0; r < 220 && !c; r += 4) for (let i = 0; i < 24 && !c; i++) {
    const p = { x: 60 + r * Math.cos(i / 24 * Math.PI * 2), z: 60 + r * Math.sin(i / 24 * Math.PI * 2) };
    if ([-30, -20, -10, 0, 10, 20, 30].every(out => { const [a, b] = line(p, out); return !wallRefusal(w, 0, a, b); })) c = p;
  }
  assert.ok(c, 'open ground');
  const [from, to] = line(c, 0);
  doAction(w, { type: 'buildWall', from, to, material: 'stone' });
  doAction(w, { type: 'build', building: 'gate', material: 'stone', point: c });
  if (finished) finishAll(w);
  const gate = w.units.find(u => u.kind === 'stonegate')!, turn = gate.footprint!.yaw!, inward = { x: Math.sin(turn), z: Math.cos(turn) };
  const at = (across: number, out: number) => ({ x: gate.x + across * Math.cos(turn) + out * inward.x, z: gate.z - across * Math.sin(turn) + out * inward.z });
  const toHome = home(w, 0).base;
  assert.ok((toHome.x - gate.x) * inward.x + (toHome.z - gate.z) * inward.z > 0, 'the inner side is toward home');
  return { w, gate, at };
}
function put(w: World, team: number, kind: Kind, p: Point, regiment = 1) { const u = spawn(w, team, kind, p, regiment); placeUnit(w, u, p); u.goal = { x: u.x, z: u.z }; return u; }
const enter = (gate: Unit, u: Unit): GameAction => ({ type: 'garrison', unit: u.id, tower: gate.id });
const on = (w: World, gate: Unit) => w.units.filter(u => u.garrison === gate.id);

test('four go up on a gatehouse, each to a place of his own on the deck over the passage, and come down on the inner side clear of it', () => {
  for (const yaw of [0, 0.5, 2.2]) {
    const { w, gate, at } = scene(yaw), men = [-4, -2, 0, 2, 4].map((x, i) => put(w, 0, i % 2 ? 'musketeer' : 'archer', at(x, 9)));
    for (const u of men.slice(0, 4)) doAction(w, enter(gate, u));
    assert.equal(actionRefusal(w, 0, enter(gate, men[4]))?.reason, 'tower-full');
    assert.equal(actionRefusal(w, 0, enter(gate, men[4]))?.message, 'The gatehouse is full');
    run(w, 1);
    const up = on(w, gate), box = buildingBox(w, gate)!;
    assert.equal(up.length, w.balance.kingdom.towers.capacity);
    for (const u of up) {
      assert.ok(boxDistance(u, box) === 0 && distance(u, gate) <= 1.7, 'on the deck');
      assert.ok(up.every(o => o === u || distance(o, u) >= 1.05), 'room for his body');
      assert.equal(stationHeight(w, u), 4.5);
    }
    assert.equal(w.gates[0].garrison.length, 0, 'the Gate has no list of its own');
    doAction(w, { type: 'dismount', unit: men[0].id });
    assert.equal(men[0].garrison, undefined);
    assert.ok(bodyFits(men[0], 0.5, w.map, w.structures, w.units) && distance(men[0], gate) < 6);
    const inner = (men[0].x - gate.x) * Math.sin(box.yaw) + (men[0].z - gate.z) * Math.cos(box.yaw);
    assert.ok(inner > 3, `inside, ${inner}`);
    put(w, 1, 'footman', at(0, -30));
    run(w, 3);
    assert.equal(w.gates[0].open, false, 'he does not hold it open');
    doAction(w, enter(gate, men[4]));
    assert.equal(on(w, gate).length, 4, 'his place is free again');
    assert.equal(new Set(on(w, gate).map(u => `${u.x.toFixed(2)},${u.z.toFixed(2)}`)).size, 4);
  }
});

test('sent from afar, from either side, they walk to the gatehouse and go up; two of six wait and the Gate shuts', () => {
  for (const side of [1, -1]) {
    const { w, gate, at } = scene(0.5), men = [0, 1, 2, 3, 4, 5].map(i => put(w, 0, 'archer', at(-4 + i * 1.6, side * 27)));
    for (const u of men) doAction(w, enter(gate, u));
    assert.equal(on(w, gate).length, 0);
    run(w, 25);
    assert.equal(on(w, gate).length, 4, `side ${side}`);
    for (const u of men.filter(u => u.garrison === undefined)) assert.ok(u.boarding === undefined && u.order === 'hold' && distance(u, gate) < 18);
    assert.equal(w.players[0].notices!.filter(n => n === 'The gatehouse is full.').length, 1);
  }
});

test('from a gatehouse they shoot farther and harder, over the wall and the shut Gate, and can be shot at from the ground', () => {
  const { w, gate, at } = scene(), man = put(w, 0, 'archer', at(0, 6));
  doAction(w, { type: 'gate', action: 'lock', gate: gate.id });
  doAction(w, enter(gate, man));
  const foe = put(w, 1, 'footman', at(6, -(man.range + 3)));
  foe.hp = foe.maxHp = 1e5; foe.damage = 0; foe.speed = 0;
  let harder = false;
  run(w, 4, () => { for (const hit of w.projectileHits) harder ||= hit.damage > man.damage; });
  assert.ok(foe.hp < foe.maxHp && harder);
  const shot = w.effects.find(e => e.source === man.id && e.to);
  if (shot) assert.equal(shot.height, 4.5);
  const archer = put(w, 1, 'archer', at(-3, -7));
  archer.hp = archer.maxHp = 1e5;
  run(w, 5);
  assert.ok(man.hp < man.maxHp, 'shot at from the ground');
});

test('when the gatehouse falls or is demolished its men stand on the ground inside, unhurt', () => {
  for (const how of ['falls', 'demolished'] as const) {
    const { w, gate, at } = scene(), men = [0, 1, 2, 3].map(i => put(w, 0, 'archer', at(-3 + i * 2, 6))), ram = put(w, 1, 'ram', at(0, -8));
    for (const u of men) doAction(w, enter(gate, u));
    if (how === 'falls') damageUnit(w, gate, ram, 1e6); else doAction(w, { type: 'demolish', id: gate.id });
    for (const u of men) assert.ok(u.hp === u.maxHp && u.garrison === undefined && bodyFits(u, 0.5, w.map, w.structures, w.units) && (u.x - gate.x) * Math.sin(gate.facing) + (u.z - gate.z) * Math.cos(gate.facing) > 0, how);
    run(w, 0.5);
    assert.ok(!w.units.includes(gate) && !w.gates.length && men.every(u => u.garrison === undefined));
  }
});

test('every refusal says why: a wall piece, an unfinished gatehouse, the wrong troops, somebody else\'s', () => {
  const { w, gate, at } = scene(0, false), archer = put(w, 0, 'archer', at(0, 6)), knight = put(w, 0, 'knight', at(4, 6)), wall = w.units.find(u => u.kind === 'stonewall')!;
  const why = (building: Unit, u: Unit, seat = 0) => { const action = enter(building, u), found = actionRefusal(w, seat, action); assert.equal(applyAction(w, seat, action), found === null); return found && [found.reason, found.message]; };
  assert.deepEqual(why(gate, archer), ['unfinished', 'The gatehouse is not finished']);
  finishAll(w);
  assert.deepEqual(why(wall, archer), ['no-place', 'Nobody can stand on a wall: men go on a Tower or a gatehouse']);
  assert.deepEqual(why(gate, knight), ['cannot-garrison', 'Only archers and musketeers man a gatehouse']);
  assert.equal(why(gate, archer, 1)?.[0], 'not-yours');
  assert.equal(why(gate, put(w, 1, 'archer', at(0, -20)), 1)?.[0], 'not-yours');
  assert.equal(why(gate, archer), null);
  assert.equal(why(gate, archer)?.[0], 'garrisoned');
});

test('the wire says who stands on which gatehouse and where, to the owner and to an enemy who sees it', () => {
  const { w, gate, at } = scene(), man = put(w, 0, 'archer', at(0, 6));
  doAction(w, enter(gate, man));
  run(w, 0.1);
  for (const seat of [0, 1]) {
    const units = seatSnapshot(w, seat).units, sent = units.find(u => u.id === man.id)!;
    assert.ok(sent && units.some(u => u.id === gate.id), `seat ${seat}`);
    assert.equal(sent.garrison, gate.id);
    assert.ok(distance(sent, man) < 0.01);
  }
});
