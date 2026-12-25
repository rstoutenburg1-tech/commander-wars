import assert from 'node:assert/strict';
import test from 'node:test';
import { damageUnit } from '../src/game/combat';
import { actionRefusal, applyAction, applyAiAction, bodyFits, boxDistance, buildHud, createWorld, defaultSettings, distance, ownSelection, spawn, step, type GameAction, type Point, type Unit, type World } from '../src/game/core';
import { inMerchantZone } from '../src/game/items';
import { buildingBox, buildRefusal, isFinished, stepSight, tradeGold, wallRefusal } from '../src/game/kingdom';
import { moveWithGates } from '../src/game/structures';
import { statsFor, unitDefinition, type Kind } from '../src/game/units';
import { quantize, SnapshotDecoder } from '../src/network/delta';
import { SeatEncoder, seatSnapshot } from '../src/network/seat-snapshot';
import { LeakCheck } from './fixtures/leak-check';
import { lit } from './fixtures/lit';
import { staff } from './fixtures/workers';

// Kingdom mode (ADR 0016): the Market and its Caravans.

/** A Kingdom World in which no seat is out for want of a Keep. */
function kingdom() {
  const w = createWorld({ ...defaultSettings(), mode: 'kingdom' });
  w.balance = structuredClone(w.balance); w.balance.kingdom.defeat.withoutKeep = Infinity;
  return w;
}
const unitOf = (w: World, team: number, kind: string) => w.units.find(u => u.team === team && u.kind === kind)!;
const rich = (w: World) => { for (const p of w.players) { p.gold = p.wood = p.ore = 10000; p.tier = 2; } };
const run = (w: World, seconds: number, each?: () => void) => { for (let i = 0; i < Math.round(seconds / 0.05); i++) { step(w, 0.05); each?.(); } };
function until(w: World, limit: number, done: () => boolean, each?: () => void): number {
  const from = w.time;
  while (!done()) { assert.ok(w.time - from < limit, `not done within ${limit} s`); step(w, 0.05); each?.(); }
  return w.time - from;
}
const start = (w: World, team = 0) => w.kingdom!.starts[team];
const caravans = (w: World, team = 0) => w.units.filter(u => u.team === team && u.kind === 'caravan' && u.hp > 0);
const added = (w: World, act: () => void) => { const before = w.nextId; act(); return w.units.filter(u => u.id >= before); };
function doAction(w: World, action: GameAction, seat = 0) { assert.equal(applyAction(w, seat, action), true, `${action.type}: ${actionRefusal(w, seat, action)?.reason}`); }
const reason = (w: World, action: unknown, seat = 0) => actionRefusal(w, seat, action)?.reason ?? null;
const rules = (w: World) => w.balance.kingdom.trade;
const finish = (unit: Unit) => { delete unit.build; unit.hp = unit.maxHp; };
/** A finished building that did not have to be built. */
function stand(w: World, team: number, kind: Kind, at: Point, yaw = 0): Unit {
  const unit = spawn(w, team, kind, at, -1);
  unit.footprint = { ...unitDefinition(kind).footprint!, yaw }; unit.facing = yaw;
  return unit;
}
/** Works the sight out again. */
function look(w: World) { w.step = (w.step ?? 0) + 1; stepSight(w); }
/** A finished building placed by the player's own action at open ground near a point, with stock and Tier for set-up only. */
function put(w: World, building: string, near: Point, seat = 0, from = 0): Unit {
  const stock = { ...w.players[seat] }, balance = w.balance;
  // The ground is chosen as if the seat had looked at it.
  lit(w); look(w);
  Object.assign(w.players[seat], { gold: 10000, wood: 10000, ore: 10000, tier: 2 });
  try {
    for (let ring = from; ring <= 200; ring += 3) for (let i = 0; i < Math.max(1, ring); i += 2) {
      const angle = i / Math.max(1, ring) * Math.PI * 2, point = { x: near.x + ring * Math.cos(angle), z: near.z + ring * Math.sin(angle) };
      if (buildRefusal(w, seat, building, point, 0)) continue;
      const [unit] = added(w, () => doAction(w, { type: 'build', building, point, yaw: 0 }, seat));
      finish(unit);
      for (const u of w.units) if (u.job === unit.id) delete u.job;
      return unit;
    }
    throw new Error(`no spot for ${building} near ${near.x}, ${near.z}`);
  } finally { w.balance = balance; delete w.fog; look(w); Object.assign(w.players[seat], { gold: stock.gold, wood: stock.wood, ore: stock.ore, tier: stock.tier }); }
}
/** A point so far from the merchant toward the seat's start. */
function fromMerchant(w: World, away: number, team = 0): Point {
  const m = w.map.merchant, s = start(w, team), dx = s.x - m.x, dz = s.z - m.z, length = Math.hypot(dx, dz);
  return { x: m.x + dx / length * away, z: m.z + dz / length * away };
}
/** A Keep and a Market for seat 0, the Caravan not yet made, wood in stock and no gold. */
function trading(away = 120, wood = 200) {
  const w = kingdom(); rich(w);
  const keep = put(w, 'keep', start(w)), market = put(w, 'market', fromMerchant(w, away));
  Object.assign(w.players[0], { gold: 0, wood, ore: 0 });
  return { w, keep, market };
}
const one = (w: World) => caravans(w)[0];
const notices = (w: World, pattern: RegExp) => (w.players[0].notices ?? []).filter(n => pattern.test(n));
const near = (w: World, unit: Unit, building: Unit) => boxDistance(unit, buildingBox(w, building)!) <= w.balance.kingdom.goods.reach;

