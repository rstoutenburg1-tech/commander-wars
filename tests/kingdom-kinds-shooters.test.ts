import assert from 'node:assert/strict';
import test from 'node:test';
import { ordinaryAttackModifier, priorityOptions, resolveThrownImpact, thrownSpec } from '../src/game/combat';
import { actionRefusal, applyAction, createWorld, spawn, step, type GameAction, type Point, type Unit, type World } from '../src/game/core';
import { unlocked } from '../src/game/economy';
import { pictureOf, stepSight } from '../src/game/kingdom';
import { hasUnitFlag, trainableTroopKinds, troopKinds, unitDefinition, type Kind } from '../src/game/units';
import { SnapshotDecoder } from '../src/network/delta';
import { SeatEncoder, seatSnapshot } from '../src/network/seat-snapshot';
import { chargeRecord, field, priceOf, record } from './fixtures/foot-fights';
import { kingdom, own, put, rich, stand } from './fixtures/kingdom-base';
import { lit } from './fixtures/lit';
import { CONTACT, garrisonWins } from './fixtures/shooter-fights';

// Kingdom mode (ADR 0018): the kinds of the Archery Range and Gunsmith Branches.

const run = (w: World, seconds: number) => { for (let i = 0; i < Math.round(seconds / 0.05); i++) step(w, 0.05); };
function doAction(w: World, action: GameAction, seat = 0) {
  assert.equal(applyAction(w, seat, action), true, `${action.type}: ${actionRefusal(w, seat, action)?.reason}`);
}
const KINDS = ['longbowman', 'crossbowman', 'sharpshooter', 'grenadier'] as const;
const BASIC = { longbowman: 'archer', crossbowman: 'archer', sharpshooter: 'musketeer', grenadier: 'musketeer' } as const;
const FLAG = { longbowman: 'longbow', crossbowman: 'heavyBolt', sharpshooter: 'marksman', grenadier: 'thrown' } as const;
const BUILDING = { longbowman: 'archeryrange', crossbowman: 'archeryrange', sharpshooter: 'gunsmith', grenadier: 'gunsmith' } as const;

test('they are shooting troops of role flags that may man a Garrison and that no Classic wave holds', () => {
  for (const kind of KINDS) {
    assert.ok(troopKinds().includes(kind), kind);
    assert.ok(!trainableTroopKinds().includes(kind), `${kind} is not a Classic wave's`);
    const w = createWorld();
    assert.ok(!(kind in w.players[0].production.counts));
    assert.equal(unlocked(w, 0, kind), false);
    assert.equal(applyAction(w, 0, { type: 'roster', kind, delta: 1 }), false);
    for (const flag of ['canGarrison', 'aiGarrison', 'rangedTroop', FLAG[kind]] as const) assert.ok(hasUnitFlag(kind, flag), `${kind} ${flag}`);
    for (const other of KINDS) assert.equal(hasUnitFlag(other, FLAG[kind]), other === kind);
  }
  for (const kingdomMatch of [false, true]) {
    const offered = priorityOptions(kingdomMatch).map(([id]) => id);
    for (const kind of KINDS) assert.equal(offered.includes(kind), kingdomMatch, `${kind} as a priority`);
  }
});

test('dearer than their basic troop, gold a third of the price or less, and every attacker has a number against them', () => {
  const w = createWorld(), { stats, attackModifiers } = w.balance, { training } = w.balance.kingdom;
  for (const kind of KINDS) {
    assert.ok(priceOf(w, kind) > priceOf(w, BASIC[kind]), kind);
    const { cost } = training[kind];
    assert.ok(cost.gold <= priceOf(w, kind) / 3, kind);
    assert.ok(BUILDING[kind] === 'gunsmith' ? cost.ore > cost.wood : cost.wood > cost.ore, `${kind} leans on its building's good`);
    assert.ok(stats[kind].hp > stats[BASIC[kind]].hp && stats[kind].damage > stats[BASIC[kind]].damage, `${kind} is the better man`);
    assert.equal(w.balance.kingdom.food.eats[kind], w.balance.kingdom.food.eats[BASIC[kind]]);
    assert.equal(w.balance.kingdom.sight.radius[kind], w.balance.kingdom.sight.radius[BASIC[kind]]);
    for (const table of [attackModifiers.normal, attackModifiers.melee]) {
      assert.deepEqual(Object.keys(table[kind]), Object.keys(table.footman));
      for (const row of Object.keys(table)) assert.ok(table[row][kind] > 0, `${row} against ${kind}`);
    }
  }
  assert.equal(stats.longbowman.range, 1.5 * stats.archer.range);
  assert.ok(stats.sharpshooter.range >= 20 && stats.sharpshooter.range < w.balance.kingdom.sight.radius.sharpshooter);
  assert.equal(stats.sharpshooter.cooldown, 4);
  assert.equal(stats.grenadier.range, 8);
  assert.ok(attackModifiers.normal.crossbowman.hero > 1);
});

