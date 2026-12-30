import assert from 'node:assert/strict';
import test from 'node:test';
import { lit } from './fixtures/lit';
import {
  actionRefusal, applyAction, cardActions, cardSlot, createWorld, defaultSettings, distance, placeUnit, spawn, step,
  type CardContext, type GameAction, type Point, type Unit, type World,
} from '../src/game/core';
import { stepSight, wallRefusal } from '../src/game/kingdom';
import { SnapshotDecoder, SnapshotEncoder } from '../src/network/delta';
import { seatSnapshot } from '../src/network/seat-snapshot';
import type { Kind } from '../src/game/units';

// Kingdom mode (ADR 0016, "Powder keg"). Seat 0 owns the Gate, seat 1 attacks it.

const run = (w: World, seconds: number, each?: () => void) => { for (let i = 0; i < Math.round(seconds / 0.05); i++) { step(w, 0.05); each?.(); } };
const until = (w: World, done: () => boolean, limit = 90) => { let t = 0; for (; t < limit && !done(); t += 0.05) step(w, 0.05); assert.ok(done(), `not within ${limit} s`); return t; };
const doAction = (w: World, action: GameAction, seat = 1) => assert.equal(applyAction(w, seat, action), true, `${action.type}: ${actionRefusal(w, seat, action)?.reason}`);
const reason = (w: World, action: GameAction, seat = 1) => actionRefusal(w, seat, action)?.reason;
function put(w: World, team: number, kind: Kind, p: Point, regiment = 1) { const u = spawn(w, team, kind, p, regiment); placeUnit(w, u, p); u.goal = { x: u.x, z: u.z }; return u; }

/** A locked Gate of seat 0 on open ground, and a finished Gunsmith of seat 1 outside it; `at(across, out)` is along the Gate's line and out from it on the attacker's side. */
function scene(material: 'timber' | 'stone' = 'timber', finished = true) {
  const w = lit(createWorld({ ...defaultSettings(), mode: 'kingdom' }));
  for (const p of w.players) { p.gold = p.wood = p.ore = 1e6; p.tier = p.id === 1 ? 1 : 3; p.controller = 'human'; }
  for (const u of w.units) if (u.kind === 'hero') { u.hp = 0; w.players[u.team].respawn = 0; }
  const line = (c: Point, out: number) => [-15, 15].map(s => ({ x: c.x + s, z: c.z + out }));
  let c: Point | undefined;
  for (let r = 0; r < 220 && !c; r += 4) for (let i = 0; i < 24 && !c; i++) {
    const p = { x: 60 + r * Math.cos(i / 24 * Math.PI * 2), z: 60 + r * Math.sin(i / 24 * Math.PI * 2) };
    if ([-40, -30, -20, -10, 0, 10, 20].every(out => { const [a, b] = line(p, out); return !wallRefusal(w, 0, a, b); })) c = p;
  }
  assert.ok(c, 'open ground');
  const [from, to] = line(c, 0);
  doAction(w, { type: 'buildWall', from, to, material }, 0);
  doAction(w, { type: 'build', building: 'gate', material, point: c }, 0);
  for (const u of w.units) if (u.build && (finished || u.kind !== `${material}gate`)) { delete u.build; u.hp = u.maxHp; }
  const gate = w.units.find(u => u.kind === `${material}gate`)!;
  const at = (across: number, out: number) => ({ x: gate.x + across, z: gate.z - out });
  w.gates.find(g => g.id === gate.id)!.mode = 'locked';
  const smith = spawn(w, 1, 'gunsmith' as Kind, at(25, 35), -1);
  step(w, 0.05);
  return { w, gate, smith, at };
}
const men = (w: World, kind: Kind, at: (across: number, out: number) => Point, n: number, regiment = 1, out = 30) =>
  Array.from({ length: n }, (_, i) => put(w, 1, kind, at(-4 + (i % 6) * 1.6, out + Math.floor(i / 6) * 1.6), regiment));
const buy = (smith: Unit, u: Unit): GameAction => ({ type: 'buyKeg', building: smith.id, unit: u.id });
const blow = (gate: Unit, regiment = 1): GameAction => ({ type: 'blowGate', regiment, gate: gate.id });
const carrierOf = (w: World, regiment = 1) => w.units.find(u => u.team === 1 && u.regiment === regiment && u.hp > 0 && u.keg);
/** Hands a Regiment its keg without the walk to the Gunsmith. */
function armed(w: World, u: Unit) { u.keg = 'carried'; return u; }