test('a whole run: the stock pays 80, the merchant pays by the distance, the seat is paid at the Market', () => {
  const { w, market, keep } = trading();
  run(w, 1.9);
  assert.equal(caravans(w).length, 0);
  run(w, 0.2);
  const c = one(w);
  assert.equal(caravans(w).length, 1);
  assert.deepEqual([c.market, c.regiment, c.speed, c.maxHp], [market.id, -1, 2.72, 780 * (1 + w.balance.tuning.hero.unitStatsPerTier)]);
  assert.equal(statsFor(w, 'caravan').speed, statsFor(w, 'cart').speed * 0.8);
  assert.equal(statsFor(w, 'caravan').hp, statsFor(w, 'cart').hp * 3);
  assert.equal(buildHud(w, 0, ownSelection(w, 0, undefined)).troops!.have, 0);
  assert.equal(applyAction(w, 0, { type: 'order', ids: [c.id], order: 'move', point: { x: 0, z: 0 } }), true);
  assert.equal(c.tactical, false);
  assert.equal(market.trade!.sell, 'wood');
  const price = tradeGold(w, market, 'wood'), away = distance(market, w.map.merchant) - w.map.merchant.radius;
  assert.equal(price, Math.round(80 * (away / 55 - 0.1)));
  until(w, 10, () => !!c.carrying);
  assert.deepEqual(c.carrying, { resource: 'wood', amount: 80 });
  assert.equal(w.players[0].wood, 120);
  assert.equal(c.haul, 'loading');
  const loaded = w.time, hauls: string[] = [];
  const note = () => { if (hauls.at(-1) !== c.haul) hauls.push(c.haul!); };
  note();
  until(w, 10, () => c.haul === 'toMerchant', note);
  assert.ok(w.time - loaded >= 4 - 1e-6);
  until(w, 200, () => c.haul === 'selling', note);
  assert.ok(inMerchantZone(c, w.map));
  const sold = w.time;
  until(w, 10, () => c.carrying!.resource === 'gold', note);
  assert.ok(Math.abs(w.time - sold - 4) < 0.11);
  assert.deepEqual(c.carrying, { resource: 'gold', amount: price });
  assert.equal(w.players[0].gold, 0);
  until(w, 200, () => w.players[0].gold > 0, note);
  assert.equal(w.players[0].gold, price);
  assert.ok(near(w, c, market) && !near(w, c, keep));
  assert.deepEqual(hauls, ['loading', 'toMerchant', 'selling', 'returning', 'unloading', 'returning']);
  assert.deepEqual(notices(w, /first Caravan/), [`Your first Caravan has returned with ${price} gold.`]);
  // The second load, and then 40 wood are too few.
  until(w, 400, () => w.players[0].gold === 2 * price);
  assert.equal(notices(w, /first Caravan/).length, 1);
  assert.equal(w.players[0].wood, 40);
});

