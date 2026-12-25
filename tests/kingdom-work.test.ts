import assert from 'node:assert/strict';
import { lit } from './fixtures/lit';
import test from 'node:test';
import { placesToSwing, damageUnit } from '../src/game/combat';
import { actionRefusal, applyAction, applyAiAction, boxDistance, createWorld, defaultSettings, home, placeUnit, route, spawn, step, walkable, type Point, type Unit, type World } from '../src/game/core';
import { buildingBox, buildRefusal, isFinished, kingdomBuildings } from '../src/game/kingdom';
import type { Obstacle, ObstacleFile } from '../src/game/maps';
import { unitDefinition, type Kind } from '../src/game/units';
import { SnapshotDecoder, SnapshotEncoder, worldSnapshot } from '../src/network/delta';

// Kingdom mode (ADR 0016): builders build and repair, and buildings are fought over and destroyed.

const kingdom = (obstacles?: ObstacleFile) => lit(createWorld({ ...defaultSettings(), mode: 'kingdom' }, obstacles ? { obstacles } : {}));
const unitOf = (w: World, team: number, kind: string) => w.units.find(u => u.team === team && u.kind === kind)!;
const rich = (w: World) => { for (const p of w.players) { p.gold = p.wood = p.ore = 10000; p.tier = 2; } };
const run = (w: World, seconds: number, each?: () => void) => { for (let i = 0; i < Math.round(seconds / 0.05); i++) { step(w, 0.05); each?.(); } };
/** Steps until `done`, and returns the simulated seconds it took. */
function until(w: World, limit: number, done: () => boolean): number {
  const from = w.time;
  while (!done()) { assert.ok(w.time - from < limit, `not done within ${limit} s`); step(w, 0.05); }
  return w.time - from;
}
const start = (w: World, team = 0) => w.kingdom!.starts[team];
/** Open ground in the middle of the arena, away from the merchant. */
const MIDDLE = { x: 60, z: 60 };

function spot(w: World, building: string, near: Point, seat = 0, yaw = 0): Point {
  for (let ring = 0; ring <= 150; ring += 3) for (let i = 0; i < Math.max(1, ring); i += 2) {
    const angle = i / Math.max(1, ring) * Math.PI * 2, at = { x: near.x + ring * Math.cos(angle), z: near.z + ring * Math.sin(angle) };
    if (!buildRefusal(w, seat, building, at, yaw)) return at;
  }
  throw new Error(`no spot for ${building} near ${near.x}, ${near.z}`);
}
function place(w: World, building: string, near: Point, seat = 0, yaw = 0, ids?: number[]): Unit {
  const at = spot(w, building, near, seat, yaw), before = w.nextId;
  assert.equal(applyAction(w, seat, { type: 'build', building, point: at, yaw, ids }), true);
  return w.units.find(u => u.id === before)!;
}
/** A finished building that did not have to be built. */
function stand(w: World, team: number, kind: Kind, at: Point, yaw = 0, hp?: number): Unit {
  const unit = spawn(w, team, kind, at, -1);
  unit.footprint = { ...unitDefinition(kind).footprint!, yaw }; unit.facing = yaw;
  if (hp !== undefined) unit.hp = unit.maxHp = hp;
  return unit;
}
const troops = (w: World, team: number, kind: Kind, count: number, at: Point, regiment = 1) =>
  Array.from({ length: count }, (_, i) => spawn(w, team, kind, { x: at.x + (i % 8) * 1.4, z: at.z + Math.floor(i / 8) * 1.4 }, regiment));
function attack(w: World, team: number, men: readonly Unit[], target: Unit) {
  for (let i = 0; i < men.length; i += 30) assert.equal(applyAction(w, team, { type: 'order', ids: men.slice(i, i + 30).map(u => u.id), order: 'attack', point: { x: target.x, z: target.z }, target: target.id }), true);
}
const work = (w: World, ids: Unit[], target: Unit, seat = 0) => applyAction(w, seat, { type: 'work', ids: ids.map(u => u.id), target: target.id });
const refused = (w: World, ids: Unit[], target: Unit, seat = 0) => actionRefusal(w, seat, { type: 'work', ids: ids.map(u => u.id), target: target.id })?.reason ?? null;

