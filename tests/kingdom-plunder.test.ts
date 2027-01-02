import assert from 'node:assert/strict';
import { lit } from './fixtures/lit';
import { staff } from './fixtures/workers';
import test from 'node:test';
import { damageUnit, kill } from '../src/game/combat';
import {
  applyAction, bodyFits, buildHud, createWorld, defaultSettings, distance, home, ownSelection, spawn, step,
  type MatchSettings, type Point, type Unit, type World,
} from '../src/game/core';
import { buildingBox, buildRefusal, isFinished, kingdomBuildings, resourceMadeBy } from '../src/game/kingdom';
import { statsFor, unitDefinition, type Kind } from '../src/game/units';
import { quantize, SnapshotDecoder, SnapshotEncoder, worldSnapshot } from '../src/network/delta';

// Kingdom mode (ADR 0016): plunder, defeat and the hero's return.

function kingdom(slots?: (slot: MatchSettings['slots'][number], seat: number) => void): World {
  const settings: MatchSettings = { ...defaultSettings(), mode: 'kingdom' };
  if (slots) settings.slots.forEach(slots);
  return lit(createWorld(settings));
}
const run = (w: World, seconds: number, each?: () => void) => { for (let i = 0; i < Math.round(seconds / 0.05); i++) { step(w, 0.05); each?.(); } };
const own = (w: World, seat: number) => w.units.filter(u => u.team === seat && u.hp > 0);
const unitOf = (w: World, seat: number, kind: string) => own(w, seat).find(u => u.kind === kind)!;
const start = (w: World, seat: number) => w.kingdom!.starts[seat];
function spot(w: World, building: string, near: Point, seat: number, from = 0): Point {
  const p = w.players[seat], stock = { gold: p.gold, wood: p.wood, ore: p.ore, tier: p.tier };
  Object.assign(p, { gold: 1e4, wood: 1e4, ore: 1e4, tier: 3 });
  try {
    for (let ring = from; ring <= 200; ring += 3) for (let i = 0; i < Math.max(1, ring); i += 2) {
      const angle = i / Math.max(1, ring) * Math.PI * 2, at = { x: near.x + ring * Math.cos(angle), z: near.z + ring * Math.sin(angle) };
      if (!buildRefusal(w, seat, building, at, 0)) return at;
    }
    throw new Error(`no spot for ${building}`);
  } finally { Object.assign(p, stock); }
}
/** A finished building that did not have to be built. */
function stand(w: World, seat: number, kind: Kind, at: Point): Unit {
  const unit = spawn(w, seat, kind, at, -1);
  unit.footprint = { ...unitDefinition(kind).footprint!, yaw: 0 }; unit.facing = 0;
  return unit;
}
const nearFor = (w: World, id: string, seat: number): Point => id === 'lumbermill' ? w.kingdom!.woods.find(p => p.id.startsWith(`woods-${seat}-`))!
  : id === 'goldmine' || id === 'quarry' ? w.kingdom!.deposits.find(d => d.id.startsWith(`deposit-${seat}-`) && d.resource === (id === 'quarry' ? 'ore' : 'gold'))! : start(w, seat);
/** A finished building on ground the player's own action would take. */
function put(w: World, id: string, seat: number, from = 0): Unit {
  // Every seat starts with its Keep.
  if (id === 'keep') return unitOf(w, seat, 'base');
  const definition = kingdomBuildings().find(b => b.id === id)!, p = w.players[seat];
  const stock = { gold: p.gold, wood: p.wood, ore: p.ore, tier: p.tier }, first = w.nextId;
  const at = spot(w, id, nearFor(w, id, seat), seat, from);
  Object.assign(p, { gold: 1e4, wood: 1e4, ore: 1e4, tier: 3 });
  assert.equal(applyAction(w, seat, { type: 'build', building: id, point: at, yaw: 0 }), true, id);
  Object.assign(p, stock);
  const unit = w.units.find(u => u.id === first)!;
  assert.equal(unit.kind, definition.kind);
  delete unit.build; unit.hp = unit.maxHp;
  for (const u of w.units) if (u.job === unit.id) delete u.job;
  return unit;
}
const stock = (w: World, seat: number) => { const { gold, wood, ore } = w.players[seat]; return [gold, wood, ore]; };
const give = (w: World, seat: number, gold: number, wood: number, ore: number) => Object.assign(w.players[seat], { gold, wood, ore });
const strike = (w: World, attacker: Unit, victim: Unit) => damageUnit(w, victim, attacker, 1e9);
const loot = (w: World) => w.effects.filter(e => e.kind === 'plunder');
const notices = (w: World, seat: number) => w.players[seat].notices ?? [];
/** Seat 1's hero is the attacker of these tests; seat 0 is plundered. */
function set() {
  const w = kingdom();
  give(w, 0, 0, 0, 0); give(w, 1, 0, 0, 0);
  return { w, attacker: unitOf(w, 1, 'hero'), at: (n: number) => ({ x: start(w, 0).x + n, z: start(w, 0).z }) };
}