test('with too little to sell it waits, says so once until it loads again, and sells nothing on off', () => {
  const { w } = trading(80, 79);
  run(w, 30);
  const c = one(w);
  assert.equal(c.haul, 'waiting'); assert.equal(c.carrying, undefined); assert.equal(w.players[0].wood, 79);
  assert.deepEqual(notices(w, /waiting for/), ['Your Caravan is waiting for wood to sell.']);
  w.players[0].wood = 100;
  until(w, 2, () => !!c.carrying);
  assert.equal(w.players[0].wood, 20);
  until(w, 400, () => w.players[0].gold > 0);
  run(w, 30);
  assert.equal(c.haul, 'waiting');
  assert.equal(notices(w, /waiting for/).length, 2);
  doAction(w, { type: 'trade', building: c.market!, sell: 'off' });
  w.players[0].wood = 1000; w.players[0].notices = [];
  run(w, 30);
  assert.equal(c.haul, 'waiting'); assert.equal(c.carrying, undefined); assert.equal(w.players[0].wood, 1000);
  assert.deepEqual(w.players[0].notices, []);
});

test('the setting counts from the next loading; ore earns more; every refusal', () => {
  const { w, market, keep } = trading(80, 200);
  w.players[0].ore = 200;
  until(w, 20, () => !!one(w)?.carrying);
  const c = one(w), wood = tradeGold(w, market, 'wood'), ore = tradeGold(w, market, 'ore');
  assert.ok(ore > wood * 1.4);
  doAction(w, { type: 'trade', building: market.id, sell: 'ore' });
  assert.deepEqual(market.trade, { sell: 'ore' });
  assert.deepEqual(c.carrying, { resource: 'wood', amount: 80 });
  assert.equal(c.bargain, wood);
  until(w, 400, () => w.players[0].gold === wood);
  until(w, 20, () => c.carrying?.resource === 'ore');
  assert.equal(w.players[0].ore, 120);
  assert.equal(c.bargain, ore);

  const action = (building: unknown, sell: unknown) => ({ type: 'trade', building, sell });
  assert.equal(reason(createWorld(), action(1, 'wood')), 'not-kingdom');
  assert.equal(reason(w, action(market.id, 'gold')), 'invalid');
  assert.equal(reason(w, action('7', 'wood')), 'invalid');
  assert.equal(reason(w, action(market.id, 'wood'), 1), 'not-yours');
  assert.equal(reason(w, action(99999, 'wood')), 'not-yours');
  assert.equal(reason(w, action(keep.id, 'wood')), 'cannot-trade');
  const site = stand(w, 0, 'market', fromMerchant(w, 150));
  site.build = { done: 0, need: 40, paid: { gold: 0, wood: 0, ore: 0 } };
  assert.equal(reason(w, action(site.id, 'wood')), 'unfinished');
  assert.equal(applyAction(w, 0, action(site.id, 'wood')), false);
  assert.equal(applyAiAction(w, 0, action(market.id, 'wood')), false);
  assert.equal(reason(w, action(market.id, 'wood')), null);
});

test('a player may have at most two Markets', () => {
  const w = lit(kingdom()); rich(w);
  put(w, 'keep', start(w)); put(w, 'market', fromMerchant(w, 100));
  const at = fromMerchant(w, 150);
  let point: Point | undefined;
  for (let i = 0; i < 200 && !point; i++) { const p = { x: at.x + (i % 20) * 4, z: at.z + Math.floor(i / 20) * 4 }; if (!buildRefusal(w, 0, 'market', p, 0)) point = p; }
  const [second] = added(w, () => doAction(w, { type: 'build', building: 'market', point: point! }));
  assert.ok(second.build, 'one under construction counts');
  assert.equal(reason(w, { type: 'build', building: 'market', point: fromMerchant(w, 200) }), 'limit');
  assert.equal(applyAction(w, 0, { type: 'build', building: 'market', point: fromMerchant(w, 200) }), false);
  second.hp = 0; run(w, 0.1);
  assert.notEqual(reason(w, { type: 'build', building: 'market', point: fromMerchant(w, 200) }), 'limit');
});