test('from a fresh match through player actions the builder puts up a Keep, a Farm, a Lumber Mill, a Gold Mine and a Barracks', t => {
  const w = kingdom(), builder = unitOf(w, 0, 'builder');
  const woods = w.kingdom!.woods.find(p => p.id.startsWith('woods-0-'))!, gold = w.kingdom!.deposits.find(d => d.id.startsWith('deposit-0-') && d.resource === 'gold')!;
  // The others have their Keeps, so that the match does not end while he works.
  for (const seat of [1, 2, 3]) stand(w, seat, 'base', start(w, seat));
  const times: string[] = [];
  for (const [building, near, seconds] of [['keep', start(w), 60], ['farm', start(w), 20], ['lumbermill', woods, 25], ['goldmine', gold, 30], ['barracks', start(w), 35]] as const) {
    // By now the stock is spent: he cuts the wood for the last one himself.
    if (building === 'barracks') { work(w, [builder], unitOf(w, 0, 'lumbermill')); until(w, 240, () => w.players[0].wood >= 120); }
    const from = w.time, site = place(w, building, near, 0, 0, [builder.id]);
    assert.equal(builder.job, site.id, building);
    const walk = until(w, 120, () => !!builder.working);
    const box = buildingBox(w, site)!;
    assert.ok(boxDistance(builder, box) <= w.balance.kingdom.work.reach);
    const worked = until(w, seconds + 1, () => isFinished(site));
    assert.ok(Math.abs(worked - seconds) < 0.3, `${building}: ${worked} s of work`);
    assert.equal(site.hp, site.maxHp);
    assert.deepEqual([builder.job, builder.working], [undefined, undefined]);
    assert.equal(builder.post, building === 'keep' || building === 'barracks' ? undefined : site.id, 'he works at what can be worked at');
    assert.match(w.players[0].notices![0], /is finished/);
    times.push(`${building} ${walk.toFixed(1)} s walk + ${worked.toFixed(1)} s work = ${(w.time - from).toFixed(1)} s`);
  }
  t.diagnostic(`${times.join('; ')}; all five ${w.time.toFixed(1)} s`);
  assert.ok(w.time < 600);
});

test('two builders are faster than one but not twice as fast, several stand apart, and a finished builder looks for more work', () => {
  const timed = (count: number) => {
    const w = kingdom(); rich(w);
    stand(w, 0, 'base', { x: 100, z: 100 });
    const builders = [unitOf(w, 0, 'builder'), ...Array.from({ length: count - 1 }, (_, i) => spawn(w, 0, 'builder', { x: 40 + i * 2, z: 40 }, -1))];
    for (const [i, b] of builders.entries()) { placeUnit(w, b, { x: 45 + i * 2, z: 45 }); b.goal = { x: b.x, z: b.z }; }
    const site = place(w, 'barracks', MIDDLE, 0, 0, builders.map(b => b.id));
    until(w, 60, () => builders.every(b => b.working));
    for (const [i, a] of builders.entries()) for (const b of builders.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= 1.2, 'apart');
    const done = site.build!.done;
    run(w, 5);
    return (site.build!.done - done) / 5;
  };
  const one = timed(1), two = timed(2), five = timed(5);
  assert.ok(Math.abs(one - 1) < 1e-6 && Math.abs(two - 1.6) < 1e-6 && Math.abs(five - 2.5) < 1e-6, `${one} ${two} ${five}`);

  const w = kingdom(); rich(w);
  stand(w, 0, 'base', { x: 100, z: 100 });
  const builder = unitOf(w, 0, 'builder');
  placeUnit(w, builder, { x: 45, z: 45 }); builder.goal = { x: builder.x, z: builder.z };
  const first = place(w, 'barracks', MIDDLE), second = place(w, 'barracks', MIDDLE);
  applyAction(w, 0, { type: 'work', ids: [builder.id], target: first.id });
  until(w, 90, () => isFinished(first));
  assert.equal(builder.job, second.id, 'the nearest unfinished one with no builder');
  until(w, 90, () => isFinished(second));
  assert.equal(builder.job, undefined);
});