test('a destroyed Cart gives all it carried, to the seat that struck, once', () => {
  const { w, attacker, at } = set();
  const cart = spawn(w, 0, 'cart', at(5), -1);
  cart.carrying = { resource: 'wood', amount: 40 };
  strike(w, attacker, cart);
  strike(w, attacker, cart);
  assert.deepEqual(stock(w, 1), [0, 40, 0]);
  assert.deepEqual(stock(w, 0), [0, 0, 0]);
  assert.deepEqual(w.players[1].plundered, { gold: 0, wood: 40, ore: 0 });
  assert.deepEqual(w.players[0].lostGoods, { gold: 0, wood: 40, ore: 0 });
  assert.equal(notices(w, 1)[0], 'Plundered 40 wood from a Cart.');
  assert.equal(notices(w, 0)[0], 'Plundered from your Cart: 40 wood.');
  assert.equal(loot(w).length, 1);
  assert.deepEqual({ ...loot(w)[0], color: undefined }, { x: cart.x, z: cart.z, radius: 1, life: 2, duration: 2, color: undefined, kind: 'plunder', seat: 1, from: 0, loot: { gold: 0, wood: 40, ore: 0 } });
  const empty = spawn(w, 0, 'cart', at(9), -1);
  strike(w, attacker, empty);
  assert.equal(loot(w).length, 1);
});

test('a producer gives its store and nothing for its cost; two hits at once pay once', () => {
  for (const [kind, resource] of [['goldmine', 'gold'], ['quarry', 'ore'], ['lumbermill', 'wood']] as const) {
    const { w, attacker, at } = set();
    const producer = stand(w, 0, kind, at(12));
    producer.store = 123.7;
    for (let i = 0; i < 2; i++) w.projectileHits.push({ projectileId: 900 + i, attacker: structuredClone(attacker), target: producer.id, remaining: 0.01, damage: 1e9, area: { x: producer.x, z: producer.z, radius: 1 } });
    step(w, 0.05);
    assert.ok(!w.units.includes(producer));
    assert.equal(w.players[1][resource], 123);
    assert.equal(w.players[1].gold + w.players[1].wood + w.players[1].ore, 123);
    assert.equal(loot(w).length, 1);
  }
});

test('the Keep gives half of its owner\'s stock, rounded down', () => {
  const { w, attacker, at } = set();
  give(w, 0, 301, 100, 7);
  const keep = unitOf(w, 0, 'base');
  strike(w, attacker, keep);
  assert.deepEqual(stock(w, 1), [150, 50, 3]);
  assert.deepEqual(stock(w, 0), [151, 50, 4]);
  assert.deepEqual(w.players[0].lostGoods, { gold: 150, wood: 50, ore: 3 });
  assert.equal(notices(w, 1)[0], 'Plundered 150 gold, 50 wood, 3 ore from a Keep.');
});

test('any other finished building gives a quarter of its cost and its owner keeps his stock', () => {
  const expected: [Kind, number[]][] = [['barracks', [30, 20, 0]], ['archeryrange', [35, 20, 0]], ['smithy', [20, 25, 7]], ['farm', [0, 15, 0]], ['market', [45, 25, 0]]];
  for (const [kind, paid] of expected) {
    const { w, attacker, at } = set();
    give(w, 0, 500, 500, 500);
    const building = stand(w, 0, kind, at(12));
    building.queue = ['footman']; building.training = { done: 1, total: 12 };
    strike(w, attacker, building);
    assert.deepEqual(stock(w, 1), paid, kind);
    assert.deepEqual(stock(w, 0), [500, 500, 500]);
  }
});

