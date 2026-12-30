import assert from 'node:assert/strict';
import test from 'node:test';
import { damageUnit, priorityOptions } from '../src/game/combat';
import { actionRefusal, applyAction, createWorld, defaultSettings, spawn, step, type GameAction, type Unit, type World } from '../src/game/core';
import { unlocked } from '../src/game/economy';
import { pictureOf, stepSight } from '../src/game/kingdom';
import { hasUnitFlag, trainableTroopKinds, troopKinds, unitDefinition, type Kind } from '../src/game/units';
import { SnapshotDecoder } from '../src/network/delta';
import { SeatEncoder, seatSnapshot } from '../src/network/seat-snapshot';
import { chargeRecord, field, priceOf, record } from './fixtures/foot-fights';
import { kingdom, own, put, rich, stand } from './fixtures/kingdom-base';
import { lit } from './fixtures/lit';

// Kingdom mode (ADR 0018): the two kinds of the Barracks Branches, the Pikeman and the Swordsman.

const run = (w: World, seconds: number) => { for (let i = 0; i < Math.round(seconds / 0.05); i++) step(w, 0.05); };
function doAction(w: World, action: GameAction, seat = 0) {
  assert.equal(applyAction(w, seat, action), true, `${action.type}: ${actionRefusal(w, seat, action)?.reason}`);
}
const KINDS = ['pikeman', 'swordsman'] as const;

test('they are troops of role flags that no Classic wave holds', () => {
  for (const kind of KINDS) {
    assert.ok(troopKinds().includes(kind), kind);
    assert.ok(!trainableTroopKinds().includes(kind), `${kind} is not a Classic wave's`);
    const w = createWorld();
    assert.ok(!(kind in w.players[0].production.counts));
    assert.equal(unlocked(w, 0, kind), false);
    assert.equal(applyAction(w, 0, { type: 'roster', kind, delta: 1 }), false);
  }
  for (const kingdomMatch of [false, true]) {
    const offered = priorityOptions(kingdomMatch).map(([id]) => id);
    for (const kind of KINDS) assert.equal(offered.includes(kind), kingdomMatch, `${kind} as a priority`);
    assert.ok(offered.includes('footman') && offered.includes('catapult') && offered.includes('closest'));
  }
  assert.ok(hasUnitFlag('pikeman', 'braceAllSides') && !hasUnitFlag('pikeman', 'shield'));
  assert.ok(hasUnitFlag('swordsman', 'shield') && !hasUnitFlag('swordsman', 'braceAllSides'));
});

test('dearer than a footman, gold a third of the price or less, and every attacker has a number against them', () => {
  const w = createWorld(), { stats, attackModifiers } = w.balance;
  for (const kind of KINDS) {
    assert.ok(priceOf(w, kind) > priceOf(w, 'footman'), kind);
    const { cost } = w.balance.kingdom.training[kind];
    assert.ok(cost.gold <= priceOf(w, kind) / 3, kind);
    assert.ok(stats[kind].hp >= 1.2 * stats.footman.hp && stats[kind].damage >= 1.2 * stats.footman.damage, `${kind} is clearly the better man`);
    for (const table of [attackModifiers.normal, attackModifiers.melee]) {
      assert.deepEqual(Object.keys(table[kind]), Object.keys(table.footman));
      for (const row of Object.keys(table)) assert.ok(table[row][kind] > 0, `${row} against ${kind}`);
    }
  }
  assert.ok(stats.pikeman.range > stats.footman.range && stats.pikeman.range < w.balance.tuning.combat.meleeReach, 'long, and still a hand-to-hand weapon');
});

/** One charging blow of a knight on a man who looks north, from `bearing`; what the man loses. */
function chargedFor(kind: Kind, bearing: number, charging = true): number {
  const w = field(), at = { x: 0, z: 30 };
  const knight = spawn(w, 1, 'knight', { x: at.x + Math.sin(bearing) * 2, z: at.z + Math.cos(bearing) * 2 }, 0);
  const man = spawn(w, 0, kind, at, 0);
  Object.assign(man, { facing: 0, goal: { ...at }, attackTimer: 100 });
  Object.assign(knight, { facing: bearing + Math.PI, travel: charging ? 12 : 0 });
  w.regiments.find(r => r.team === 1 && r.index === 0)!.engagement = 'charge';
  for (let i = 0; i < 20 && man.hp === man.maxHp; i++) step(w, 0.05);
  assert.ok(man.hp < man.maxHp, 'struck');
  return man.maxHp - man.hp;
}

test('a standing Pikeman takes an ordinary blow from a charge from any side; footmen and Swordsmen brace only to their front', () => {
  const charge = createWorld().balance.tuning.combat.chargeMultiplier;
  for (const kind of ['pikeman', 'footman', 'swordsman'] as const) for (const [side, bearing] of [['front', 0], ['flank', Math.PI / 2], ['rear', Math.PI]] as const) {
    const took = chargedFor(kind, bearing) / chargedFor(kind, bearing, false);
    assert.ok(Math.abs(took - (kind === 'pikeman' || side === 'front' ? 1 : charge)) < 1e-9, `${kind} from the ${side}: ${took}`);
  }
});