test('damage taken while building stays, and repair is paid as it heals, waits after a hit and pauses without money', () => {
  const w = kingdom(); rich(w);
  stand(w, 0, 'base', { x: 100, z: 100 });
  const builder = unitOf(w, 0, 'builder'), enemy = unitOf(w, 1, 'hero');
  placeUnit(w, builder, { x: 45, z: 45 }); builder.goal = { x: builder.x, z: builder.z };
  const site = place(w, 'barracks', MIDDLE);
  until(w, 90, () => !!builder.working);
  damageUnit(w, site, enemy, 100);
  until(w, 60, () => isFinished(site));
  assert.ok(Math.abs(site.maxHp - 100 - site.hp) < 1e-6, `${site.hp} of ${site.maxHp}`);

  damageUnit(w, site, enemy, 700);
  const player = w.players[0];
  player.gold = player.wood = player.ore = 1000;
  assert.equal(work(w, [builder], site), true);
  run(w, 2.5);
  assert.ok(Math.abs(site.hp - 800) < 1e-6 && player.gold === 1000 && !builder.working, 'not within 3 s of a hit');
  until(w, 30, () => !!builder.working);
  const seconds = until(w, 30, () => site.hp === site.maxHp);
  assert.ok(Math.abs(seconds - 35 / 2) < 0.3, `half the health in ${seconds} s`);
  assert.ok(Math.abs(1000 - player.gold - 60 * 0.35 / 2) < 0.05 && Math.abs(1000 - player.wood - 120 * 0.35 / 2) < 0.1, `${1000 - player.gold} gold, ${1000 - player.wood} wood`);
  assert.equal(builder.job, undefined);

  damageUnit(w, site, enemy, 800);
  player.gold = 2; player.wood = 100;
  assert.equal(work(w, [builder], site), true);
  const before = player.notices!.length;
  run(w, 30);
  assert.ok(player.gold < 1e-9, `${player.gold}`);
  assert.equal(builder.working, undefined);
  assert.equal(builder.job, site.id, 'the job waits');
  assert.equal(player.notices!.filter(n => /nothing left to pay/.test(n)).length, 1, 'told once');
  assert.ok(player.notices!.length >= before);
  const held = site.hp;
  run(w, 2);
  assert.equal(site.hp, held);
  player.gold = 100;
  run(w, 1);
  assert.ok(site.hp > held && builder.working);

  // An order takes him off, and `work` puts him back.
  assert.equal(applyAction(w, 0, { type: 'order', ids: [builder.id], order: 'move', point: { x: 30, z: 90 } }), true);
  assert.deepEqual([builder.job, builder.working], [undefined, undefined]);
  const left = site.hp;
  run(w, 8);
  assert.equal(site.hp, left);
  assert.equal(work(w, [builder], site), true);
  until(w, 30, () => !!builder.working);
});

test('work is refused with a code, and an ally\'s building is worked on at the builder\'s own cost', () => {
  const settings = defaultSettings(); settings.mode = 'kingdom'; settings.slots[1].alliance = settings.slots[0].alliance;
  const w = createWorld(settings), builder = unitOf(w, 0, 'builder'), hero = unitOf(w, 0, 'hero');
  const own = stand(w, 0, 'farm', MIDDLE), friend = stand(w, 1, 'farm', { x: 60, z: 30 }), foe = stand(w, 2, 'farm', { x: 30, z: 60 });
  assert.equal(refused(w, [builder], friend), 'nothing-to-do');
  assert.equal(refused(w, [builder], stand(w, 0, 'barracks', { x: 90, z: 60 })), 'nothing-to-do');
  assert.equal(refused(w, [builder], own), null, 'a Farm of his own he can work at');
  own.hp = friend.hp = foe.hp = 100;
  assert.equal(refused(w, [hero], own), 'no-builder');
  assert.equal(refused(w, [unitOf(w, 1, 'builder')], own), 'no-builder');
  assert.equal(refused(w, [builder], foe), 'not-yours');
  assert.equal(refused(w, [builder], hero), 'not-yours');
  assert.equal(actionRefusal(w, 0, { type: 'work', ids: [builder.id], target: 'farm' })?.reason, 'invalid');
  assert.equal(actionRefusal(createWorld(), 0, { type: 'work', ids: [], target: 1 })?.reason, 'not-kingdom');
  assert.equal(work(w, [builder], foe), false);
  assert.equal(refused(w, [builder], friend), null);
  const theirs = w.players[1].wood;
  placeUnit(w, builder, { x: 45, z: 40 }); builder.goal = { x: builder.x, z: builder.z };
  assert.equal(work(w, [builder], friend), true);
  until(w, 90, () => !!builder.working);
  run(w, 3);
  assert.ok(w.players[0].wood < 300 && w.players[1].wood === theirs && friend.hp > 100);

  const ai = w.players.find(p => p.controller === 'ai' && p.id > 1)!.id, aiBuilder = unitOf(w, ai, 'builder');
  const site = stand(w, ai, 'farm', { x: -60, z: 60 }); site.hp = 100;
  assert.equal(applyAiAction(w, ai, { type: 'work', ids: [aiBuilder.id], target: site.id }), true);
});