/** A man who neither walks nor strikes. */
function post(w: World, kind: Kind, team: number, at: Point): Unit {
  const u = spawn(w, team, kind, at, 0);
  return Object.assign(u, { ...at, goal: { ...at }, speed: 0, attackTimer: 1000 });
}

test('a grenade flies to where its mark stood and hurts every enemy in the area there, and no friend', () => {
  const w = field(), spec = thrownSpec(w, 'grenadier')!;
  const thrower = spawn(w, 0, 'grenadier', { x: 0, z: 30 }, 0);
  Object.assign(thrower, { speed: 0, order: 'hold' });
  const mark = post(w, 'footman', 1, { x: 0, z: 37 }), beside = post(w, 'footman', 1, { x: 1.6, z: 37.4 }), off = post(w, 'footman', 1, { x: 5, z: 39 });
  const friend = post(w, 'footman', 0, { x: -1.6, z: 37.4 });
  thrower.target = mark.id;
  step(w, 0.05);
  const [shot] = w.projectileHits, effect = w.effects.find(e => e.kind === 'grenade')!;
  assert.deepEqual(shot.area, { x: mark.x, z: mark.z, radius: spec.area });
  assert.ok(effect.arc! > 0 && effect.flightTime! > 0 && effect.area === spec.area && effect.source === thrower.id && effect.projectileId === shot.projectileId);
  assert.deepEqual(effect.to, { x: mark.x, z: mark.z });
  assert.equal(mark.hp, mark.maxHp, 'not before it lands');
  thrower.attackTimer = 1000;
  run(w, effect.flightTime! + 0.1);
  assert.ok(mark.hp < mark.maxHp && beside.hp < beside.maxHp, 'both in the area');
  assert.equal(off.hp, off.maxHp);
  assert.equal(friend.hp, friend.maxHp);
  assert.ok(w.effects.some(e => e.kind === 'impact' && e.projectileId === shot.projectileId && e.area === spec.area));
});

const burst = (w: World, thrower: Unit, at: Point, damage = 100) => resolveThrownImpact(w, { projectileId: 0, attacker: thrower, target: 0, remaining: 0, damage, area: { ...at, radius: thrownSpec(w, 'grenadier')!.area } });

test('walls, Towers and Gates take nothing from a grenade, buildings do, and a wall shields the man behind it', () => {
  const w = field(), thrower = spawn(w, 0, 'grenadier', { x: 0, z: 22 }, 0);
  const structures = (['timberwall', 'stonewall', 'timbertower', 'stonetower', 'timbergate', 'stonegate'] as const).map((kind, i) => {
    const u = spawn(w, 1, kind, { x: -30 + i * 12, z: 40 }, -1);
    u.footprint = { halfWidth: 4, halfDepth: 0.75, yaw: 0 };
    return u;
  });
  for (const u of structures) {
    burst(w, thrower, u);
    assert.equal(u.hp, u.maxHp, u.kind);
    assert.equal(u.damagedAt, undefined, u.kind);
  }
  const behind = post(w, 'footman', 1, { x: -30, z: 41.8 });
  burst(w, thrower, { x: -30, z: 38.4 });
  assert.equal(behind.hp, behind.maxHp, 'behind the wall');
  const open = post(w, 'footman', 1, { x: 20, z: 30 });
  burst(w, thrower, open);
  assert.ok(open.hp < open.maxHp);
  const barracks = spawn(w, 1, 'barracks', { x: 0, z: 60 }, -1);
  burst(w, thrower, barracks);
  assert.ok(barracks.hp < barracks.maxHp);
});

test('a man of a Garrison is spared his ordinary cover from a grenade, as from shot', () => {
  const w = field(), thrower = spawn(w, 0, 'grenadier', { x: 0, z: 30 }, 0);
  const lost = (up: boolean) => {
    const man = post(w, 'musketeer', 1, { x: up ? 20 : -20, z: 30 });
    if (up) man.garrison = -5;
    burst(w, thrower, man, 40);
    return man.maxHp - man.hp;
  };
  const ground = lost(false);
  assert.ok(ground > 0);
  assert.ok(Math.abs(lost(true) - ground * (1 - w.balance.kingdom.garrison.cover)) < 1e-9);
});

test('a Grenadier does more to a building a second than a musketeer', () => {
  const w = field(), house = spawn(w, 1, 'barracks', { x: 0, z: 40 }, -1);
  const rate = (kind: Kind) => w.balance.stats[kind].damage * ordinaryAttackModifier(w, spawn(w, 0, kind, { x: 0, z: 20 }, 0), house) / w.balance.stats[kind].cooldown;
  assert.ok(rate('grenadier') > rate('musketeer'), `${rate('grenadier')} against ${rate('musketeer')}`);
});

