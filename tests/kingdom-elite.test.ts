import assert from 'node:assert/strict';
import test from 'node:test';
import { damageUnit } from '../src/game/combat';
import {
  actionRefusal, applyAction, buildHud, commandRegiment, createWorld, defaultSettings, ownSelection, placeUnit, spawn, step,
  type GameAction, type Point, type Unit, type World,
} from '../src/game/core';
import { stepSight, trainsElite, wallRefusal } from '../src/game/kingdom';
import { makeElite, refreshStats, type Kind } from '../src/game/units';
import { SnapshotDecoder } from '../src/network/delta';
import { SeatEncoder, seatSnapshot } from '../src/network/seat-snapshot';
import { chargeRecord, field, record, SET_UPS } from './fixtures/foot-fights';
import { kingdom, own, put, rich, stand } from './fixtures/kingdom-base';
import { LeakCheck } from './fixtures/leak-check';
import { lit } from './fixtures/lit';
import { CONTACT } from './fixtures/shooter-fights';

// Kingdom mode (ADR 0018, "Built: the elite level"): a Branch's kind from a level 3 building, its numbers and its trait.

const run = (w: World, seconds: number) => { for (let i = 0; i < Math.round(seconds / 0.05); i++) step(w, 0.05); };
function doAction(w: World, action: GameAction, seat = 0) {
  assert.equal(applyAction(w, seat, action), true, `${action.type}: ${actionRefusal(w, seat, action)?.reason}`);
}
const BUILDINGS = {
  pikeman: 'barracks', swordsman: 'barracks', longbowman: 'archeryrange', crossbowman: 'archeryrange',
  sharpshooter: 'gunsmith', grenadier: 'gunsmith', lancer: 'stables', hussar: 'stables',
} as const;
const KINDS = Object.keys(BUILDINGS) as (keyof typeof BUILDINGS)[];
const eliteOf = (w: World) => w.balance.kingdom.elite;

/** A Kingdom seat with a finished building of the kind's type, of the kind's Branch at `level`. */
function branch(kind: keyof typeof BUILDINGS, level: 2 | 3) {
  const w = lit(kingdom()); rich(w);
  w.aiEnabled = false;
  const type = BUILDINGS[kind];
  put(w, 'farm'); put(w, 'farm'); put(w, 'farm');
  if (type === 'gunsmith') put(w, 'quarry');
  if (type === 'archeryrange') put(w, 'lumbermill');
  const building = put(w, type);
  step(w, 0.05);
  const upgrade = (to: '2' | '3') => {
    rich(w);
    doAction(w, { type: 'upgradeBuilding', building: building.id, ...to === '2' && { branch: kind } });
    run(w, w.balance.kingdom.levels[type][to].time + 0.1);
  };
  upgrade('2');
  if (level === 3) upgrade('3');
  return { w, building, upgrade };
}
const train = (w: World, building: Unit, kind: string) => doAction(w, { type: 'train', building: building.id, kind: kind as Kind });
const timeOf = (w: World, kind: string) => w.balance.kingdom.training[kind as 'footman'].time;