test('a builder who cannot get to his building drops the job and does not walk into the wall', () => {
  const wall = (id: string, x: number, z: number, hx: number, hz: number): Obstacle => ({ id, shape: 'box', x, z, hx, hz, yaw: 0 });
  const w = kingdom({ version: 1, map: 'default', obstacles: [wall('west', 20, 60, 1, 20), wall('east', 60, 60, 1, 20), wall('north', 40, 80, 21, 1), wall('south', 40, 40, 21, 1)] });
  rich(w);
  stand(w, 0, 'base', { x: 100, z: 100 });
  const builder = unitOf(w, 0, 'builder');
  // Put straight into the closed yard: placeUnit would move him out to the main ground.
  Object.assign(builder, { x: 40, z: 60, goal: { x: 40, z: 60 } });
  const site = stand(w, 0, 'farm', { x: 90, z: 60 }); site.hp = 100;
  assert.equal(work(w, [builder], site), true);
  const seconds = until(w, 30, () => builder.job === undefined);
  assert.ok(Math.abs(seconds - w.balance.kingdom.work.stuckSeconds) < 0.5, `${seconds}`);
  assert.deepEqual([builder.x, builder.z], [40, 60]);
});

test('no building goes on the merchant or over a Deposit; a Woods point forbids nothing', () => {
  const w = kingdom(); rich(w);
  stand(w, 0, 'base', { x: 100, z: 100 });
  const { merchant } = w.map;
  for (const at of [merchant, { x: merchant.x + merchant.radius + 8, z: merchant.z }]) assert.equal(buildRefusal(w, 0, 'farm', at, 0)?.reason, 'blocked');
  w.map.terrain = { ...w.map.terrain!, heights: undefined };
  for (const place of w.kingdom!.deposits) assert.equal(buildRefusal(w, 0, 'farm', { x: place.x + 5, z: place.z }, 0)?.message, 'A Deposit is in the way', place.id);
  for (const place of w.kingdom!.woods) assert.notEqual(buildRefusal(w, 0, 'farm', { x: place.x + 5, z: place.z }, 0)?.message, 'A Deposit is in the way', place.id);
});

