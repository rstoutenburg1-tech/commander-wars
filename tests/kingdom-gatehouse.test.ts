import assert from 'node:assert/strict';
import test from 'node:test';
import { lit } from './fixtures/lit';
import { strikeNear } from '../src/game/behaviour';
import { damageUnit } from '../src/game/combat';
import {
  actionRefusal, applyAction, bodyFits, boxDistance, cardSlot, createWorld, defaultSettings, distance, home, placeUnit, spawn, step,
  type GameAction, type Point, type Unit, type World,
} from '../src/game/core';
import { buildingBox, blowStopped, defenceRepairPrice, pictureOf, stationHeight, stepSight, wallRefusal } from '../src/game/kingdom';
import { blockingGate } from '../src/game/structures';
import { SnapshotDecoder, SnapshotEncoder } from '../src/network/delta';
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

test('when the gatehouse is demolished, or its seat is out, its men stand on the ground inside, unhurt, and it goes', () => {
  for (const forced of [false, true]) {
    const { w, gate, at } = scene(), men = [0, 1, 2, 3].map(i => put(w, 0, 'archer', at(-3 + i * 2, 6))), ram = put(w, 1, 'ram', at(0, -30));
    for (const u of men) doAction(w, enter(gate, u));
    if (forced) damageUnit(w, gate, ram, 1e6);
    doAction(w, { type: 'demolish', id: gate.id });
    for (const u of men) assert.ok(u.hp === u.maxHp && u.garrison === undefined && bodyFits(u, 0.5, w.map, w.structures, w.units) && (u.x - gate.x) * Math.sin(gate.facing) + (u.z - gate.z) * Math.cos(gate.facing) > 0, `forced ${forced}`);
    run(w, 0.5);
    assert.ok(!w.units.includes(gate) && !w.gates.length && men.every(u => u.garrison === undefined));
  }
  const { w, gate, at } = scene();
  damageUnit(w, gate, put(w, 1, 'ram', at(0, -30)), 1e6);
  w.units.find(u => u.team === 0 && u.kind === 'base')!.hp = 0;
  run(w, 0.1);
  assert.ok(w.players[0].eliminated && !w.units.includes(gate) && !w.gates.length);
});

/** The gate broken by an enemy Ram that is then taken off the field. */
function force(w: World, gate: Unit, at: (across: number, out: number) => Point) {
  const ram = put(w, 1, 'ram', at(0, -30));
  damageUnit(w, gate, ram, 1e6);
  w.units.splice(w.units.indexOf(ram), 1);
}

test('a Gate at no health is forced open: it stays, open to all, takes no more damage, pays no plunder and keeps its Garrison', () => {
  const { w, gate, at } = scene(), man = put(w, 0, 'archer', at(0, 6)), ram = put(w, 1, 'ram', at(0, -30));
  doAction(w, { type: 'gate', action: 'lock', gate: gate.id });
  doAction(w, enter(gate, man));
  const shut = () => [!!blockingGate(w, at(0, -3), at(0, 3)), blowStopped(w, at(0, -3), put(w, 0, 'footman', at(0, 3)))];
  assert.deepEqual(shut(), [true, true]);
  const xp = w.players[1].xp, stock = () => w.players.slice(0, 2).map(p => [p.gold, p.wood, p.ore]), before = stock();
  damageUnit(w, gate, ram, 1e6);
  w.units.splice(w.units.indexOf(ram), 1);
  assert.ok(w.units.includes(gate) && gate.forced && gate.hp === 1);
  assert.equal(w.gates[0].open, true);
  assert.equal(w.gates[0].mode, 'locked', 'the setting is kept');
  assert.deepEqual(stock(), before);
  assert.equal(w.players[1].xp, xp + w.balance.stats.stonegate.xp);
  assert.equal(man.garrison, gate.id);
  run(w, 0.5);
  assert.ok(w.units.includes(gate) && gate.forced && w.gates[0].open && man.garrison === gate.id);
  assert.deepEqual(shut(), [false, false], 'an enemy walks and strikes through');
  damageUnit(w, gate, put(w, 1, 'ram', at(0, -30)), 1e6);
  assert.ok(gate.hp === 1 && w.units.includes(gate));
  for (const action of ['lock', 'holdOpen', 'auto'] as const) {
    const order: GameAction = { type: 'gate', action, gate: gate.id };
    assert.deepEqual(actionRefusal(w, 0, order), { reason: 'forced-open', message: 'The Gate is forced open: Builders must repair its doors first' });
    assert.equal(applyAction(w, 0, order), false);
  }
  assert.equal(w.gates[0].mode, 'locked');
  // Men still go up and come down.
  const second = put(w, 0, 'archer', at(3, 6));
  doAction(w, enter(gate, second));
  assert.equal(second.garrison, gate.id);
  doAction(w, { type: 'dismount', unit: second.id });
  assert.equal(second.garrison, undefined);
  // The Garrison still shoots from up there.
  const foe = put(w, 1, 'footman', at(5, -10));
  foe.hp = foe.maxHp = 1e5; foe.damage = 0; foe.speed = 0;
  run(w, 4);
  assert.ok(foe.hp < foe.maxHp);
});