test('a man who steps out of a level 3 building is elite, one of level 2 never becomes so, and a basic troop never is', () => {
  for (const kind of KINDS) {
    const { w, building, upgrade } = branch(kind, 2);
    assert.equal(trainsElite(w, building, kind), false, kind);
    train(w, building, kind);
    run(w, timeOf(w, kind) + 0.1);
    const [first] = own(w, kind);
    upgrade('3');
    assert.equal(trainsElite(w, building, kind), true, kind);
    assert.equal(first.elite, undefined, `${kind} of level 2 stays as he is`);
    const basic = { barracks: 'footman', archeryrange: 'archer', gunsmith: 'musketeer', stables: 'knight' }[BUILDINGS[kind]];
    assert.equal(trainsElite(w, building, basic), false, basic);
    rich(w);
    train(w, building, kind); train(w, building, basic);
    run(w, timeOf(w, kind) + timeOf(w, basic) + 0.2);
    const second = own(w, kind).find(u => u.id !== first.id)!;
    assert.equal(second.elite, true, kind);
    assert.equal(own(w, basic)[0].elite, undefined, basic);
    const { health, damage } = eliteOf(w)[kind];
    assert.ok(health >= 1 && damage > 1);
    assert.ok(Math.abs(second.maxHp - first.maxHp * health) < 1e-9 && second.hp === second.maxHp, `${kind} health ${second.maxHp}`);
    assert.ok(Math.abs(second.damage - first.damage * damage) < 1e-9 && second.meleeDamage === second.damage, `${kind} damage`);
    // It is on the man: a later refresh of the seat's numbers, with no building at all, keeps it.
    w.units = w.units.filter(u => u !== building);
    refreshStats(w, 0);
    assert.ok(Math.abs(second.maxHp - first.maxHp * health) < 1e-9, `${kind} stays elite`);
  }
});

test('an elite man costs what any of his kind costs, and what was queued before the upgrade steps out elite after it', () => {
  const { w, building, upgrade } = branch('pikeman', 2);
  const before = { ...w.players[0] };
  train(w, building, 'pikeman');
  const { cost } = w.balance.kingdom.training.pikeman;
  assert.deepEqual([before.wood - w.players[0].wood, before.ore - w.players[0].ore], [cost.wood, cost.ore]);
  upgrade('3');
  assert.equal(own(w, 'pikeman').length, 0, 'nothing is trained during the upgrade');
  run(w, timeOf(w, 'pikeman') + 0.1);
  assert.equal(own(w, 'pikeman')[0].elite, true);
});

/** A man who neither walks nor strikes. */
function post(w: World, kind: Kind, team: number, at: Point, elite = false): Unit {
  const u = spawn(w, team, kind, at, 0);
  if (elite) makeElite(w, u);
  return Object.assign(u, { ...at, goal: { ...at }, speed: 0, attackTimer: 1000 });
}
/** What one blow of 40 takes off `victim`, who looks north, from an attacker at `degrees`. */
function lost(w: World, victim: Unit, attacker: Unit, degrees = 0) {
  const bearing = degrees * Math.PI / 180;
  Object.assign(attacker, { x: victim.x + Math.sin(bearing) * 6, z: victim.z + Math.cos(bearing) * 6 });
  Object.assign(victim, { facing: 0, hp: victim.maxHp });
  damageUnit(w, victim, attacker, 40);
  return victim.maxHp - victim.hp;
}

/** What an enemy footman at (0, 30) loses in two seconds to a Pikeman `gap` metres off, with a friend between them or not. */
function overRanks(elite: boolean, gap: number, friend = true) {
  const w = field();
  const enemy = post(w, 'footman', 1, { x: 0, z: 30 });
  if (friend) post(w, 'footman', 0, { x: 0, z: 28.7 });
  const pikeman = spawn(w, 0, 'pikeman', { x: 0, z: 30 - gap - w.balance.stats.footman.radius }, 0);
  if (elite) makeElite(w, pikeman);
  Object.assign(pikeman, { speed: 0, goal: { x: pikeman.x, z: pikeman.z } });
  run(w, 2);
  return enemy.maxHp - enemy.hp;
}

test('the second row of elite Pikemen strikes over the first', () => {
  const w = createWorld(), { range } = w.balance.stats.pikeman, secondRow = eliteOf(w).pikeman.secondRow;
  const behind = range + secondRow - 0.2;
  assert.ok(behind > range, 'out of the reach of one of level 2');
  assert.ok(overRanks(true, behind) > 0);
  assert.equal(overRanks(false, behind), 0, 'not one of level 2');
  assert.equal(overRanks(true, behind, false), 0, 'not without a man before him');
  assert.equal(overRanks(true, range + secondRow + 0.3), 0, 'no further than that');
});