test('footmen surround a turned building of every size and every one in the first ring lands blows', () => {
  const cases: [Kind, number, boolean][] = [
    ...kingdomBuildings().map(b => [b.kind, Math.PI / 4, false] as [Kind, number, boolean]),
    ...[0, Math.PI / 6, Math.PI / 4].flatMap(yaw => [['barracks', yaw, false], ['barracks', yaw, true]] as [Kind, number, boolean][]),
    ['base', 0, true],
  ];
  for (const [kind, yaw, walled] of cases) {
    const at = { x: 40, z: 40 }, footprint = unitDefinition(kind).footprint!, name = `${kind} at ${Math.round(yaw * 180 / Math.PI)}${walled ? ' against a wall' : ''}`;
    // The wall runs along the +z side, 0.3 m off the building's furthest point.
    const reach = Math.abs(Math.sin(yaw)) * footprint.halfWidth + Math.abs(Math.cos(yaw)) * footprint.halfDepth;
    const rock: Obstacle = { id: 'rock', shape: 'box', x: at.x, z: at.z + reach + 2.3, hx: 20, hz: 2, yaw: 0 };
    const w = kingdom(walled ? { version: 1, map: 'default', obstacles: [rock] } : undefined);
    // A producer's first Cart (a Market's first Caravan) refreshes its seat's stats, which would give the building back its Balance health; it must outlast this test.
    w.balance.kingdom.goods.carts = 0;
    w.balance.kingdom.trade.caravans = 0;
    const building = stand(w, 1, kind, at, yaw, 1e9);
    building.damage = 0;
    const box = buildingBox(w, building)!;
    const places = placesToSwing({ x: at.x, z: at.z, radius: 0, box }, 0.6, { gap: 0.15, pitch: 1.7, ringSpacing: 1.6, maxRings: 6, structureArc: 0.3 });
    const count = Math.floor(places * (walled ? 0.55 : 0.85));
    const men = troops(w, 0, 'footman', count, { x: 10, z: 4 });
    attack(w, 0, men, building);
    run(w, 90);
    const struck = new Set<number>();
    run(w, 6, () => { for (const effect of w.effects) if (effect.target === building.id && effect.source !== undefined) struck.add(effect.source); });
    for (const man of men) {
      const gap = boxDistance(man, box);
      assert.ok(gap > 0.05 && gap <= man.range + 1e-6, `${name}: footman at ${gap} m`);
      assert.ok(struck.has(man.id), `${name}: footman in reach (${gap} m) never strikes`);
    }
    const sides = new Set(men.map(u => Math.round(Math.atan2(u.x - at.x, u.z - at.z) / (Math.PI / 4)) & 7));
    assert.ok(sides.size >= (walled ? 5 : 7), `${name}: ${[...sides]}`);
  }
});

test('a ram and a catapult damage a building, and a cleave reaches its edge but not a finished Keep', () => {
  for (const kind of ['ram', 'catapult'] as const) {
    const w = kingdom(), building = stand(w, 1, 'barracks', MIDDLE, Math.PI / 6, 100000);
    const [engine] = troops(w, 0, kind, 1, { x: 25, z: 25 });
    attack(w, 0, [engine], building);
    run(w, 60);
    assert.ok(building.hp < building.maxHp, kind);
    assert.ok(boxDistance(engine, buildingBox(w, building)!) > (kind === 'ram' ? 1.5 : 1), `${kind} stays outside`);
  }
  const w = kingdom(), barracks = stand(w, 1, 'barracks', MIDDLE), keep = stand(w, 1, 'base', { x: 60, z: 25 });
  const hero = unitOf(w, 0, 'hero'), player = w.players[0];
  player.skills.cleave = 1; player.mana = 1000;
  for (const [building, z, hit] of [[barracks, 45, true], [keep, 40, false]] as const) {
    placeUnit(w, hero, { x: 60, z }); player.cooldowns.cleave = 0;
    const before = building.hp;
    assert.equal(applyAction(w, 0, { type: 'ability', ability: 'cleave' }), true);
    assert.equal(building.hp < before, hit, building.kind);
  }
});

test('troops on an advance take a building, but soldiers come first, also when ordered at it', () => {
  const w = kingdom(), farm = stand(w, 1, 'farm', MIDDLE, 0, 1e9);
  const men = troops(w, 0, 'footman', 8, { x: 40, z: 40 });
  assert.equal(applyAction(w, 0, { type: 'order', ids: men.map(u => u.id), regiments: [1], order: 'advance', point: { x: 50, z: 50 } }), true);
  until(w, 40, () => w.effects.some(effect => effect.target === farm.id));

  for (const order of ['attack', 'advance'] as const) {
    const w = kingdom(), farm = stand(w, 1, 'farm', MIDDLE, 0, 1e9);
    const men = troops(w, 0, 'footman', 8, { x: 40, z: 40 });
    if (order === 'attack') attack(w, 0, men, farm);
    else assert.equal(applyAction(w, 0, { type: 'order', ids: men.map(u => u.id), regiments: [1], order, point: { x: 50, z: 58 } }), true);
    until(w, 40, () => w.effects.some(effect => effect.target === farm.id));
    const [archer] = troops(w, 1, 'archer', 1, { x: 40, z: 62 });
    until(w, 20, () => men.some(u => u.hp > 0) && w.meleeHits.some(hit => hit.target === archer.id));
    const hacking = w.meleeHits.filter(hit => hit.target === farm.id && men.some(u => u.id === hit.attacker && Math.hypot(u.x - archer.x, u.z - archer.z) < 13));
    assert.equal(hacking.length, 0, `${order}: nobody hacks at the farm with an archer at hand`);
    until(w, 40, () => archer.hp <= 0);
    const after = w.time;
    until(w, 40, () => w.effects.some(effect => effect.target === farm.id && effect.kind === 'melee' && w.time > after + 3));
  }
});