test('nobody takes a forced Gate as a target unasked, and an Attack on it is refused', () => {
  const { w, gate, at } = scene(), rams = put(w, 1, 'ram', at(0, -10)), footman = put(w, 1, 'footman', at(3, -5), 2), hero = w.units.find(u => u.kind === 'hero' && u.team === 0)!;
  const attack = (u: Unit): GameAction => ({ type: 'order', ids: [u.id], order: 'attack', target: gate.id, point: { x: gate.x, z: gate.z } });
  assert.ok(hero);
  doAction(w, attack(rams), 1);
  run(w, 0.2);
  assert.equal(rams.target, gate.id);
  damageUnit(w, gate, rams, 1e6);
  assert.equal(rams.target, undefined, 'the order on it is over');
  run(w, 3);
  for (const u of [rams, footman]) assert.ok(u.target !== gate.id && u.autoTarget !== gate.id);
  for (const u of [rams, footman]) assert.deepEqual(actionRefusal(w, 1, attack(u)), { reason: 'forced-open', message: 'That Gate is already forced open' });
  assert.equal(applyAction(w, 1, attack(footman)), false);
});

test('a Catapult kills the Garrison of a forced Gate, as before, and the Gate takes nothing', () => {
  const { w, gate, at } = scene(), men = [0, 1, 2, 3].map(i => put(w, 0, 'archer', at(-3 + i * 2, 6)));
  for (const u of men) { doAction(w, enter(gate, u)); u.damage = 0; }
  force(w, gate, at);
  const catapult = put(w, 1, 'catapult', at(0, -30));
  catapult.hp = catapult.maxHp = 1e6;
  run(w, 60);
  assert.ok(men.some(u => u.hp < u.maxHp), 'a man is hit');
  assert.ok(w.units.includes(gate) && gate.forced && gate.hp === 1);
});

test('Builders repair a forced Gate at the ordinary price; it stays open until the work is done, then shuts and obeys its setting', () => {
  for (const [action, mode] of [['lock', 'locked'], ['auto', 'auto'], ['holdOpen', 'heldOpen']] as const) {
    const { w, gate, at } = scene(), builder = w.units.find(u => u.team === 0 && u.kind === 'builder')!;
    doAction(w, { type: 'gate', action, gate: gate.id });
    force(w, gate, at);
    run(w, w.balance.kingdom.work.repairQuiet + 0.1);
    placeUnit(w, builder, at(0, 3));
    const stock = () => { const p = w.players[0]; return { gold: p.gold, wood: p.wood, ore: p.ore }; }, before = stock();
    const full = defenceRepairPrice(w, gate)!;
    doAction(w, { type: 'work', ids: [builder.id], target: gate.id });
    run(w, 3);
    assert.ok(gate.hp > 1 && gate.hp < gate.maxHp, 'under repair');
    assert.ok(gate.forced && w.gates[0].open && blockingGate(w, at(0, -3), at(0, 3)) === undefined, 'open meanwhile');
    for (let t = 0; t < 400 && gate.hp < gate.maxHp; t++) run(w, 1);
    run(w, 0.1);
    assert.ok(gate.hp === gate.maxHp && !gate.forced, 'whole');
    for (const resource of ['gold', 'wood', 'ore'] as const) assert.ok(Math.abs(before[resource] - stock()[resource] - full[resource] * (gate.maxHp - 1) / gate.maxHp) < 0.5, resource);
    assert.equal(w.gates[0].mode, mode);
    put(w, 1, 'footman', at(0, -30)).speed = 0;
    placeUnit(w, builder, at(0, 25)); builder.goal = { x: builder.x, z: builder.z };
    run(w, 0.5);
    assert.equal(w.gates[0].open, mode === 'heldOpen', mode);
    assert.equal(blockingGate(w, at(0, -3), at(0, 3)) === undefined, mode === 'heldOpen', mode);
    doAction(w, { type: 'gate', action: 'lock', gate: gate.id });
  }
});