test('the price is taken at once, one man walks to the Gunsmith, and until he is there the Regiment has no keg', () => {
  const { w, gate, smith, at } = scene(), squad = men(w, 'footman', at, 3);
  const before = { ...w.players[1] };
  doAction(w, buy(smith, squad[0]));
  const { price } = w.balance.kingdom.keg;
  assert.deepEqual([before.gold - w.players[1].gold, before.wood - w.players[1].wood, before.ore - w.players[1].ore], [price.gold, price.wood, price.ore]);
  assert.equal(squad.filter(u => u.keg === 'fetching').length, 1);
  assert.equal(reason(w, buy(smith, squad[1])), 'has-keg');
  assert.equal(reason(w, blow(gate)), 'no-keg');
  assert.equal(actionRefusal(w, 1, blow(gate))!.message, 'The Powder keg has not been fetched from the Gunsmith yet');
  const fetcher = carrierOf(w)!;
  until(w, () => fetcher.keg === 'carried');
  assert.ok(distance(fetcher, smith) < 14, 'he picked it up at the Gunsmith');
  assert.equal(fetcher.tactical, false, 'and is one of his Regiment again');
});

test('an order to his Regiment does not call a man off his way to the keg', () => {
  const { w, smith, at } = scene(), squad = men(w, 'footman', at, 3);
  doAction(w, buy(smith, squad[0]));
  const fetcher = carrierOf(w)!;
  run(w, 1);
  doAction(w, { type: 'order', order: 'move', ids: [], regiments: [1], point: at(-20, 30) });
  until(w, () => fetcher.keg === 'carried');
});

test('a fetch is paid back when no Gunsmith is left', () => {
  const { w, smith, at } = scene(), squad = men(w, 'footman', at, 2), ore = w.players[1].ore;
  doAction(w, buy(smith, squad[0]));
  w.units.splice(w.units.indexOf(smith), 1);
  run(w, 0.1);
  assert.equal(w.players[1].ore, ore);
  assert.ok(!carrierOf(w));
});

test('refusals carry reasons', () => {
  const { w, gate, smith, at } = scene(), squad = men(w, 'footman', at, 1), rider = put(w, 1, 'knight', at(8, 30), 3), engine = put(w, 1, 'catapult', at(12, 30), 4);
  assert.equal(reason(w, { type: 'buyKeg', building: gate.id, unit: squad[0].id }), 'no-gunsmith');
  assert.equal(reason(w, buy(smith, rider)), 'no-foot-troops');
  assert.equal(reason(w, buy(smith, engine)), 'no-foot-troops');
  smith.build = { done: 0, need: 10, paid: { gold: 0, wood: 0, ore: 0 } };
  assert.equal(reason(w, buy(smith, squad[0])), 'no-gunsmith');
  delete smith.build;
  w.players[1].ore = 0;
  assert.equal(reason(w, buy(smith, squad[0])), 'cost');
  assert.equal(applyAction(w, 1, buy(smith, squad[0])), false);
  assert.equal(reason(w, blow(gate)), 'no-keg');
  armed(w, squad[0]);
  assert.equal(reason(w, { type: 'blowGate', regiment: 1, gate: 999999 }), 'not-seen');
  assert.equal(reason(w, { type: 'blowGate', regiment: 1, gate: smith.id }), 'not-a-gate');
  assert.equal(reason(w, { type: 'blowGate', regiment: 1, gate: w.units.find(u => u.team === 0 && u.kind === 'timberwall')!.id }), 'not-a-gate');
  assert.equal(reason(w, blow(gate)), undefined);
  gate.forced = true;
  assert.equal(reason(w, blow(gate)), 'forced-open');
});

test('a Gate the seat has never seen is not named', () => {
  const { w, gate, at } = scene(), squad = men(w, 'footman', at, 1);
  armed(w, squad[0]);
  const balance = structuredClone(w.balance);
  for (const kind of Object.keys(balance.kingdom.sight.radius)) (balance.kingdom.sight.radius as Record<string, number>)[kind] = 1;
  w.balance = balance;
  delete w.fog;
  stepSight(w);
  assert.equal(reason(w, blow(gate)), 'not-seen');
});