test('walls, Gates, Towers, unfinished buildings, troops, heroes and builders give nothing', () => {
  const { w, attacker, at } = set();
  give(w, 0, 500, 500, 500);
  const victims = (['timberwall', 'stonewall', 'timbergate', 'stonegate', 'timbertower', 'stonetower'] as const).map((kind, i) => stand(w, 0, kind, at(12 + i * 9)));
  for (const kind of ['base', 'barracks', 'goldmine'] as const) {
    const site = stand(w, 0, kind, { x: at(0).x, z: at(0).z + 14 * victims.length });
    site.build = { done: 1, need: 10, paid: { gold: 100, wood: 100, ore: 0 } }; site.store = 50;
    victims.push(site);
  }
  victims.push(spawn(w, 0, 'footman', at(4)), unitOf(w, 0, 'hero'), unitOf(w, 0, 'builder'));
  const xp = w.players[1].xp;
  for (const victim of victims) strike(w, attacker, victim);
  // A finished Gate is not destroyed: it is forced open (ADR 0016), and gives nothing for that either.
  assert.ok(victims.every(v => v.kind.endsWith('gate') ? v.forced && v.hp === 1 : v.hp <= 0));
  assert.deepEqual(stock(w, 1), [0, 0, 0]);
  assert.deepEqual(stock(w, 0), [500, 500, 500]);
  assert.equal(loot(w).length, 0);
  assert.ok(w.players[1].xp > xp);
});

test('no pay for demolishing, cancelling, an ally or oneself; an ally\'s strike pays the ally', () => {
  const w = kingdom((slot, seat) => { slot.alliance = seat < 2 ? 0 : 1; });
  for (const p of w.players) give(w, p.id, 100, 100, 100);
  const mine = stand(w, 0, 'goldmine', { x: start(w, 0).x + 12, z: start(w, 0).z });
  mine.store = 80;
  kill(w, mine, unitOf(w, 1, 'hero'));
  kill(w, mine, unitOf(w, 0, 'hero'));
  damageUnit(w, mine, unitOf(w, 1, 'hero'), 1e9);
  assert.ok(mine.hp > 0);
  assert.equal(applyAction(w, 0, { type: 'demolish', id: mine.id }), true);
  const site = stand(w, 0, 'barracks', { x: start(w, 0).x + 12, z: start(w, 0).z });
  site.build = { done: 0, need: 10, paid: { gold: 0, wood: 0, ore: 0 } };
  assert.equal(applyAction(w, 0, { type: 'cancelBuild', id: site.id }), true);
  for (const seat of [1, 2, 3]) assert.deepEqual(stock(w, seat), [100, 100, 100]);
  assert.equal(loot(w).length, 0);
  // Seat 3 is seat 2's ally: seat 3 strikes, seat 3 alone is paid.
  const other = stand(w, 0, 'farm', { x: start(w, 0).x + 12, z: start(w, 0).z });
  strike(w, unitOf(w, 3, 'hero'), other);
  assert.deepEqual(stock(w, 3), [100, 115, 100]);
  assert.deepEqual(stock(w, 2), [100, 100, 100]);
});

test('a shot and a Tower man\'s shot still pay their seat when the shooter is gone', () => {
  const { w, at } = set();
  w.balance.kingdom.goods.carts = 0;
  const mine = stand(w, 0, 'goldmine', at(12));
  mine.store = 60;
  const archer = spawn(w, 1, 'archer', at(30));
  archer.garrison = 12345;
  w.projectileHits.push({ projectileId: 901, attacker: structuredClone(archer), target: mine.id, remaining: 0.2, damage: 1e9 });
  w.units.splice(w.units.indexOf(archer), 1);
  run(w, 0.3);
  assert.equal(w.players[1].gold, 60);
});