test('the farther the Market the more for a load and for a minute', t => {
  const w = kingdom();
  const m = w.map.merchant, speed = statsFor(w, 'caravan').speed, trade = rules(w), still = trade.loadSeconds + trade.sellSeconds + w.balance.kingdom.goods.unloadSeconds;
  let last = 0, gold = 0;
  for (let away = 30; away <= 450; away += 30) {
    const price = tradeGold(w, { x: m.x + m.radius + away, z: m.z }, 'wood'), each = price / (2 * away / speed + still);
    assert.ok(price > gold && each >= last, `${away}: ${price}, ${each}`);
    gold = price; last = each;
  }
  assert.equal(tradeGold(w, { x: m.x + 2000, z: m.z }, 'wood'), tradeGold(w, { x: m.x + m.radius + trade.cap, z: m.z }, 'wood'), 'capped');
  const measured = (away: number) => {
    const { w: world, market } = trading(away, 100000);
    const paid: { at: number; gold: number }[] = [];
    let gold = 0;
    run(world, 600, () => { if (world.players[0].gold !== gold) { paid.push({ at: world.time, gold: world.players[0].gold - gold }); gold = world.players[0].gold; } });
    return { each: paid[1].gold / (paid[1].at - paid[0].at) * 60, away: distance(market, world.map.merchant) - world.map.merchant.radius };
  };
  const close = measured(90), far = measured(260);
  t.diagnostic(`${close.away.toFixed(0)} m earns ${close.each.toFixed(0)} gold a minute, ${far.away.toFixed(0)} m earns ${far.each.toFixed(0)}`);
  assert.ok(far.each >= close.each);
});

test('an ambush takes a Caravan with its load aboard, outward and homeward; a lost one is replaced after a minute for nothing', () => {
  for (const state of ['toMerchant', 'returning'] as const) {
    const { w, market } = trading(150, 400);
    until(w, 300, () => one(w)?.haul === state && !!one(w).carrying && !inMerchantZone(one(w), w.map));
    const c = one(w), hero = unitOf(w, 1, 'hero'), aboard = { ...c.carrying! };
    const stock = { ...w.players[0] }, told = () => notices(w, /Your Caravan is under attack/).length;
    assert.equal(aboard.resource, state === 'toMerchant' ? 'wood' : 'gold');
    damageUnit(w, c, hero, 1); damageUnit(w, c, hero, 1);
    assert.equal(told(), 1);
    damageUnit(w, c, hero, 100000);
    assert.ok(c.hp <= 0);
    assert.deepEqual(c.carrying, aboard);
    run(w, rules(w).replaceSeconds - 1);
    assert.equal(caravans(w).length, 0);
    run(w, 1.5);
    assert.equal(caravans(w).length, 1);
    assert.equal(one(w).market, market.id);
    assert.equal(w.players[0].ore, stock.ore);
    assert.equal(w.players[0].gold, stock.gold);
  }
});

test('while it sells a Caravan is in the merchant\'s zone, where nothing hurts or hunts it, and it is not walked out', () => {
  const { w } = trading(100, 200);
  until(w, 200, () => one(w)?.haul === 'selling');
  const c = one(w), m = w.map.merchant, out = Math.atan2(c.z - m.z, c.x - m.x), hp = c.hp;
  assert.ok(distance(c, m) <= m.radius - rules(w).inset + 0.01, `${distance(c, m)}`);
  assert.ok(distance(c, m) > m.radius - 15, 'near the rim');
  const archer = spawn(w, 1, 'archer', { x: m.x + Math.cos(out) * (m.radius + 4), z: m.z + Math.sin(out) * (m.radius + 4) }, 1);
  archer.speed = 0;
  const at = { x: c.x, z: c.z };
  run(w, rules(w).sellSeconds - 0.3);
  assert.equal(c.hp, hp); assert.equal(c.haul, 'selling'); assert.notEqual(archer.autoTarget, c.id);
  assert.ok(distance(c, at) < 2, 'it stays where it is');
  damageUnit(w, c, archer, 1000);
  assert.equal(c.hp, hp);
});

test('several Caravans at the merchant leave each other and the hero room', () => {
  const w = kingdom(); rich(w);
  put(w, 'keep', start(w)); put(w, 'market', fromMerchant(w, 100)); put(w, 'market', fromMerchant(w, 100), 0, 24);
  const hero = unitOf(w, 0, 'hero');
  doAction(w, { type: 'order', ids: [hero.id], order: 'move', point: w.map.merchant });
  const sold = new Set<number>();
  run(w, 400, () => { for (const c of caravans(w)) if (c.haul === 'selling') sold.add(c.id); });
  assert.equal(sold.size, 2);
  assert.ok(inMerchantZone(hero, w.map));
});