test('a timber Gate is forced when the seconds are up, and the blast fells the men round the keg, friends and the carrier too, but nothing built and nobody on a wall', () => {
  const { w, gate, at } = scene(), squad = men(w, 'footman', at, 1);
  const carrier = armed(w, squad[0]);
  doAction(w, blow(gate));
  until(w, () => !!carrier.kegSetting);
  assert.deepEqual(carrier.kegSetting, { gate: gate.id, left: w.balance.kingdom.keg.setSeconds });
  const x = carrier.x, z = carrier.z;
  const friend = put(w, 1, 'footman', { x: x + 2, z: z - 1 }, 2), far = put(w, 1, 'footman', { x: x + 9, z }, 2), knight = put(w, 1, 'knight', { x: x - 2.5, z: z - 1 }, 3);
  const up = put(w, 0, 'archer', { x, z: z + 1 }); up.garrison = gate.id; up.damage = up.meleeDamage = 0;
  const walls = w.units.filter(u => u.kind === 'timberwall').map(u => u.hp);
  const xp = w.players[1].xp;
  let flash = false;
  const took = until(w, () => { flash ||= w.effects.some(e => e.kind === 'keg' && e.source === carrier.id && e.target === gate.id && e.radius === 4); return !!gate.forced; });
  assert.ok(Math.abs(took - 8) < 0.2, `${took}`);
  assert.ok(flash, 'the blast is marked');
  assert.ok(carrier.hp <= 0 && friend.hp <= 0, 'a full footman beside it dies, friend or carrier');
  assert.ok(far.hp === far.maxHp && up.hp === up.maxHp);
  assert.equal(knight.hp, knight.maxHp - w.balance.kingdom.keg.damage);
  assert.deepEqual(w.units.filter(u => u.kind === 'timberwall').map(u => u.hp), walls);
  assert.equal(w.players[1].xp, xp + w.balance.stats.timbergate.xp, 'XP for the Gate, none for one\'s own');
  assert.ok(!w.units.some(u => u.keg), 'used up');
});

test('a stone Gate loses half its full health to a keg, so the second forces it, and one at half is forced by one', () => {
  const { w, gate, at } = scene('stone');
  for (const [regiment, expected] of [[1, gate.maxHp / 2], [2, 1]]) {
    const carrier = armed(w, put(w, 1, 'footman', at(0, 8), regiment));
    doAction(w, blow(gate, regiment));
    until(w, () => carrier.hp <= 0);
    assert.equal(gate.hp, expected);
  }
  assert.equal(gate.forced, true);
});

test('a keg takes a Gate under construction down as any damage would', () => {
  for (const material of ['timber', 'stone'] as const) {
    const { w, gate, at } = scene(material, false);
    if (material === 'stone') gate.hp = gate.maxHp / 2;
    const carrier = armed(w, put(w, 1, 'footman', at(0, 8)));
    doAction(w, blow(gate));
    until(w, () => carrier.hp <= 0);
    assert.ok(!w.units.includes(gate), material);
  }
});

test('when the carrier dies the nearest foot soldier of his Regiment has the keg at once and goes on to the Gate, and with none left it is lost', () => {
  const { w, gate, at } = scene(), squad = men(w, 'footman', at, 1);
  const carrier = armed(w, squad[0]);
  const near = put(w, 1, 'archer', at(-4, 32)), farther = put(w, 1, 'footman', at(10, 34)), rider = put(w, 1, 'knight', at(-4, 31));
  put(w, 0, 'footman', at(-5, 30), 2);
  doAction(w, blow(gate));
  carrier.hp = 0;
  run(w, 0.05);
  assert.equal(near.keg, 'carried');
  assert.ok(near.kegTarget === gate.id && !near.kegSetting && !farther.keg && !rider.keg, 'he goes on to the Gate, and the seconds start again');
  assert.ok(!w.units.some(u => u.team === 0 && u.keg));
  near.hp = 0; farther.hp = 0;
  run(w, 0.05);
  assert.ok(!w.units.some(u => u.keg));
  assert.ok(w.players[1].notices!.some(n => n.includes('lost')));
});

test('another order ends the setting, the keg stays, and the seconds start again; a Gate forced meanwhile ends it too', () => {
  const { w, gate, at } = scene('stone'), squad = men(w, 'footman', at, 1);
  const carrier = armed(w, squad[0]);
  doAction(w, blow(gate));
  until(w, () => !!carrier.kegSetting && carrier.kegSetting.left < 5);
  doAction(w, { type: 'order', order: 'move', ids: [carrier.id], point: at(0, 25) });
  assert.ok(!carrier.kegSetting && carrier.kegTarget === undefined && carrier.keg === 'carried');
  run(w, 10);
  assert.equal(gate.hp, gate.maxHp);
  doAction(w, blow(gate));
  until(w, () => !!carrier.kegSetting);
  assert.equal(carrier.kegSetting!.left, w.balance.kingdom.keg.setSeconds);
  run(w, 2);
  gate.hp = 1; gate.forced = true;
  run(w, 0.1);
  assert.ok(!carrier.kegSetting && carrier.kegTarget === undefined && carrier.keg === 'carried' && !carrier.tactical);
});