test('a Gate still being built has no doors to force: it is removed; a classic Gate falls as before', () => {
  const { w, gate, at } = scene(0, false);
  damageUnit(w, gate, put(w, 1, 'ram', at(0, -10)), 1e6);
  run(w, 0.1);
  assert.ok(!w.units.includes(gate) && !w.gates.length && !gate.forced);
  const classic = createWorld(), old = classic.units.find(u => u.kind === 'gate' && u.team === 1)!;
  damageUnit(classic, old, classic.units.find(u => u.kind === 'hero' && u.team === 0)!, 1e9);
  assert.ok(old.hp <= 0 && !old.forced);
});

test('a seat that has seen a Gate forced remembers it so under the fog; one that last saw it whole remembers it whole', () => {
  for (const seenForced of [true, false]) {
    const balance = createWorld({ ...defaultSettings(), mode: 'kingdom' }).balance;
    const { w, gate, at } = scene();
    w.balance = balance;
    const scout = put(w, 1, 'footman', at(0, -12)), far = { x: gate.x > 0 ? gate.x - 200 : gate.x + 200, z: gate.z };
    const look = () => { w.step = (w.step ?? 0) + 1; w.time += 0.05; stepSight(w); };
    const held = () => pictureOf(w, 1).units.find(u => u.id === gate.id)!;
    look();
    if (seenForced) { damageUnit(w, gate, scout, 1e6); if (!gate.forced) force(w, gate, at); look(); assert.equal(held().forced, true); }
    scout.x = far.x; scout.z = far.z;
    w.time += 60; look();
    if (!seenForced) { force(w, gate, at); w.units.find(u => u.id === gate.id)!.x += 0; w.time += 60; look(); }
    assert.equal(held().remembered, true, 'out of sight');
    assert.equal(!!held().forced, seenForced, `seen forced ${seenForced}`);
    assert.equal(seatSnapshot(w, 1).units.find(u => u.id === gate.id)!.forced, seenForced ? true : undefined);
    const attack: GameAction = { type: 'order', ids: [scout.id], order: 'attack', target: gate.id, point: { x: gate.x, z: gate.z } };
    assert.equal(actionRefusal(w, 1, attack)?.reason === 'forced-open', seenForced);
  }
});

test('the wire marks a forced Gate to its owner and to an enemy who sees it, and drops the mark when it is whole', () => {
  const { w, gate, at } = scene(), encoder = new SnapshotEncoder(), decoder = new SnapshotDecoder();
  encoder.next(w);
  decoder.full(JSON.parse(encoder.full(w)), encoder.seq);
  const send = () => { run(w, 0.05); encoder.next(w); const d = JSON.parse(encoder.delta()!); assert.ok(decoder.delta(encoder.seq, d.base, d.patch, d.fx)); return decoder.world!.units.find(u => u.id === gate.id)!; };
  assert.ok(!('forced' in seatSnapshot(w, 0).units.find(u => u.id === gate.id)!));
  force(w, gate, at);
  for (const seat of [0, 1]) assert.equal(seatSnapshot(w, seat).units.find(u => u.id === gate.id)!.forced, true, `seat ${seat}`);
  assert.equal(send().forced, true);
  delete gate.forced; gate.hp = gate.maxHp;
  assert.ok(!('forced' in send()));
  for (const seat of [0, 1]) assert.ok(!('forced' in seatSnapshot(w, seat).units.find(u => u.id === gate.id)!));
});