test('a Market that is destroyed: an empty Caravan is gone at once', () => {
  const { w, market } = trading(100, 0);
  until(w, 30, () => one(w)?.haul === 'waiting');
  const c = one(w), xp = w.players.map(p => p.xp);
  market.hp = 0; run(w, 0.1);
  assert.equal(w.units.includes(c), false);
  assert.ok(w.fog!.removed[c.id]);
  assert.deepEqual(w.players.map(p => p.xp), xp);
});

test('a Market that is destroyed or demolished while the Caravan loads or walks out: it sells and takes the gold to the Keep', () => {
  for (const [state, how] of [['loading', 'demolish'], ['toMerchant', 'destroy'], ['selling', 'destroy']] as const) {
    const { w, market, keep } = trading(120, 80);
    // Another Market, nearer to the merchant than the Keep, makes no difference to one that is on its way out.
    const other = put(w, 'market', fromMerchant(w, 60));
    doAction(w, { type: 'trade', building: other.id, sell: 'off' });
    until(w, 300, () => caravans(w).some(c => c.market === market.id && c.haul === state));
    const c = caravans(w).find(c => c.market === market.id)!, price = c.bargain!;
    if (how === 'demolish') doAction(w, { type: 'demolish', id: market.id }); else market.hp = 0;
    until(w, 300, () => c.carrying?.resource === 'gold');
    until(w, 300, () => w.players[0].gold > 0);
    assert.equal(w.players[0].gold, price, state);
    assert.ok(near(w, c, keep), state);
    assert.equal(w.units.includes(c) && c.hp > 0, false);
  }
});

test('a Market that is destroyed while the Caravan walks home: the gold goes to the Keep or a nearer own Market', () => {
  for (const second of [false, true]) {
    const { w, market, keep } = trading(150, 80);
    until(w, 300, () => one(w)?.haul === 'returning' && one(w).carrying?.resource === 'gold');
    const c = one(w), price = c.carrying!.amount;
    let target = keep;
    if (second) { target = stand(w, 0, 'market', { x: c.x + 16, z: c.z + 4 }); doAction(w, { type: 'trade', building: target.id, sell: 'off' }); }
    market.hp = 0;
    until(w, 300, () => w.players[0].gold > 0);
    assert.equal(w.players[0].gold, price);
    assert.ok(near(w, c, target), `second ${second}`);
    assert.equal(w.units.includes(c) && c.hp > 0, false);
  }
});

test('with no Keep and no Market it waits with its gold, and goes on when there is a Keep', () => {
  const { w, market, keep } = trading(120, 80);
  until(w, 300, () => one(w)?.haul === 'returning' && one(w).carrying?.resource === 'gold');
  const c = one(w), price = c.carrying!.amount;
  market.hp = 0; keep.hp = 0;
  run(w, 60);
  assert.equal(c.haul, 'waiting'); assert.deepEqual(c.carrying, { resource: 'gold', amount: price });
  put(w, 'keep', start(w), 0, 30);
  until(w, 300, () => w.players[0].gold > 0);
  assert.equal(w.players[0].gold, price);
});

/** A ring of five walls with a Gate in it, round a Market. */
function gated() {
  const w = lit(kingdom()); rich(w);
  put(w, 'keep', start(w));
  const corners = (c: Point) => [0.31, 1.67, 2.83, 4.02, 5.33].map((angle, i) => ({ x: c.x + Math.cos(angle) * (30 + (i % 2) * 3), z: c.z + Math.sin(angle) * (30 + (i % 2) * 3) }));
  let centre: Point | undefined;
  for (let r = 0; r < 200 && !centre; r += 4) for (let i = 0; i < 24 && !centre; i++) {
    const c = { x: 70 + r * Math.cos(i / 24 * Math.PI * 2), z: 70 + r * Math.sin(i / 24 * Math.PI * 2) }, ring = corners(c);
    if (ring.every((a, k) => !wallRefusal(w, 0, a, ring[(k + 1) % 5])) && !buildRefusal(w, 0, 'market', c, 0)) centre = c;
  }
  assert.ok(centre);
  const market = put(w, 'market', centre!), ring = corners(centre!);
  for (let k = 0; k < 5; k++) doAction(w, { type: 'buildWall', from: ring[k], to: ring[(k + 1) % 5] });
  for (const u of w.units) if (u.build) finish(u);
  let gate: Unit | undefined;
  // In the side of the ring that looks toward the merchant.
  const sides = ring.map((a, k) => ({ x: (a.x + ring[(k + 1) % 5].x) / 2, z: (a.z + ring[(k + 1) % 5].z) / 2 })).sort((a, b) => distance(a, w.map.merchant) - distance(b, w.map.merchant));
  for (const side of sides) if (!gate && !buildRefusal(w, 0, 'gate', side, 0)) [gate] = added(w, () => doAction(w, { type: 'build', building: 'gate', point: side }));
  finish(gate!);
  for (const u of w.units) delete u.job;
  Object.assign(w.players[0], { gold: 0, wood: 400, ore: 0 });
  return { w, market, gate: gate! };
}