/** The first wins at least nine of the twelve. */
function beats(t: test.TestContext, first: Kind, second: Kind, setUps?: typeof CONTACT) {
  const out = record(first, second, setUps);
  t.diagnostic(`${first} v ${second}: ${JSON.stringify(out)}`);
  assert.ok(out.first >= 9, `${first} beats ${second}`);
}

test('at equal price: Longbowmen beat archers and Crossbowmen in the open, and knights beat them', t => {
  beats(t, 'longbowman', 'archer');
  beats(t, 'longbowman', 'crossbowman');
  beats(t, 'knight', 'longbowman');
});

test('at equal price: Crossbowmen beat knights that come at them from the front', t => {
  const charged = chargeRecord('crossbowman', 0);
  t.diagnostic(`held and charged: ${JSON.stringify(charged)}`);
  assert.ok(charged.first >= 9);
  beats(t, 'crossbowman', 'knight');
});

test('at equal price: foot who have reached Sharpshooters beat them', t => {
  beats(t, 'footman', 'sharpshooter', CONTACT);
  beats(t, 'swordsman', 'sharpshooter', CONTACT);
});

test('at equal price: Grenadiers beat footmen, twice their number, and every shooter beats Grenadiers', t => {
  const w = createWorld();
  assert.ok(Math.floor(1200 / priceOf(w, 'footman')) >= 20);
  beats(t, 'grenadier', 'footman');
  for (const kind of ['archer', 'musketeer', 'longbowman', 'crossbowman', 'sharpshooter'] as const) beats(t, kind, 'grenadier');
});

for (const kind of KINDS) test(`four ${kind}s on a Tower beat twenty on the ground in at least ten of twelve set-ups`, t => {
  const won = garrisonWins(kind);
  t.diagnostic(`${won} of 12`);
  assert.ok(won >= 10, `${won}`);
});

test('a seat of each Branch trains its kind in a level 2 building; it joins the Regiment and eats', () => {
  for (const kind of KINDS) {
    const w = lit(kingdom()); rich(w);
    w.players[0].tier = 2;
    put(w, BUILDING[kind] === 'gunsmith' ? 'quarry' : 'lumbermill');
    const building = put(w, BUILDING[kind]);
    put(w, 'farm'); put(w, 'farm');
    step(w, 0.05);
    doAction(w, { type: 'upgradeBuilding', building: building.id, branch: kind });
    run(w, w.balance.kingdom.levels[BUILDING[kind]]['2'].time + 0.1);
    const { cost, time } = w.balance.kingdom.training[kind], before = { ...w.players[0] };
    doAction(w, { type: 'train', building: building.id, kind });
    assert.deepEqual([before.wood - w.players[0].wood, before.ore - w.players[0].ore], [cost.wood, cost.ore]);
    assert.ok(unlocked(w, 0, kind));
    run(w, time + 0.1);
    const [man] = own(w, kind);
    assert.ok(man, kind);
    assert.ok(w.regiments.some(r => r.team === 0 && r.index === man.regiment));
    assert.equal(createWorld().balance.kingdom.food.eats[kind], 8);
  }
});

test('under fog an enemy sees them only in sight, and they cross the wire by snapshot and delta', () => {
  for (const kind of KINDS) {
    const w = kingdom();
    w.aiEnabled = false;
    const man = stand(w, kind, 0, 30, 0), scout = stand(w, 'footman', 200, 30, 1);
    stepSight(w);
    const encoder = new SeatEncoder(1), decoder = new SnapshotDecoder(), first = encoder.next(w);
    decoder.full(JSON.parse(first.full()), first.seq);
    assert.ok(!decoder.world!.units.some(u => u.id === man.id), 'out of sight');
    Object.assign(scout, { x: 20, goal: { x: 20, z: 30 } });
    w.time += 0.05; w.step = (w.step ?? 0) + 1;
    stepSight(w);
    assert.equal(pictureOf(w, 1).units.find((u: Unit) => u.id === man.id)?.kind, kind);
    const message = encoder.next(w), delta = message.delta()!, { base, patch, fx } = JSON.parse(delta);
    assert.ok(decoder.delta(message.seq, base, patch, fx));
    for (const seen of [decoder.world!.units.find(u => u.id === man.id), seatSnapshot(w, 1).units.find(u => u.id === man.id), seatSnapshot(w, 0).units.find(u => u.id === man.id)]) {
      assert.equal(seen?.kind, kind);
    }
    assert.equal(unitDefinition(kind).category, 'troop');
  }
});