test('a destroyed building is gone at once: the ground opens, its Deposit is free and its builders drop the job', () => {
  const w = kingdom(); rich(w);
  stand(w, 0, 'base', { x: 100, z: 100 });
  const gold = w.kingdom!.deposits.find(d => d.resource === 'gold')!;
  const mine = place(w, 'goldmine', gold), builder = unitOf(w, 0, 'builder');
  assert.equal(buildRefusal(w, 0, 'goldmine', gold, 0)?.reason, 'deposit-taken');
  assert.equal(walkable(gold, w.map, w.structures, w.units), false);
  const enemy = unitOf(w, 1, 'hero'), xp = w.players[1].xp, coin = w.players[1].gold;
  damageUnit(w, mine, enemy, mine.hp);
  assert.equal(builder.job, undefined);
  assert.ok(w.effects.some(effect => effect.kind === 'impact' && effect.source === mine.id));
  assert.ok(w.players[1].xp > xp && w.players[1].gold === coin, 'XP and no gold');
  step(w, 0.05);
  assert.equal(w.units.includes(mine), false);
  assert.equal(walkable(gold, w.map, w.structures, w.units), true);
  assert.equal(buildRefusal(w, 0, 'goldmine', gold, 0), null);

  const barracks = stand(w, 1, 'barracks', MIDDLE, Math.PI / 4);
  const from = { x: 40, z: 60 }, to = { x: 80, z: 60 };
  const straight = () => route(from, to, w.map, w.structures, w.units).length;
  assert.equal(walkable(MIDDLE, w.map, w.structures, w.units), false);
  const round = straight();
  const men = troops(w, 0, 'footman', 30, { x: 30, z: 30 });
  attack(w, 0, men, barracks);
  until(w, 120, () => barracks.hp <= 0);
  run(w, 0.1);
  assert.equal(walkable(MIDDLE, w.map, w.structures, w.units), true);
  assert.ok(straight() < round || straight() === 1);
});

test('a Keep that falls is a building lost: its seat plays on and can raise another', () => {
  const w = kingdom(), keep = place(w, 'keep', start(w)), enemy = unitOf(w, 1, 'hero');
  damageUnit(w, keep, enemy, keep.hp);
  step(w, 0.05);
  assert.equal(w.players[0].eliminated, false);
  assert.equal(w.winner, null);
  assert.equal(w.units.filter(u => u.team === 0).length, 2);
  assert.equal(w.territories[0].owner, 0);
  assert.ok(w.players[0].notices!.some(n => /Keep was destroyed/.test(n)));
  assert.ok(!w.players[1].notices?.some(n => /destroyed|fallen/.test(n)), 'only the owner is told');
  const again = place(w, 'keep', start(w));
  until(w, 200, () => isFinished(again));
  assert.deepEqual([home(w, 0).base.x, home(w, 0).base.z], [again.x, again.z]);
});