test('a Kingdom Gate on Auto lets a Caravan through both ways, and a locked one shuts it in and out with the Cart\'s words', () => {
  const { w, gate } = gated();
  const entry = w.gates.find(g => g.id === gate.id)!;
  const side = (p: Point) => Math.sign((p.x - entry.x) * Math.sin(entry.facing) + (p.z - entry.z) * Math.cos(entry.facing));
  until(w, 60, () => !!one(w)?.carrying);
  const c = one(w), inside = side(c);
  until(w, 400, () => c.carrying?.resource === 'gold');
  assert.equal(side(c), -inside, 'out through the Gate');
  until(w, 400, () => w.players[0].gold > 0);
  assert.equal(side(c), inside, 'and home through it');
  until(w, 60, () => c.haul === 'toMerchant');
  doAction(w, { type: 'gate', action: 'lock', gate: gate.id });
  run(w, 120);
  assert.equal(c.haul, 'waiting'); assert.equal(side(c), inside);
  assert.deepEqual(notices(w, /no way/), ['A Caravan of yours can find no way and is waiting.']);
  doAction(w, { type: 'gate', action: 'auto', gate: gate.id });
  until(w, 400, () => c.carrying?.resource === 'gold');
  // Shut out on the way home.
  run(w, 10);
  doAction(w, { type: 'gate', action: 'lock', gate: gate.id });
  const gold = w.players[0].gold;
  run(w, 200);
  assert.equal(c.haul, 'waiting'); assert.equal(side(c), -inside); assert.equal(w.players[0].gold, gold);
  doAction(w, { type: 'gate', action: 'holdOpen', gate: gate.id });
  until(w, 400, () => w.players[0].gold > gold);
});

test('a Caravan gets past the corner of its own Market in a narrow place, as its body is no wider than a route', () => {
  const w = kingdom();
  assert.equal(statsFor(w, 'caravan').radius, 0.75);
  stand(w, 2, 'market', { x: 158, z: -179.2 });
  const c = spawn(w, 2, 'caravan', { x: 168.38, z: -188.05 }, -1), goal = { x: -67.7, z: -41.8 };
  for (let i = 0; i < 2600; i++) moveWithGates(w, c, goal, 0.136);
  assert.ok(distance(c, goal) < 2, `stopped at ${c.x.toFixed(1)}, ${c.z.toFixed(1)}`);
});

test('the HUD says what a Market sells and what a Caravan has aboard; an enemy is told what of a Cart and never the setting', () => {
  const { w, market } = trading(100, 200);
  until(w, 20, () => !!one(w)?.carrying);
  const c = one(w), hud = (id: number) => buildHud(w, 0, ownSelection(w, 0, { ids: [id], regiments: [] })).selection.unit!;
  assert.deepEqual(hud(market.id).trade, { sell: 'wood', load: 80, gold: { wood: tradeGold(w, market, 'wood'), ore: tradeGold(w, market, 'ore') }, caravans: 1 });
  assert.deepEqual(hud(c.id).carrying, { resource: 'wood', amount: 80 });
  assert.equal(hud(c.id).bargain, tradeGold(w, market, 'wood'));
  const scout = spawn(w, 1, 'hero', { x: c.x + 5, z: c.z + 5 }, -1), other = spawn(w, 1, 'hero', { x: market.x + 14, z: market.z }, -1);
  scout.speed = other.speed = 0;
  const theirs = seatSnapshot(w, 1);
  const seen = theirs.units.find(u => u.id === c.id)!, shop = theirs.units.find(u => u.id === market.id)!;
  assert.deepEqual(seen.carrying, { resource: 'wood', amount: 80 });
  assert.deepEqual([seen.haul, seen.bargain, seen.market, seen.toldShort], ['loading', undefined, undefined, undefined]);
  assert.equal(shop.trade, undefined);
});