test('the shield halves arrows and shot from the front arc, and nothing else', () => {
  const w = field(), man = spawn(w, 0, 'swordsman', { x: 0, z: 30 }, 0);
  const lost = (kind: Kind, degrees: number, victim = man) => {
    const bearing = degrees * Math.PI / 180;
    const attacker = spawn(w, 1, kind, { x: victim.x + Math.sin(bearing) * 6, z: victim.z + Math.cos(bearing) * 6 }, 0);
    Object.assign(victim, { facing: 0, hp: victim.maxHp });
    damageUnit(w, victim, attacker, 40);
    return victim.maxHp - victim.hp;
  };
  for (const kind of ['archer', 'musketeer'] as const) {
    for (const degrees of [0, 60, -60]) assert.equal(lost(kind, degrees), 20, `${kind} at ${degrees}`);
    for (const degrees of [70, -90, 135, 180]) assert.equal(lost(kind, degrees), 40, `${kind} at ${degrees}`);
  }
  for (const kind of ['footman', 'knight', 'catapult'] as const) assert.equal(lost(kind, 0), 40, kind);
  assert.equal(lost('archer', 0, spawn(w, 0, 'footman', { x: 20, z: 30 }, 0)), 40, 'a footman has no such shield');
});

/** What one man takes off a locked timber Gate in a minute of hacking. */
function hacked(kind: Kind): number {
  const w = lit(kingdom());
  for (const p of w.players) p.controller = 'human';
  rich(w);
  const from = { x: -15, z: 30 }, to = { x: 15, z: 30 }, mid = { x: 0, z: 30 };
  doAction(w, { type: 'buildWall', from, to, material: 'timber' });
  doAction(w, { type: 'build', building: 'gate', material: 'timber', point: mid });
  for (const u of w.units) if (u.build) { delete u.build; u.hp = u.maxHp; }
  const gate = w.units.find(u => u.kind === 'timbergate')!;
  w.gates.find(g => g.id === gate.id)!.mode = 'locked';
  const man = spawn(w, 1, kind, { x: gate.x, z: gate.z + 3 }, 0);
  step(w, 0.05);
  doAction(w, { type: 'order', order: 'attack', ids: [man.id], regiments: [], point: { x: gate.x, z: gate.z }, target: gate.id }, 1);
  for (let i = 0; i < 400 && gate.hp === gate.maxHp; i++) step(w, 0.05);
  const before = gate.hp;
  run(w, 60);
  return before - gate.hp;
}

test('a Swordsman takes a third less time than a footman to hack down a timber Gate', t => {
  const footman = hacked('footman'), swordsman = hacked('swordsman');
  t.diagnostic(`a minute on the Gate: footman ${footman}, Swordsman ${swordsman}`);
  assert.ok(footman > 0);
  assert.ok(Math.abs(footman / swordsman - 2 / 3) < 0.02, `${footman} against ${swordsman}`);
});

test('at equal price: Pikemen beat knights and archers beat Pikemen', t => {
  const knights = record('pikeman', 'knight'), archers = record('archer', 'pikeman');
  t.diagnostic(`Pikemen v knights ${JSON.stringify(knights)}; archers v Pikemen ${JSON.stringify(archers)}`);
  assert.ok(knights.first >= 9);
  assert.ok(archers.first >= 9);
});

test('at equal price: Swordsmen beat footmen and Pikemen', t => {
  const footmen = record('swordsman', 'footman'), pikes = record('swordsman', 'pikeman');
  t.diagnostic(`Swordsmen v footmen ${JSON.stringify(footmen)}; v Pikemen ${JSON.stringify(pikes)}`);
  assert.ok(footmen.first >= 9);
  assert.ok(pikes.first >= 9);
});

test('at equal price: knights charging the flank or rear beat Swordsmen', t => {
  for (const [side, bearing] of [['flank', Math.PI / 2], ['rear', Math.PI]] as const) {
    const out = chargeRecord('swordsman', bearing);
    t.diagnostic(`${side}: Swordsmen ${out.first}, knights ${out.second}`);
    assert.ok(out.second >= 9, side);
  }
});

test('a seat of either Branch trains its kind in a level 2 Barracks; it joins the Regiment and eats', () => {
  for (const kind of KINDS) {
    const w = lit(kingdom()); rich(w);
    const barracks = put(w, 'barracks');
    put(w, 'farm'); put(w, 'farm');
    step(w, 0.05);
    doAction(w, { type: 'upgradeBuilding', building: barracks.id, branch: kind });
    run(w, w.balance.kingdom.levels.barracks['2'].time + 0.1);
    const { cost, time } = w.balance.kingdom.training[kind], before = { ...w.players[0] };
    doAction(w, { type: 'train', building: barracks.id, kind });
    assert.deepEqual([before.wood - w.players[0].wood, before.ore - w.players[0].ore], [cost.wood, cost.ore]);
    assert.ok(unlocked(w, 0, kind));
    run(w, time + 0.1);
    const [man] = own(w, kind);
    assert.ok(man, kind);
    assert.equal(man.regiment, 0);
    assert.equal(man.maxHp, w.balance.stats[kind].hp * (1 + w.balance.tuning.hero.unitStatsPerTier * 2));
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

test('they plunder like any troop, and their fall pays nobody plunder', () => {
  for (const kind of KINDS) {
    const w = field();
    const man = stand(w, kind, 0, 30, 0), cart = stand(w, 'cart', 2, 30, 1);
    cart.carrying = { resource: 'wood', amount: 50 };
    const wood = w.players[0].wood;
    damageUnit(w, cart, man, 1e6);
    assert.equal(w.players[0].wood - wood, 50, `${kind} takes the load`);
    const stock = () => [w.players[1].gold, w.players[1].wood, w.players[1].ore], before = stock();
    damageUnit(w, man, stand(w, 'footman', 0, 32, 1), 1e6);
    assert.equal(man.hp, 0);
    assert.deepEqual(stock(), before);
  }
});
