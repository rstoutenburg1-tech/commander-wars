import assert from 'node:assert/strict';
import test from 'node:test';
import { ordinaryAttackModifier, priorityOptions } from '../src/game/combat';
import { actionRefusal, applyAction, createWorld, spawn, step, type GameAction, type Unit, type World } from '../src/game/core';
import { unlocked } from '../src/game/economy';
import { isFootTroop, pictureOf, stepSight } from '../src/game/kingdom';
import { hasUnitFlag, trainableTroopKinds, troopKinds, unitDefinition, type Kind } from '../src/game/units';
import { SnapshotDecoder } from '../src/network/delta';
import { SeatEncoder, seatSnapshot } from '../src/network/seat-snapshot';
import { chargeRecord, field, priceOf, record } from './fixtures/foot-fights';
import { kingdom, own, put, rich, stand } from './fixtures/kingdom-base';
import { lit } from './fixtures/lit';

// Kingdom mode (ADR 0018): the two kinds of the Stables Branches, the Lancer and the Hussar.

const run = (w: World, seconds: number) => { for (let i = 0; i < Math.round(seconds / 0.05); i++) step(w, 0.05); };
function doAction(w: World, action: GameAction, seat = 0) {
  assert.equal(applyAction(w, seat, action), true, `${action.type}: ${actionRefusal(w, seat, action)?.reason}`);
}
const KINDS = ['lancer', 'hussar'] as const;
const FLAG = { lancer: 'lance', hussar: 'lightHorse' } as const;

test('they are mounted troops of role flags that no Classic wave holds', () => {
  for (const kind of KINDS) {
    assert.ok(troopKinds().includes(kind), kind);
    assert.ok(!trainableTroopKinds().includes(kind), `${kind} is not a Classic wave's`);
    const w = createWorld();
    assert.ok(!(kind in w.players[0].production.counts));
    assert.equal(unlocked(w, 0, kind), false);
    assert.equal(applyAction(w, 0, { type: 'roster', kind, delta: 1 }), false);
    for (const flag of ['mounted', 'cavalry', FLAG[kind]] as const) assert.ok(hasUnitFlag(kind, flag), `${kind} ${flag}`);
    for (const other of KINDS) assert.equal(hasUnitFlag(other, FLAG[kind]), other === kind);
    assert.ok(!hasUnitFlag(kind, 'canGarrison') && !isFootTroop(kind), `${kind} carries no keg`);
  }
  for (const kingdomMatch of [false, true]) {
    const offered = priorityOptions(kingdomMatch).map(([id]) => id);
    for (const kind of KINDS) assert.equal(offered.includes(kind), kingdomMatch, `${kind} as a priority`);
  }
});

test('the Lancer is slower, sturdier and dearer than the knight, the Hussar faster, lighter and cheaper; gold a third or less', () => {
  const w = createWorld(), { stats, attackModifiers } = w.balance, { training, food, sight } = w.balance.kingdom;
  assert.ok(stats.lancer.speed < stats.knight.speed && stats.lancer.speed > stats.footman.speed);
  assert.equal(stats.hussar.speed, 6.5);
  assert.ok(stats.lancer.hp > stats.knight.hp && stats.hussar.hp < stats.knight.hp);
  assert.ok(stats.lancer.chargeMultiplier! > w.balance.tuning.combat.chargeMultiplier);
  assert.ok(priceOf(w, 'lancer') > priceOf(w, 'knight') && priceOf(w, 'hussar') < priceOf(w, 'knight'));
  for (const kind of KINDS) {
    assert.ok(training[kind].cost.gold <= priceOf(w, kind) / 3, kind);
    assert.equal(food.eats[kind], food.eats.knight);
    assert.equal(sight.radius[kind], sight.radius.knight);
    for (const table of [attackModifiers.normal, attackModifiers.melee]) {
      assert.deepEqual(Object.keys(table[kind]), Object.keys(table.footman));
      for (const row of Object.keys(table)) assert.ok(table[row][kind] > 0, `${row} against ${kind}`);
    }
  }
});

/** One charging blow of a Lancer on a man who looks north, from `bearing`; what the man loses. */
function chargedFor(kind: Kind, bearing: number, charging = true): number {
  const w = field(), at = { x: 0, z: 30 };
  const lancer = spawn(w, 1, 'lancer', { x: at.x + Math.sin(bearing) * 2, z: at.z + Math.cos(bearing) * 2 }, 0);
  const man = spawn(w, 0, kind, at, 0);
  Object.assign(man, { facing: 0, goal: { ...at }, attackTimer: 100 });
  Object.assign(lancer, { facing: bearing + Math.PI, travel: charging ? 12 : 0 });
  w.regiments.find(r => r.team === 1 && r.index === 0)!.engagement = 'charge';
  for (let i = 0; i < 20 && man.hp === man.maxHp; i++) step(w, 0.05);
  assert.ok(man.hp < man.maxHp, 'struck');
  return man.maxHp - man.hp;
}