/** Carts and Caravans stay on open ground, and a walking one is never where it was ten seconds before. */
function watcher(w: World) {
  const seen = new Map<number, { x: number; z: number; since: number }>();
  let worst = 0;
  return {
    check() {
      for (const u of w.units) if ((u.kind === 'cart' || u.kind === 'caravan') && u.hp > 0) {
        assert.ok(bodyFits(u, 0.45, w.map, w.structures, w.units), `${u.kind} ${u.id} left open ground at ${u.x.toFixed(2)}, ${u.z.toFixed(2)} at ${w.time.toFixed(1)}`);
        const walking = u.haul === 'toKeep' || u.haul === 'returning' || u.haul === 'toMerchant', last = seen.get(u.id);
        if (!walking || !last || distance(u, last) > 1) seen.set(u.id, { x: u.x, z: u.z, since: w.time });
        else { worst = Math.max(worst, w.time - last.since); assert.ok(w.time - last.since <= 10, `${u.kind} ${u.id} (${u.haul}) stood at ${u.x.toFixed(1)}, ${u.z.toFixed(1)} until ${w.time.toFixed(1)}`); }
      }
    },
    worst: () => worst,
  };
}

test('ten minutes of four seats with two Markets each: nobody sticks, every seat\'s decoded World is its snapshot, nothing leaks', t => {
  const w = kingdom(); rich(w);
  for (let seat = 0; seat < 4; seat++) {
    put(w, 'keep', start(w, seat), seat);
    put(w, 'market', fromMerchant(w, 90, seat), seat);
    put(w, 'market', fromMerchant(w, 160, seat), seat);
    staff(w, put(w, 'goldmine', w.kingdom!.deposits.find(d => d.id.startsWith(`deposit-${seat}-`) && d.resource === 'gold')!, seat));
    Object.assign(w.players[seat], { gold: 0, wood: 3000, ore: 3000 });
  }
  const second = w.units.filter(u => u.kind === 'market').filter((_m, i) => i % 2);
  for (const market of second) doAction(w, { type: 'trade', building: market.id, sell: 'ore' }, market.team);
  const watch = watcher(w), leaks = new LeakCheck(), encoders = [0, 1, 2, 3].map(seat => new SeatEncoder(seat)), decoders = encoders.map(() => new SnapshotDecoder());
  encoders.forEach((encoder, seat) => { const m = encoder.next(w); decoders[seat].full(JSON.parse(m.full()), m.seq); });
  let ticks = 0, checked = 0;
  const returned = new Set<number>();
  leaks.watch(w);
  run(w, 600, () => {
    watch.check(); leaks.watch(w);
    for (const c of w.units) if (c.kind === 'caravan' && c.haul === 'unloading') returned.add(c.id);
    if (++ticks % 20) return;
    const views = new Map();
    encoders.forEach((encoder, seat) => {
      const m = encoder.next(w, views), delta = JSON.parse(m.delta()!), client = decoders[seat].delta(m.seq, delta.base, delta.patch, delta.fx, m.left)!;
      assert.ok(client);
      assert.deepEqual(leaks.check(w, seat, { type: 'delta', ...delta }, client), [], `seat ${seat} at ${w.time.toFixed(1)}`);
      checked++;
      if (ticks % 2000) return;
      const got = quantize(client) as unknown as World, want = quantize(seatSnapshot(w, seat)) as unknown as World;
      assert.deepEqual(got.units, want.units, `seat ${seat}`);
      assert.deepEqual(got.players, want.players, `seat ${seat}`);
    });
  });
  assert.equal(returned.size, 8, 'every Caravan came home');
  for (const p of w.players) assert.ok(!p.notices?.some(n => /no way/.test(n)), p.notices?.join(' '));
  t.diagnostic(`${checked} messages; longest standstill ${watch.worst().toFixed(1)} s; gold ${w.players.map(p => p.gold).join(', ')}`);
  assert.ok(w.units.every(u => isFinished(u)));
});