test('the loaded Cart of a fallen mine still takes its load to the Keep, and pays no one by going', () => {
  const w = kingdom();
  const mine = put(w, 'goldmine', 0);
  mine.store = 100;
  let cart: Unit | undefined;
  for (let i = 0; i < 2400 && !cart; i++) { step(w, 0.05); cart = own(w, 0).find(u => u.producer === mine.id && u.carrying); }
  assert.ok(cart);
  const gold = w.players[0].gold, taker = w.players[1].gold, store = Math.floor(mine.store!);
  strike(w, unitOf(w, 1, 'hero'), mine);
  assert.equal(w.players[1].gold, taker + store);
  for (let i = 0; i < 4000 && w.units.includes(cart); i++) step(w, 0.05);
  assert.ok(!w.units.includes(cart));
  assert.equal(w.players[0].gold, gold + 50);
  assert.equal(w.players[1].gold, taker + store);
});

test('a seat is out in the step its Keep falls, with builders, troops and stock to go on with, and all are told', () => {
  const w = kingdom();
  run(w, 400);
  assert.deepEqual(w.players.map(p => p.eliminated), [false, false, false, false], 'time alone puts nobody out');
  give(w, 0, 5000, 5000, 5000);
  for (let i = 0; i < 5; i++) { spawn(w, 0, 'builder', { ...home(w, 0).rally }, -1); spawn(w, 0, 'footman', { ...home(w, 0).rally }, 0); }
  // A Keep going up beside it, as no player can have one, would not save him either.
  stand(w, 0, 'base', { x: start(w, 0).x + 60, z: start(w, 0).z }).build = { done: 0, need: 60, paid: { gold: 0, wood: 0, ore: 0 } };
  strike(w, unitOf(w, 1, 'hero'), unitOf(w, 0, 'base'));
  assert.equal(w.players[0].eliminated, false);
  step(w, 0.05);
  assert.deepEqual(w.players.map(p => p.eliminated), [true, false, false, false]);
  assert.equal(w.units.filter(u => u.team === 0).length, 0);
  assert.equal(w.players[0].tier, 1);
  assert.equal(w.winner, null);
  assert.equal(notices(w, 0)[0], 'You are out: your Keep has fallen.');
  const name = notices(w, 1)[0].replace(' is out of the match.', '');
  for (const seat of [1, 2, 3]) assert.equal(notices(w, seat)[0], `${name} is out of the match.`);
});

test('an untouched match counts nothing down and tells of no Keep to build', () => {
  const w = kingdom();
  for (const at of [0, 240, 300, 1500, 1800]) {
    w.time = at; run(w, 0.1);
    assert.ok(w.players.every(p => !p.eliminated));
    for (const p of w.players) assert.ok(!(p.notices ?? []).some(n => /Keep/.test(n)), `${at}: ${p.notices}`);
    const hud = buildHud(w, 0, ownSelection(w, 0, undefined));
    assert.ok(!('keepless' in hud) && !('heroWaiting' in hud));
    assert.ok(!('keepLostAt' in w.players[0]) && !('keepWarned' in w.players[0]));
  }
  assert.ok(!('defeat' in w.balance.kingdom));
});

test('everything of a seat that is out is gone, its ground is free, and nothing of it works on', () => {
  const w = kingdom((slot, seat) => { slot.alliance = seat < 2 ? 0 : 1; });
  const keep = unitOf(w, 0, 'base'), barracks = put(w, 'barracks', 0);
  const mine = put(w, 'goldmine', 0);
  barracks.queue = ['footman', 'footman']; barracks.training = { done: 0, total: 12 };
  const gate = stand(w, 0, 'timbergate', { x: start(w, 0).x + 30, z: start(w, 0).z + 30 });
  w.gates.push({ id: gate.id, site: -1, owner: 0, mode: 'auto', open: false, tower: false, towerRemaining: 0, garrison: [], x: gate.x, z: gate.z, facing: 0, openingHalf: 3, lineHalf: 4, passageHalf: 3 });
  const helper = unitOf(w, 1, 'builder');
  barracks.hp -= 50; helper.job = barracks.id;
  run(w, 10);
  const victimHero = unitOf(w, 2, 'hero');
  w.projectileHits.push({ projectileId: 902, attacker: structuredClone(unitOf(w, 0, 'hero')), target: victimHero.id, remaining: 1, damage: 1e9 });
  const places = [keep, barracks, mine].map(u => ({ x: u.x, z: u.z }));
  const stocks = stock(w, 1);
  keep.hp = 0;
  run(w, 0.05);
  assert.equal(w.players[0].eliminated, true);
  assert.equal(own(w, 0).length, 0);
  assert.equal(w.gates.length, 0);
  assert.equal(helper.job, undefined);
  assert.equal(w.projectileHits.some(hit => hit.attacker.team === 0), false);
  assert.equal(loot(w).length, 0);
  assert.deepEqual(stock(w, 1), stocks);
  for (const at of places) assert.ok(bodyFits(at, 1, w.map, w.structures, w.units));
  const gone = stock(w, 0), notes = notices(w, 0);
  run(w, 90);
  assert.equal(own(w, 0).length, 0);
  assert.deepEqual(stock(w, 0), gone);
  assert.deepEqual(notices(w, 0), notes);
  assert.equal(applyAction(w, 0, { type: 'build', building: 'keep', point: places[0], yaw: 0 }), false);
  assert.ok(victimHero.hp > 0);
});