test('every refusal says why: a wall piece, an unfinished gatehouse, the wrong troops, somebody else\'s', () => {
  const { w, gate, at } = scene(0, false), archer = put(w, 0, 'archer', at(0, 6)), knight = put(w, 0, 'knight', at(4, 6)), wall = w.units.find(u => u.kind === 'stonewall')!;
  const why = (building: Unit, u: Unit, seat = 0) => { const action = enter(building, u), found = actionRefusal(w, seat, action); assert.equal(applyAction(w, seat, action), found === null); return found && [found.reason, found.message]; };
  assert.deepEqual(why(gate, archer), ['unfinished', 'The gatehouse is not finished']);
  finishAll(w);
  wall.kind = 'timberwall';
  assert.deepEqual(why(wall, archer), ['no-place', 'Nobody can stand on a timber wall: men go on a stone wall, a Tower or a gatehouse']);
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

/** A stretch of stone wall on the ground of `scene`, clear of its Gate: its longest piece. */
function walled() {
  const s = scene(), piece = s.w.units.filter(u => u.kind === 'stonewall').sort((a, b) => b.footprint!.halfWidth - a.footprint!.halfWidth || a.id - b.id)[0];
  const across = (piece.x - s.gate.x) * Math.cos(s.gate.footprint!.yaw!) - (piece.z - s.gate.z) * Math.sin(s.gate.footprint!.yaw!);
  const inner = (u: Unit) => (u.x - piece.x) * Math.sin(s.gate.footprint!.yaw!) + (u.z - piece.z) * Math.cos(s.gate.footprint!.yaw!);
  return { ...s, piece, across, inner };
}

test('a stone wall piece takes two archers or musketeers along its top; the wire says which piece and where', () => {
  const { w, gate, at, piece, across } = walled(), men = [0, 1, 2].map(i => put(w, 0, i % 2 ? 'musketeer' : 'archer', at(across + i * 1.6, 6)));
  for (const u of men.slice(0, 2)) doAction(w, enter(piece, u));
  assert.deepEqual(actionRefusal(w, 0, enter(piece, men[2])), { reason: 'tower-full', message: 'The wall is full' });
  run(w, 0.5);
  const up = on(w, piece), box = buildingBox(w, piece)!;
  assert.equal(up.length, 2);
  assert.ok(distance(up[0], up[1]) >= 1.05);
  for (const u of up) assert.ok(boxDistance(u, box) === 0 && stationHeight(w, u) === 4.5);
  for (const seat of [0, 1]) {
    const sent = seatSnapshot(w, seat).units.find(u => u.id === up[0].id);
    if (sent) assert.ok(sent.garrison === piece.id && distance(sent, up[0]) < 0.01);
    else assert.equal(seat, 1);
  }
  assert.ok(gate.hp > 0);
});

test('men sent from the far side of a wall or from afar go up on it; no blow on foot reaches them', () => {
  const { w, at, piece, across } = walled(), man = put(w, 0, 'archer', at(across, 27));
  doAction(w, enter(piece, man));
  assert.equal(man.garrison, undefined);
  run(w, 20);
  assert.equal(man.garrison, piece.id);
  const hero = put(w, 1, 'hero', at(across, -2), -1);
  for (const foe of [hero, put(w, 1, 'footman', at(across, -2)), put(w, 1, 'knight', at(across + 2, -2)), put(w, 1, 'ram', at(across - 3, -5))]) damageUnit(w, man, foe, 1e6);
  assert.equal(man.hp, man.maxHp);
  damageUnit(w, man, put(w, 1, 'archer', at(across, -8)), 100);
  assert.ok(Math.abs(man.maxHp - man.hp - 100 * (1 - w.balance.kingdom.garrison.cover)) < 1e-9);
});

test('men on a wall piece that is destroyed, demolished or replaced by a Gate stand unhurt on the inner side', () => {
  for (const how of ['destroyed', 'demolished', 'gate'] as const) {
    const { w, at, piece, across, inner } = walled(), men = [0, 1].map(i => put(w, 0, 'archer', at(across + i * 2, 6)));
    for (const u of men) doAction(w, enter(piece, u));
    if (how === 'destroyed') damageUnit(w, piece, put(w, 1, 'catapult', at(across, -30)), 1e9);
    else if (how === 'demolished') doAction(w, { type: 'demolish', id: piece.id });
    else doAction(w, { type: 'build', building: 'gate', material: 'stone', point: { x: piece.x, z: piece.z } });
    run(w, 0.2);
    for (const u of men) {
      const still = u.garrison !== undefined;
      if (how === 'gate' && still) { const left = w.units.find(b => b.id === u.garrison)!; assert.ok(boxDistance(u, buildingBox(w, left)!) < 0.5, 'on what is left of the piece'); continue; }
      assert.ok(!still && u.hp === u.maxHp && bodyFits(u, 0.5, w.map, w.structures, w.units) && inner(u) > 0, `${how} ${inner(u)}`);
    }
    if (how !== 'gate') assert.ok(!w.units.includes(piece));
  }
});

test('the card says Man the wall with a stone wall standing, and a stone piece lets its men out', () => {
  const { w, at, piece, across } = walled(), man = put(w, 0, 'archer', at(across, 6));
  const ctx = (id: number) => ({ ids: new Set([id]) });
  const manSlot = () => cardSlot(w, 0, ctx(man.id), 'man')!;
  assert.equal(manSlot().label, 'Man the wall');
  const letOut = () => cardSlot(w, 0, ctx(piece.id), 'letOut')!;
  assert.ok(letOut().reason);
  doAction(w, enter(piece, man));
  assert.ok(!letOut().reason);
  doAction(w, { type: 'dismount', unit: man.id });
  for (const u of w.units) if (u.kind === 'stonewall') u.kind = 'timberwall';
  assert.equal(manSlot().label, 'Man the Tower');
});

test('an Attack on a Gate remembered as whole ends when it is seen to be forced', () => {
  const balance = createWorld({ ...defaultSettings(), mode: 'kingdom' }).balance;
  const { w, gate, at } = scene();
  w.balance = balance;
  const scout = put(w, 1, 'ram', at(0, -12)), far = { x: gate.x > 0 ? gate.x - 200 : gate.x + 200, z: gate.z };
  const look = () => { w.step = (w.step ?? 0) + 1; w.time += 0.05; stepSight(w); };
  w.players[1].controller = 'human';
  look();
  placeUnit(w, scout, far); scout.goal = { ...far };
  w.time += 60; look();
  force(w, gate, at);
  doAction(w, { type: 'order', ids: [scout.id], order: 'attack', target: gate.id, point: { x: gate.x, z: gate.z } }, 1);
  run(w, 0.1);
  assert.equal(scout.target, gate.id, 'not yet seen');
  placeUnit(w, scout, at(0, -10));
  run(w, 0.2);
  assert.ok(scout.target === undefined && scout.autoTarget !== gate.id);
  assert.ok(w.regiments.every(r => r.team !== 1 || r.target !== gate.id));
});

test('a forced Gate is nothing to strike when a Regiment regroups', () => {
  const { w, gate, at } = scene(), troop = put(w, 1, 'footman', at(0, -6), 1), r = w.regiments.find(r => r.team === 1 && r.index === 1)!;
  const view = { troops: [troop] } as unknown as Parameters<typeof strikeNear>[2];
  assert.equal(strikeNear(w, r, view), 1);
  force(w, gate, at);
  for (const u of w.units) if (u.team === 0 && u.id !== gate.id && u.kind.endsWith('wall')) u.hp = 0;
  w.time += 1;
  assert.equal(strikeNear(w, r, view), 0);
});