test('the shield of an elite Swordsman covers all sides while he holds, and his front otherwise', () => {
  const w = field(), elite = post(w, 'swordsman', 0, { x: 0, z: 30 }, true), plain = post(w, 'swordsman', 0, { x: 20, z: 30 });
  const archer = post(w, 'archer', 1, { x: 0, z: 40 }), musketeer = post(w, 'musketeer', 1, { x: 4, z: 40 });
  commandRegiment(w, 0, 0, 'hold');
  assert.equal(elite.order, 'hold');
  for (const degrees of [0, 90, 180]) {
    for (const shooter of [archer, musketeer]) assert.equal(lost(w, elite, shooter, degrees), 20, `held, at ${degrees}`);
    assert.equal(lost(w, plain, archer, degrees), degrees ? 40 : 20, `level 2 held, at ${degrees}`);
  }
  assert.equal(lost(w, elite, post(w, 'footman', 1, { x: 0, z: 50 }), 180), 40, 'no shield against a blow');
  elite.order = 'advance';
  assert.equal(lost(w, elite, archer, 0), 20);
  assert.equal(lost(w, elite, archer, 180), 40);
});

test('the fire arrows of an elite Longbowman do double damage to Rams and Catapults', () => {
  /** What one arrow takes off a mark that neither walks nor strikes. */
  const arrow = (kind: Kind, elite: boolean) => {
    const w = field(), mark = post(w, kind, 1, { x: 0, z: 40 }), bowman = spawn(w, 0, 'longbowman', { x: 0, z: 30 }, 0);
    if (elite) makeElite(w, bowman);
    Object.assign(bowman, { speed: 0, order: 'hold', target: mark.id });
    for (let i = 0; i < 40 && mark.hp === mark.maxHp; i++) step(w, 0.05);
    assert.ok(mark.hp < mark.maxHp, `${kind} is hit`);
    return mark.maxHp - mark.hp;
  };
  const { damage, siegeEngineDamage } = eliteOf(createWorld()).longbowman;
  assert.equal(siegeEngineDamage, 2);
  for (const [kind, factor] of [['ram', siegeEngineDamage], ['catapult', siegeEngineDamage], ['footman', 1]] as const) {
    assert.ok(Math.abs(arrow(kind, true) - arrow(kind, false) * damage * factor) < 1e-9, kind);
  }
});

test("an elite Crossbowman's pavise halves arrows and shot from every side, and neither grenades nor blows", () => {
  const w = field(), elite = post(w, 'crossbowman', 0, { x: 0, z: 30 }, true), plain = post(w, 'crossbowman', 0, { x: 20, z: 30 });
  const share = eliteOf(w).crossbowman.shooterDamage;
  assert.equal(share, 0.5);
  for (const kind of ['archer', 'musketeer', 'longbowman', 'crossbowman', 'sharpshooter', 'grenadier', 'footman', 'catapult'] as const) {
    const attacker = post(w, kind, 1, { x: 0, z: 40 }), shoots = kind !== 'grenadier' && kind !== 'footman' && kind !== 'catapult';
    for (const degrees of [0, 180]) {
      assert.equal(lost(w, elite, attacker, degrees), shoots ? 40 * share : 40, `${kind} at ${degrees}`);
      assert.equal(lost(w, plain, attacker, degrees), 40, `${kind} on one of level 2`);
    }
  }
});

test('the shots of an elite Sharpshooter at a Garrison ignore its cover', () => {
  const w = field(), man = post(w, 'archer', 1, { x: 0, z: 40 });
  man.garrison = -5;
  const { cover } = w.balance.kingdom.garrison, elite = post(w, 'sharpshooter', 0, { x: 0, z: 30 }, true);
  assert.equal(lost(w, man, elite), 40);
  for (const attacker of [post(w, 'sharpshooter', 0, { x: 2, z: 30 }), post(w, 'musketeer', 0, { x: 4, z: 30 }, true)]) {
    assert.ok(Math.abs(lost(w, man, attacker) - 40 * (1 - cover)) < 1e-9, attacker.kind);
  }
});