test('an alliance loses only when every allied Keep has fallen: 1v1, 2v2, and all falling at once', () => {
  const fall = (w: World, ...seats: number[]) => { for (const seat of seats) unitOf(w, seat, 'base').hp = 0; step(w, 0.05); };
  const duel = kingdom((slot, seat) => { if (seat > 1) slot.controller = 'closed'; });
  step(duel, 0.05);
  assert.equal(duel.winner, null);
  fall(duel, 0);
  assert.equal(duel.winner, 1);
  assert.equal(buildHud(duel, 0, ownSelection(duel, 0, undefined)).result, 'defeat');

  const pairs = kingdom((slot, seat) => { slot.alliance = seat % 2; });
  fall(pairs, 0);
  assert.deepEqual(pairs.players.map(p => p.eliminated), [true, false, false, false]);
  assert.equal(pairs.winner, null);
  run(pairs, 30);
  assert.equal(pairs.winner, null, 'the ally plays on');
  fall(pairs, 2);
  assert.deepEqual(pairs.players.map(p => p.eliminated), [true, false, true, false]);
  assert.equal(pairs.winner, 1);

  const all = kingdom((slot, seat) => { slot.alliance = seat % 2; if (seat === 3) slot.controller = 'ai'; });
  fall(all, 0, 1, 2, 3);
  assert.ok(all.players.every(p => p.eliminated));
  assert.equal(all.winner, -1);
  step(all, 0.05);
});

test('the hero returns at the Keep after the usual time, a level lower', () => {
  const w = kingdom();
  step(w, 0.05);
  w.players[0].level = 3;
  strike(w, unitOf(w, 1, 'hero'), unitOf(w, 0, 'hero'));
  assert.equal(w.players[0].level, 3 - w.balance.rules.hero.deathLevels);
  const wait = w.players[0].respawn;
  run(w, wait - 1);
  assert.equal(unitOf(w, 0, 'hero'), undefined);
  run(w, 1.2);
  const hero = unitOf(w, 0, 'hero');
  assert.ok(hero);
  assert.ok(distance(hero, home(w, 0).heroSpawn) < 4);
});

test('a hero whose count ends in the step his Keep falls does not return', () => {
  const w = kingdom();
  step(w, 0.05);
  strike(w, unitOf(w, 1, 'hero'), unitOf(w, 0, 'hero'));
  w.players[0].respawn = 0.04;
  unitOf(w, 0, 'base').hp = 0;
  run(w, 1);
  assert.equal(w.players[0].eliminated, true);
  assert.equal(own(w, 0).length, 0);
});