test("a Lancer's charge strikes harder than the common one, and those who brace take an ordinary blow", () => {
  const charge = createWorld().balance.stats.lancer.chargeMultiplier!;
  for (const [kind, bearing, braced] of [['footman', 0, true], ['footman', Math.PI, false], ['pikeman', Math.PI, true], ['swordsman', Math.PI, false]] as const) {
    const took = chargedFor(kind, bearing) / chargedFor(kind, bearing, false);
    assert.ok(Math.abs(took - (braced ? 1 : charge)) < 1e-9, `${kind} at ${bearing}: ${took}`);
  }
});

test('a Hussar does double damage to Carts, Caravans, Builders, Catapults and archers, and no other', () => {
  const w = field(), hussar = spawn(w, 0, 'hussar', { x: 0, z: 30 }, 0);
  const against = (kind: Kind) => ordinaryAttackModifier(w, hussar, spawn(w, 1, kind, { x: 0, z: 60 }, -1), true);
  for (const kind of ['cart', 'caravan', 'builder', 'catapult', 'archer', 'longbowman', 'crossbowman'] as const) assert.equal(against(kind), 2, kind);
  for (const kind of ['footman', 'musketeer', 'knight', 'lancer', 'ram'] as const) assert.equal(against(kind), 1, kind);
});

/** The first wins at least nine of the twelve. */
function beats(t: test.TestContext, first: Kind, second: Kind) {
  const out = record(first, second);
  t.diagnostic(`${first} v ${second}: ${JSON.stringify(out)}`);
  assert.ok(out.first >= 9, `${first} beats ${second}`);
}

test('at equal price: charging Lancers beat knights, and knights beat Hussars', t => {
  beats(t, 'lancer', 'knight');
  beats(t, 'knight', 'hussar');
});

test('at equal price: footmen and Pikemen hold Lancers who charge their front', t => {
  for (const held of ['footman', 'pikeman'] as const) {
    const out = chargeRecord(held, 0, 'lancer');
    t.diagnostic(`${held}: ${JSON.stringify(out)}`);
    assert.ok(out.first >= 9, held);
  }
});

test('at equal price: Crossbowmen beat Lancers, and Hussars beat archers', t => {
  beats(t, 'crossbowman', 'lancer');
  beats(t, 'hussar', 'archer');
});

/** Four Hussars catch sight of an unescorted Cart that is bound away from them on `bearing`; how far it gets. */
function raid(bearing: number, away: number): number {
  const w = field(), from = { x: 0, z: 30 };
  const cart = stand(w, 'cart', from.x, from.z, 1);
  const sin = Math.sin(bearing), cos = Math.cos(bearing), sighted = createWorld().balance.kingdom.sight.radius.hussar; // `field` is lit: the real radius is Balance's.
  const riders = Array.from({ length: 4 }, (_, i) => {
    const at = { x: from.x + sin * sighted + cos * (i - 1.5) * 2, z: from.z + cos * sighted - sin * (i - 1.5) * 2 };
    return Object.assign(spawn(w, 0, 'hussar', at, 0), { ...at, goal: { ...at } });
  });
  const goal = { x: from.x - Math.sin(bearing + away) * 80, z: from.z - Math.cos(bearing + away) * 80 };
  Object.assign(cart, { order: 'move', goal });
  stepSight(w);
  doAction(w, { type: 'order', order: 'attack', ids: riders.map(u => u.id), regiments: [], point: { x: cart.x, z: cart.z }, target: cart.id });
  let gone = 0;
  for (let i = 0; i < 20 * 40 && cart.hp > 0; i++) {
    const was = { x: cart.x, z: cart.z };
    step(w, 0.05);
    gone += Math.hypot(cart.x - was.x, cart.z - was.z);
  }
  assert.ok(cart.hp <= 0, `the Cart lives, ${gone} m on`);
  return gone;
}

test('four Hussars destroy an unescorted Cart before it has gone 60 m from where they catch sight of it', t => {
  const gone = Array.from({ length: 12 }, (_, i) => raid(i % 6 / 6 * Math.PI * 2 + 0.2, i < 6 ? 0 : Math.PI / 3));
  t.diagnostic(`metres: ${gone.map(m => m.toFixed(1)).join(', ')}`);
  for (const m of gone) assert.ok(m > 10 && m < 60, `${m}`);
});

test('a seat of either Branch trains its kind in a level 2 Stables; it joins the Regiment and eats', () => {
  for (const kind of KINDS) {
    const w = lit(kingdom()); rich(w);
    w.players[0].tier = 2;
    put(w, 'farm');
    const stables = put(w, 'stables');
    put(w, 'farm');
    step(w, 0.05);
    doAction(w, { type: 'upgradeBuilding', building: stables.id, branch: kind });
    run(w, w.balance.kingdom.levels.stables['2'].time + 0.1);
    const { cost, time } = w.balance.kingdom.training[kind], before = { ...w.players[0] };
    doAction(w, { type: 'train', building: stables.id, kind });
    assert.deepEqual([before.wood - w.players[0].wood, before.ore - w.players[0].ore], [cost.wood, cost.ore]);
    assert.ok(unlocked(w, 0, kind));
    run(w, time + 0.1);
    const [man] = own(w, kind);
    assert.ok(man, kind);
    assert.ok(w.regiments.some(r => r.team === 0 && r.index === man.regiment));
    assert.equal(createWorld().balance.kingdom.food.eats[kind], 12);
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