/** Seconds a Grenadier who has reached a locked timber Gate takes to set his keg off. */
function setting(elite: boolean): number {
  const w = lit(createWorld({ ...defaultSettings(), mode: 'kingdom' }));
  for (const p of w.players) { p.gold = p.wood = p.ore = 1e6; p.tier = 3; p.controller = 'human'; }
  for (const u of w.units) if (u.kind === 'hero') { u.hp = 0; w.players[u.team].respawn = 0; }
  const line = (c: Point) => [-15, 15].map(s => ({ x: c.x + s, z: c.z }));
  let c: Point | undefined;
  for (let r = 0; r < 220 && !c; r += 4) for (let i = 0; i < 24 && !c; i++) {
    const p = { x: 60 + r * Math.cos(i / 24 * Math.PI * 2), z: 60 + r * Math.sin(i / 24 * Math.PI * 2) };
    if ([-20, -10, 0, 10, 20].every(out => { const [a, b] = line({ x: p.x, z: p.z + out }); return !wallRefusal(w, 0, a, b); })) c = p;
  }
  assert.ok(c, 'open ground');
  const [from, to] = line(c);
  doAction(w, { type: 'buildWall', from, to, material: 'timber' });
  doAction(w, { type: 'build', building: 'gate', material: 'timber', point: c });
  for (const u of w.units) if (u.build) { delete u.build; u.hp = u.maxHp; }
  const gate = w.units.find(u => u.kind === 'timbergate')!;
  w.gates.find(g => g.id === gate.id)!.mode = 'locked';
  const at = { x: gate.x, z: gate.z - 10 }, man = spawn(w, 1, 'grenadier', at, 1);
  placeUnit(w, man, at);
  man.goal = { ...at };
  if (elite) makeElite(w, man);
  man.keg = 'carried';
  // He is not to throw at the Gate's owner's men or be hurt by his own keg before it goes off.
  doAction(w, { type: 'blowGate', regiment: 1, gate: gate.id }, 1);
  let began: number | undefined;
  for (let i = 0; i < 20 * 60 && !gate.forced; i++) {
    step(w, 0.05);
    if (man.kegSetting && began === undefined) began = w.time;
  }
  assert.ok(gate.forced && began !== undefined, 'the Gate is forced');
  return w.time - began;
}

test('an elite Grenadier sets a Powder keg in half the time', () => {
  const w = createWorld(), { setSeconds } = w.balance.kingdom.keg, { kegSetting } = eliteOf(w).grenadier;
  assert.equal(kegSetting, 0.5);
  assert.ok(Math.abs(setting(false) - setSeconds) < 0.11);
  assert.ok(Math.abs(setting(true) - setSeconds * kegSetting) < 0.11);
});

/** One charging blow of a Lancer on a man who looks north at him, over what his blow without a run is. */
function charge(held: Kind, elite: boolean): number {
  const took = (charging: boolean) => {
    const w = field(), at = { x: 0, z: 30 };
    const lancer = spawn(w, 1, 'lancer', { x: at.x, z: at.z + 2 }, 0);
    if (elite) makeElite(w, lancer);
    const man = spawn(w, 0, held, at, 0);
    Object.assign(man, { facing: 0, goal: { ...at }, attackTimer: 100 });
    Object.assign(lancer, { facing: Math.PI, travel: charging ? 12 : 0 });
    w.regiments.find(r => r.team === 1 && r.index === 0)!.engagement = 'charge';
    for (let i = 0; i < 20 && man.hp === man.maxHp; i++) step(w, 0.05);
    assert.ok(man.hp < man.maxHp, 'struck');
    return man.maxHp - man.hp;
  };
  return took(true) / took(false);
}