test('a building or a wall on his point does not take him in or shut him out', () => {
  for (const kind of ['farm', 'stonewall'] as const) {
    const w = kingdom();
    const keep = unitOf(w, 0, 'base');
    step(w, 0.05);
    const at = { ...home(w, 0).heroSpawn };
    // On the very spot: a farm, or a wall across the way out from the Keep.
    const block = stand(w, 0, kind, at);
    if (kind === 'stonewall') block.footprint!.yaw = Math.atan2(at.x - keep.x, at.z - keep.z);
    strike(w, unitOf(w, 1, 'hero'), unitOf(w, 0, 'hero'));
    run(w, w.players[0].respawn + 0.2);
    const hero = unitOf(w, 0, 'hero');
    assert.ok(hero, kind);
    assert.ok(bodyFits(hero, statsFor(w, 'hero').radius, w.map, w.structures, w.units.filter(u => u !== hero)), kind);
    assert.ok(distance(hero, keep) < distance(keep, at) + 3, kind);
    const box = buildingBox(w, block)!;
    if (kind === 'stonewall') {
      const side = (p: Point) => Math.sign((p.x - box.x) * Math.sin(box.yaw) + (p.z - box.z) * Math.cos(box.yaw));
      assert.equal(side(hero), side(keep));
    }
  }
});

test('the decoded World is the server\'s, plunder and clocks and all', () => {
  const w = kingdom();
  const encoder = new SnapshotEncoder(), decoder = new SnapshotDecoder();
  step(w, 0.05);
  encoder.next(w); decoder.full(JSON.parse(encoder.full(w)), encoder.seq);
  const send = () => { encoder.next(w); const delta = JSON.parse(encoder.delta()!); assert.ok(decoder.delta(encoder.seq, delta.base, delta.patch, delta.fx)); };
  const mine = stand(w, 0, 'goldmine', { x: start(w, 0).x + 12, z: start(w, 0).z });
  mine.store = 90;
  strike(w, unitOf(w, 1, 'hero'), mine);
  strike(w, unitOf(w, 1, 'hero'), unitOf(w, 0, 'hero'));
  step(w, 0.05); send();
  assert.equal(decoder.world!.effects.filter(e => e.kind === 'plunder')[0].loot!.gold, 90);
  unitOf(w, 0, 'base').hp = 0; step(w, 0.05); send();
  assert.equal(decoder.world!.players[0].eliminated, true);
  const full = new SnapshotDecoder().full(quantize(worldSnapshot(w)) as unknown as ReturnType<typeof worldSnapshot>);
  for (const world of [decoder.world!, full]) {
    assert.deepEqual(quantize(world.players), quantize(worldSnapshot(w).players));
    assert.deepEqual(world.units.map(u => u.id), w.units.map(u => u.id));
    assert.equal(world.winner, w.winner);
  }
});

test('ten minutes with four seats fighting and plundering: no throw', t => {
  const w = kingdom();
  for (const p of w.players) give(w, p.id, 1e4, 1e4, 1e4);
  for (let seat = 0; seat < 4; seat++) for (const id of ['farm', 'lumbermill', 'goldmine', 'quarry', 'barracks']) {
    const unit = put(w, id, seat);
    if (resourceMadeBy(unit.kind)) staff(w, unit);
  }
  let ticks = 0;
  run(w, 600, () => {
    if (ticks === 1) for (const p of w.players) for (let i = 0; i < 10; i++) spawn(w, p.id, 'footman', { x: start(w, p.id).x + i, z: start(w, p.id).z }, 0);
    if (ticks++ % 600 || w.winner !== null) return;
    for (const p of w.players) {
      if (p.eliminated) continue;
      const barracks = unitOf(w, p.id, 'barracks');
      if (barracks) applyAction(w, p.id, { type: 'train', building: barracks.id, kind: 'footman', count: 3 });
      // Seats go for their neighbour's Carts and buildings, the producers first.
      const theirs = own(w, (p.id + 1) % 4);
      const enemy = theirs.find(u => u.kind === 'cart') ?? theirs.find(u => u.kind === 'goldmine' || u.kind === 'lumbermill' || u.kind === 'farm') ?? theirs.find(u => u.footprint && isFinished(u));
      const army = own(w, p.id).filter(u => u.kind === 'footman' || u.kind === 'hero').map(u => u.id);
      if (army.length && enemy) applyAction(w, p.id, { type: 'order', ids: army, order: 'attack', point: { x: enemy.x, z: enemy.z }, target: enemy.id });
    }
  });
  assert.ok(w.players.some(p => p.plundered), 'something was plundered');
  t.diagnostic(`out ${w.players.filter(p => p.eliminated).length}; plundered ${JSON.stringify(w.players.map(p => p.plundered))}; winner ${w.winner}`);
});