test('ten minutes with four seats building and fighting run without a throw', () => {
  const w = kingdom(); rich(w);
  for (let team = 0; team < 4; team++) {
    const keep = place(w, 'keep', start(w, team), team);
    until(w, 200, () => isFinished(keep));
  }
  // The Tier belongs to the Keep (tiers.ts): it is given once the Keeps stand.
  for (const player of w.players) player.tier = 2;
  const names = ['farm', 'barracks', 'workshop', 'farm', 'siegeworkshop'];
  let next = 0;
  run(w, 600, () => {
    if (Math.round(w.time * 20) % 400) return;
    for (let team = 0; team < 4; team++) {
      const builder = unitOf(w, team, 'builder');
      if (builder && builder.job === undefined && w.units.some(u => u.team === team && u.kind === 'base')) place(w, names[next % names.length], start(w, team), team);
      const men = [...troops(w, team, 'footman', 6, { x: team % 2 ? 40 : -40, z: team < 2 ? 40 : -40 }, 1), ...troops(w, team, 'archer', 3, { x: team % 2 ? 50 : -50, z: team < 2 ? 50 : -50 }, 2)]
        .filter(u => u.hp > 0);
      applyAction(w, team, { type: 'order', ids: w.units.filter(u => u.team === team && u.regiment >= 0 && u.kind !== 'hero').map(u => u.id).slice(0, 40), regiments: [1, 2], order: 'advance', point: start(w, (team + 1) % 4) });
      assert.ok(men.length);
    }
    next++;
  });
  assert.equal(w.winner, null);
  // The armies do meet: a seat may be out, but only by an enemy taking its Keep down (which way it goes turns on every step).
  assert.ok(w.players.every(p => !p.eliminated || p.notices?.includes('Your Keep was destroyed.')));
});

test('a decoded World has the builder at work, his job and the damage as the server has them', () => {
  const w = kingdom(); rich(w); w.networked = true;
  const encoder = new SnapshotEncoder(), decoder = new SnapshotDecoder();
  encoder.next(w); decoder.full(JSON.parse(encoder.full(w)), encoder.seq);
  const send = () => {
    encoder.next(w);
    const { base, patch, fx } = JSON.parse(encoder.delta()!);
    const client = decoder.delta(encoder.seq, base, patch, fx)!;
    for (const unit of worldSnapshot(w).units) {
      const got = client.units.find(u => u.id === unit.id)!;
      assert.deepEqual([got.job, got.working, got.unpaid, got.damagedAt === undefined], [unit.job, unit.working, unit.unpaid, unit.damagedAt === undefined], unit.kind);
      assert.equal(got.jobProgress, undefined);
    }
    assert.deepEqual(client.players.map(p => p.notices), w.players.map(p => p.notices));
    return client;
  };
  const builder = unitOf(w, 0, 'builder'), keep = place(w, 'keep', start(w));
  run(w, 1); send();
  until(w, 90, () => !!builder.working); send();
  damageUnit(w, keep, unitOf(w, 1, 'hero'), 50); send();
  until(w, 90, () => isFinished(keep)); send();
});

test('a step with four seats, sixty buildings and two hundred soldiers stays inside the tick', t => {
  const w = kingdom(); rich(w);
  const kinds = kingdomBuildings().map(b => b.kind);
  for (let team = 0; team < 4; team++) {
    const sx = team % 2 ? 1 : -1, sz = team < 2 ? 1 : -1;
    let built = 0;
    for (let row = 0; row < 8 && built < 15; row++) for (let column = 0; column < 8 && built < 15; column++) {
      const kind = kinds[built % kinds.length], at = { x: sx * (30 + column * 34), z: sz * (30 + row * 34) };
      if (!walkable(at, w.map, w.structures, w.units) || Math.hypot(at.x - w.map.merchant.x, at.z - w.map.merchant.z) < 45) continue;
      stand(w, team, kind, at, (built % 4) * Math.PI / 8); built++;
    }
    assert.equal(built, 15);
    const men = [...troops(w, team, 'footman', 30, { x: sx * 10 + 2, z: sz * 10 }, 1), ...troops(w, team, 'archer', 20, { x: sx * 10 + 2, z: sz * 22 }, 2)];
    applyAction(w, team, { type: 'order', ids: men.slice(0, 40).map(u => u.id), regiments: [1, 2], order: 'advance', point: { x: -sx * 60, z: sz * 60 } });
  }
  const times: number[] = [];
  for (let i = 0; i < 1200; i++) { const from = performance.now(); step(w, 0.05); times.push(performance.now() - from); }
  times.sort((a, b) => a - b);
  const median = times[times.length >> 1], worst = times[times.length - 1];
  t.diagnostic(`median ${median.toFixed(1)} ms, 99th ${times[Math.floor(times.length * 0.99)].toFixed(1)} ms, worst ${worst.toFixed(1)} ms, ${w.units.length} units left`);
  assert.ok(median < 50, `median ${median}`);
});