test('only men who brace from all sides stop the charge of an elite Lancer', () => {
  const full = createWorld().balance.stats.lancer.chargeMultiplier!;
  for (const held of ['footman', 'swordsman'] as const) {
    assert.ok(Math.abs(charge(held, false) - 1) < 1e-9, `${held} stops one of level 2`);
    assert.ok(Math.abs(charge(held, true) - full) < 1e-9, `${held} does not stop an elite one`);
  }
  assert.ok(Math.abs(charge('pikeman', true) - 1) < 1e-9);
});

test('a Hussar of the elite takes half again of what he destroys, when the last blow is his', () => {
  const w = field();
  for (const p of w.players) p.gold = p.wood = p.ore = 0;
  const elite = post(w, 'hussar', 0, { x: 0, z: 30 }, true), plain = post(w, 'hussar', 0, { x: 4, z: 30 });
  const taken = (first: Unit, last: Unit) => {
    const cart = stand(w, 'cart', 2, 34, 1), before = w.players[0].wood, gone = w.players[1].lostGoods?.wood ?? 0;
    cart.carrying = { resource: 'wood', amount: 50 };
    damageUnit(w, cart, first, 1);
    damageUnit(w, cart, last, 1e6);
    assert.equal((w.players[1].lostGoods?.wood ?? 0) - gone, 50, 'the owner loses no more');
    return w.players[0].wood - before;
  };
  assert.equal(eliteOf(w).hussar.plunder, 1.5);
  assert.equal(taken(plain, plain), 50);
  assert.equal(taken(plain, elite), 75);
  assert.equal(taken(elite, plain), 50);
  assert.equal(w.players[0].plundered?.wood, 175);
  assert.equal(w.players[0].notices?.[1], 'Plundered 75 wood from a Cart.');
});

test('the wire says which troops are elite, to their owner and to an enemy who sees them, and the HUD says it of a selected one', () => {
  for (const kind of KINDS) {
    const w = kingdom();
    w.aiEnabled = false;
    const man = stand(w, kind, 0, 30, 0), plain = stand(w, kind, 0, 34, 0), scout = stand(w, 'footman', 20, 30, 1);
    makeElite(w, man);
    const check = new LeakCheck();
    stepSight(w); check.watch(w);
    const encoders = [0, 1].map(seat => ({ seat, encoder: new SeatEncoder(seat), decoder: new SnapshotDecoder() }));
    for (const { seat, encoder, decoder } of encoders) {
      const message = encoder.next(w), full = JSON.parse(message.full());
      decoder.full(full, message.seq);
      assert.deepEqual(check.check(w, seat, { ...full, left: message.left }, decoder.world!), [], kind);
      assert.equal(decoder.world!.units.find(u => u.id === man.id)!.elite, true, `${kind} to seat ${seat}`);
      assert.equal(decoder.world!.units.find(u => u.id === plain.id)!.elite, undefined);
      assert.equal(seatSnapshot(w, seat).units.find(u => u.id === man.id)!.elite, true);
    }
    const hud = buildHud(w, 0, ownSelection(w, 0, { ids: [man.id], regiments: [] }));
    assert.ok(hud.selection.unit?.elite?.trait, `${kind} says its trait`);
    assert.equal(buildHud(w, 0, ownSelection(w, 0, { ids: [plain.id], regiments: [] })).selection.unit?.elite, undefined);
    // Out of sight he is not sent at all; seen again he is as he is.
    const { decoder, encoder } = encoders[1];
    for (const x of [200, 20]) {
      Object.assign(scout, { x, goal: { x, z: 30 } });
      w.time += 0.05; w.step = (w.step ?? 0) + 1;
      stepSight(w); check.watch(w);
      const message = encoder.next(w), delta = message.delta()!, parsed = JSON.parse(delta);
      assert.ok(decoder.delta(message.seq, parsed.base, parsed.patch, parsed.fx));
      assert.deepEqual(check.check(w, 1, { ...parsed, left: message.left }, decoder.world!), [], kind);
      assert.equal(decoder.world!.units.find(u => u.id === man.id)?.elite, x === 200 ? undefined : true);
    }
  }
});