test('the cards: the Gunsmith buys for a clicked troop, and a carrying Regiment blows open a clicked Gate', () => {
  const { w, gate, smith, at } = scene(), squad = men(w, 'footman', at, 2);
  const ctx = (units: Unit[]): CardContext => ({ ids: new Set(units.map(u => u.id)) });
  const slot = cardSlot(w, 1, ctx([smith]), 'powderKeg')!;
  assert.ok(slot.key === 'w' && slot.needsTarget && !slot.reason && slot.label === 'Powder keg');
  assert.deepEqual(cardActions(w, 1, ctx([smith]), 'powderKeg', { target: squad[0].id }), [buy(smith, squad[0])]);
  assert.ok(!cardSlot(w, 1, ctx(squad), 'blowGate'));
  armed(w, squad[1]);
  const open = cardSlot(w, 1, ctx(squad), 'blowGate')!;
  assert.ok(open.needsTarget && open.label === 'Blow open a Gate' && !open.reason);
  assert.deepEqual(cardActions(w, 1, ctx(squad), 'blowGate', { target: gate.id }), [blow(gate)]);
  w.players[1].ore = 0;
  assert.ok(cardSlot(w, 1, ctx([smith]), 'powderKeg')!.reason);
});

test('the wire: who carries a keg, and the seconds and Gate while it is set, to the enemy too', () => {
  const { w, gate, at } = scene('stone'), squad = men(w, 'footman', at, 1);
  const carrier = armed(w, squad[0]), encoder = new SnapshotEncoder(), decoder = new SnapshotDecoder();
  encoder.next(w);
  decoder.full(JSON.parse(encoder.full(w)), encoder.seq);
  doAction(w, blow(gate));
  until(w, () => !!carrier.kegSetting && carrier.kegSetting.left < 7);
  encoder.next(w);
  const delta = JSON.parse(encoder.delta()!);
  decoder.delta(encoder.seq, delta.base, delta.patch, delta.fx);
  const seen = decoder.world!.units.find(u => u.id === carrier.id)!;
  assert.equal(seen.keg, 'carried');
  assert.equal(seen.kegSetting!.gate, gate.id);
  assert.ok(seen.kegSetting!.left < 7);
  assert.ok(!('kegTarget' in seen));
  for (const seat of [0, 1]) {
    const unit = seatSnapshot(w, seat).units.find(u => u.id === carrier.id)!;
    assert.equal(unit.keg, 'carried', `seat ${seat}`);
    assert.equal(unit.kegSetting?.gate, gate.id, `seat ${seat}`);
  }
  assert.ok(!('kegTarget' in seatSnapshot(w, 0).units.find(u => u.id === carrier.id)!));
});

/** Footmen of the Gate's side who stand where they are put. */
function bystanders(w: World, spots: readonly Point[]) {
  return spots.map(p => { const u = put(w, 0, 'footman', p); u.speed = 0; u.order = 'hold'; return u; });
}
/** Sends the keg and waits for the blast: until then the carrier has no enemy and nobody loses health to him. */
function carries(w: World, gate: Unit, carrier: Unit, foes: readonly Unit[]) {
  doAction(w, blow(gate));
  for (let i = 0; i < 1200 && !gate.forced; i++) {
    step(w, 0.05);
    if (gate.forced) break;
    assert.equal(carrier.autoTarget, undefined, `he seeks nobody (${(i * 0.05).toFixed(2)} s)`);
    assert.ok(foes.every(u => u.hp === u.maxHp), 'and strikes nobody');
  }
  assert.ok(gate.forced, 'the Gate is forced');
}

test('a man a step short of working reach, with an enemy near, walks on to the doors and sets the keg instead of turning on him', () => {
  // 2.37 m out he is beyond reach of the doors, and within a step of the place he makes for.
  const { w, gate, at } = scene(), squad = [put(w, 1, 'footman', at(0, 2.37))];
  const carrier = armed(w, squad[0]);
  carries(w, gate, carrier, bystanders(w, [at(6, 2.5)]));
});

test('a man sent with a keg through enemies at the doors strikes nobody, not even one who strikes him, and the Gate is forced', () => {
  const { w, gate, at } = scene(), squad = men(w, 'footman', at, 1, 1, 12);
  const carrier = armed(w, squad[0]), foes = bystanders(w, [at(-1.2, 1.6), at(0, 1.6), at(1.2, 1.6), at(2.5, 3)]);
  carrier.autoTarget = foes[3].id;
  // They strike him all the way; he is made to live through it.
  carrier.hp = carrier.maxHp = 100_000;
  carries(w, gate, carrier, foes);
  assert.ok(carrier.struck, 'he was struck');
});