test('the cards say the trait where the Branch is chosen and where level 3 is ordered', () => {
  const w = lit(kingdom()); rich(w);
  put(w, 'farm');
  const barracks = put(w, 'barracks');
  step(w, 0.05);
  const card = () => buildHud(w, 0, ownSelection(w, 0, { ids: [barracks.id], regiments: [] })).card.slots;
  const body = (id: string) => card().find(slot => slot.id.includes(id))!.tooltip.body!;
  assert.match(body('upgradeBuilding:pikeman'), /Elite at level 3: The second row strikes over the first\./);
  doAction(w, { type: 'upgradeBuilding', building: barracks.id, branch: 'swordsman' });
  run(w, w.balance.kingdom.levels.barracks['2'].time + 0.1);
  assert.match(body('upgradeBuilding'), /Gives: elite Swordsman\. Under Hold the shield covers all sides\./);
});

// The balance of the elite (twelve set-ups each). Sides are bought at equal price, which is the same for a level 2 man and an elite one.

for (const kind of KINDS) test(`at equal numbers elite ${kind}s beat their level 2 selves`, t => {
  const out = record(kind, kind, SET_UPS, [true, false]);
  t.diagnostic(JSON.stringify(out));
  assert.ok(out.first >= 9, kind);
});

/** What each kind loses to at level 2 (the three kinds tests), and elite still does. `CONTACT`: the sides have reached each other. */
const STILL_LOST: readonly [elite: Kind, to: Kind, setUps: typeof SET_UPS][] = [
  ['pikeman', 'archer', SET_UPS], ['pikeman', 'swordsman', SET_UPS], ['longbowman', 'knight', SET_UPS],
  ['sharpshooter', 'footman', CONTACT], ['sharpshooter', 'swordsman', CONTACT],
  ...(['archer', 'musketeer', 'longbowman', 'crossbowman', 'sharpshooter'] as const).map(to => ['grenadier', to, SET_UPS] as [Kind, Kind, typeof SET_UPS]),
  ['lancer', 'crossbowman', SET_UPS], ['hussar', 'knight', SET_UPS],
];
for (const [elite, to, setUps] of STILL_LOST) test(`at equal price ${to}s still beat elite ${elite}s`, t => {
  const out = record(to, elite, setUps, [false, true]);
  t.diagnostic(JSON.stringify(out));
  assert.ok(out.first >= 9, `${to} beats ${elite}`);
});

test('at equal price knights charging the flank or rear still beat elite Swordsmen', t => {
  for (const [side, bearing] of [['flank', Math.PI / 2], ['rear', Math.PI]] as const) {
    const out = chargeRecord('swordsman', bearing, 'knight', [true, false]);
    t.diagnostic(`${side}: ${JSON.stringify(out)}`);
    assert.ok(out.second >= 9, side);
  }
});

test('at equal price Pikemen still hold elite Lancers who charge their front, and footmen no longer do', t => {
  const pikes = chargeRecord('pikeman', 0, 'lancer', [false, true]), foot = chargeRecord('footman', 0, 'lancer', [false, true]);
  t.diagnostic(`pikemen ${JSON.stringify(pikes)}; footmen ${JSON.stringify(foot)}`);
  assert.ok(pikes.first >= 9);
  assert.ok(foot.first < 9, 'footmen no longer hold them');
});

// The one match-up of a shooter kind that is turned round: the pavise halves the Longbowman's arrows.
test('at equal price elite Crossbowmen beat Longbowmen, whom those of level 2 lose to', t => {
  const out = record('longbowman', 'crossbowman', SET_UPS, [false, true]);
  t.diagnostic(JSON.stringify(out));
  assert.ok(out.second >= 9);
});
