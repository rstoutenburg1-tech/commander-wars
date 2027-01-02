import assert from 'node:assert/strict';
import test from 'node:test';
import { damageUnit } from '../src/game/combat';
import { applyAction, bodyFits, connectedOnGround, createWorld, defaultSettings, distance, exportMap, home, route, spawn, step, walkable, type GameAction, type Point, type Unit, type World } from '../src/game/core';
import { boxDistance } from '../src/game/core';
import { inMerchantZone } from '../src/game/items';
import { merchantSpot, shotStopped } from '../src/game/kingdom';
import { checkObstacles, fenceOpenings, fenceToward, MAPS, merchantFence, obstaclePolygon, parseObstacleFile, registerMap, type Obstacle } from '../src/game/maps';
import { statsFor, type Kind } from '../src/game/units';
import { SnapshotDecoder, worldSnapshot } from '../src/network/delta';
import { stand } from './fixtures/kingdom-base';
import { lit } from './fixtures/lit';
import { staff } from './fixtures/workers';

// Kingdom mode (ADR 0016, #240): the trading post, its safe area, and the fence on its rim.

const settings = () => ({ ...defaultSettings(), mode: 'kingdom' as const });
const bare = createWorld(settings()), RULES = bare.balance.kingdom.trade, MERCHANT = bare.map.merchant, STARTS = bare.kingdom!.starts;
const FENCE = merchantFence(MERCHANT, STARTS, RULES.fence);
/** The file as the Unreal build writes it: the post at the Map's own merchant, and the fence, all rounded to a millimetre. */
const mm = (n: number) => Math.round(n * 1000) / 1000;
const FILE = parseObstacleFile(JSON.parse(JSON.stringify({ version: 1, map: 'default', obstacles: [
  { id: 'trading-post', shape: 'box', x: MAPS.default.merchant.x, z: MAPS.default.merchant.z, hx: 4, hz: 3, yaw: 2.3562 },
  ...FENCE.map(o => o.shape === 'box' ? { ...o, x: mm(o.x), z: mm(o.z), hx: mm(o.hx), yaw: Math.round(o.yaw! * 1e5) / 1e5 } : o),
] })), 'default').file!;
const fenced = () => lit(createWorld(settings(), { obstacles: FILE }));
const run = (w: World, seconds: number, each?: () => void) => { for (let i = 0; i < Math.round(seconds / 0.05); i++) { step(w, 0.05); each?.(); } };
function until(w: World, limit: number, done: () => boolean, each?: () => void) {
  const from = w.time;
  while (!done()) { assert.ok(w.time - from < limit, `not done within ${limit} s`); step(w, 0.05); each?.(); }
  return w.time - from;
}
const around = (bearing: number, away: number): Point => ({ x: MERCHANT.x + Math.cos(bearing) * away, z: MERCHANT.z + Math.sin(bearing) * away });
const post = { x: MERCHANT.x, z: MERCHANT.z, halfWidth: 3, halfDepth: 4, yaw: 0.7854 };

const turn = (a: Point, b: Point, c: Point) => Math.sign((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x));
const crosses = (p: Point, q: Point, a: Point, b: Point) => turn(p, q, a) * turn(p, q, b) < 0 && turn(a, b, p) * turn(a, b, q) < 0;
/** The middle line of a piece of the fence. */
const lineOf = (o: Obstacle): [Point, Point] => { const [a, b, c, d] = obstaclePolygon(o); return [{ x: (a.x + d.x) / 2, z: (a.z + d.z) / 2 }, { x: (b.x + c.x) / 2, z: (b.z + c.z) / 2 }]; };
const LINES = FENCE.map(lineOf);
const throughFence = (p: Point, q: Point) => LINES.some(([a, b]) => crosses(p, q, a, b));
/** Watches every living Unit but buildings: no step may cross the fence; counts who went in or out through an opening. */
function watcher(w: World, through = throughFence, merchant = MERCHANT) {
  const last = new Map<number, Point>(), passed = new Set<number>();
  return { passed, check() {
    for (const u of w.units) if (u.hp > 0 && u.speed > 0) {
      const from = last.get(u.id);
      if (from) {
        assert.ok(!through(from, u), `${u.kind} ${u.id} went through the fence at ${u.x.toFixed(1)}, ${u.z.toFixed(1)}`);
        if (distance(from, merchant) < merchant.radius !== distance(u, merchant) < merchant.radius) passed.add(u.id);
      }
      last.set(u.id, { x: u.x, z: u.z });
    }
  } };
}

test('the safe area is 15 m round the middle of the default Map, equally far from every start; a classic match keeps its merchant', () => {
  assert.equal(RULES.safeRadius, 15);
  assert.deepEqual(MERCHANT, { x: 0, z: 0, radius: 15 });
  assert.deepEqual(bare.kingdom!.merchant, MERCHANT);
  const ways = STARTS.map(start => distance(start, MERCHANT));
  assert.ok(Math.max(...ways) - Math.min(...ways) < 1);
  assert.ok(STARTS.every(start => connectedOnGround(home(bare, start.site).heroSpawn, around(0, 8), bare.map, bare.structures, bare.units)));
  assert.deepEqual(createWorld().map.merchant, { x: -85, z: -30, radius: 25 });
  // A client that joins builds the same.
  assert.deepEqual(new SnapshotDecoder().full(JSON.parse(JSON.stringify(worldSnapshot(bare)))).map.merchant, MERCHANT);
  assert.deepEqual((exportMap('default').map as { kingdomMerchant?: Point }).kingdomMerchant, { x: 0, z: 0 });
});

test('nothing is hurt inside the new rim, and just outside it everything is', () => {
  const w = lit(createWorld(settings())), foe = w.units.find(u => u.team === 1 && u.kind === 'hero')!;
  for (const [away, hurt] of [[14.9, false], [15.1, true], [20, true]] as const) {
    const at = around(0.3, away), man = spawn(w, 0, 'footman', at, 0);
    man.x = at.x; man.z = at.z;
    const hp = man.hp;
    damageUnit(w, man, foe, 10);
    assert.equal(man.hp < hp, hurt, `${away} m`);
    assert.equal(inMerchantZone(man, w.map), !hurt);
  }
});

test('the fence: pieces of at most 3 m on the rim, with an opening of 6 m straight toward each start', () => {
  const openings = fenceOpenings(MERCHANT, STARTS);
  assert.equal(openings.length, 4);
  assert.equal(new Set(FENCE.map(o => o.id)).size, FENCE.length);
  const ends = LINES.flat();
  for (const end of ends) assert.ok(Math.abs(distance(end, MERCHANT) - 15) < 1e-6, 'every end is on the rim');
  for (const [a, b] of LINES) assert.ok(distance(a, b) <= 3 + 1e-9);
  for (const start of STARTS) {
    const bearing = Math.atan2(start.z - MERCHANT.z, start.x - MERCHANT.x), gate = around(bearing, 15);
    const beside = [...ends].sort((a, b) => distance(a, gate) - distance(b, gate));
    assert.ok(Math.abs(distance(beside[0], beside[1]) - 6) < 1e-6, `${distance(beside[0], beside[1])}`);
    assert.ok(Math.abs(distance(beside[0], gate) - distance(beside[1], gate)) < 1e-6, 'its middle is on the line to the start');
  }
  // Every end but those of the openings is shared by two pieces: no other gap.
  assert.equal(ends.filter(a => ends.filter(b => distance(a, b) < 1e-6).length === 1).length, 8);
  // Off the middle, as on an authored Map, and with two starts one behind the other.
  const off = merchantFence({ x: -41.5, z: -25, radius: 15 }, STARTS, RULES.fence);
  assert.ok(off.length >= 20 && off.length <= 28);
  assert.equal(merchantFence(MERCHANT, [{ x: 100, z: 0 }, { x: 200, z: 1 }], RULES.fence).every(o => o.id.startsWith('merchant-fence-1-')), true, 'they share an opening');
});

test('obstacles:check takes the fence; it blocks walking in Kingdom, its post stands with the merchant, and a classic match has neither there', () => {
  assert.deepEqual(checkObstacles(MAPS.default, FILE), { ok: true, problems: [], ids: [] });
  const w = fenced(), classic = createWorld(undefined, { obstacles: FILE });
  const open = (world: World, p: Point) => walkable(p, world.map, world.structures, world.units);
  for (const piece of FENCE) { assert.equal(open(w, piece), false, piece.id); assert.equal(open(classic, piece), true, piece.id); }
  assert.deepEqual([open(w, { x: 0, z: 0 }), open(w, MAPS.default.merchant)], [false, true]);
  assert.deepEqual([open(classic, { x: 0, z: 0 }), open(classic, MAPS.default.merchant)], [true, false]);
  for (const bearing of fenceOpenings(MERCHANT, STARTS)) for (const away of [13, 15, 17]) assert.ok(bodyFits(around(bearing, away), 1.8, w.map, w.structures, w.units), 'a Ram fits through');
  const bare = exportMap('default').terrain.walkableGround;
  const middle = Math.floor(bare.length / 2);
  assert.equal(exportMap('default', FILE).terrain.walkableGround[middle], bare[middle], 'the export has the ground of a classic match');
});

test('ways from every start and from every side to the post go in by an opening', () => {
  const w = fenced();
  const from = [...STARTS.map(start => home(w, start.site).heroSpawn), ...Array.from({ length: 24 }, (_, i) => around(i / 24 * 2 * Math.PI, 30)).filter(p => bodyFits(p, 1, w.map, w.structures, w.units))];
  assert.ok(from.length > 20);
  for (const body of [undefined, 0.75]) for (const at of from) for (let i = 0; i < 8; i++) {
    const to = around(i / 8 * 2 * Math.PI, 7.5), way = [at, ...route(at, to, w.map, w.structures, w.units, body)];
    assert.ok(distance(way.at(-1)!, to) < 1, 'it gets there');
    for (let k = 1; k < way.length; k++) assert.ok(!throughFence(way[k - 1], way[k]), `from ${at.x.toFixed(0)}, ${at.z.toFixed(0)}`);
  }
});

/** A Market so far from the middle on the way to a seat's start, and its Caravan. */
function market(w: World, seat: number, away = 60, turned = 0) {
  const start = STARTS[seat], at = around(Math.atan2(start.z - MERCHANT.z, start.x - MERCHANT.x) + turned, away);
  w.players[seat].wood = 10000;
  return stand(w, 'market', at.x, at.z, seat);
}
const caravanOf = (w: World, place: Unit) => w.units.find(u => u.market === place.id && u.hp > 0);

test('troops, a Ram, a hero, Carts and Caravans go through the openings and never through the fence', () => {
  const w = fenced(), seen = watcher(w);
  // Everybody walks from one side of the fence to the other, right across it, and some in to the post.
  const party = (['footman', 'footman', 'footman', 'knight', 'archer', 'ram', 'hero'] as Kind[]).map((kind, i) => { const at = around(Math.PI / 2 + 0.1 * i, 30 + i * 2); return spawn(w, 0, kind, at, kind === 'hero' ? 0 : i % 2); });
  const send = (ids: number[], point: Point) => assert.equal(applyAction(w, 0, { type: 'order', ids, order: 'move', point } as GameAction), true);
  send(party.map(u => u.id), around(-Math.PI / 2, 35));
  const places = [market(w, 0, 50, 0.7), market(w, 2, 50, 0.7)];
  // A mine whose Carts have the post in their way to the Keep.
  const mine = stand(w, 'goldmine', around(0, 60).x, around(0, 60).z); staff(w, mine);
  run(w, 75, seen.check);
  assert.deepEqual(party.filter(u => distance(u, around(-Math.PI / 2, 35)) > 15).map(u => `${u.kind} ${u.x.toFixed(0)}, ${u.z.toFixed(0)}`), [], 'they arrive');
  send(party.map(u => u.id), around(-Math.PI / 2, 8));
  run(w, 60, seen.check);
  assert.ok(party.slice(0, 3).every(u => distance(u, MERCHANT) < MERCHANT.radius && seen.passed.has(u.id)), 'they went in');
  for (const place of places) assert.ok(seen.passed.has(caravanOf(w, place)!.id), 'its Caravan went in');
});

test('a Caravan stops beside the post and sells there', () => {
  const w = fenced(), place = market(w, 1), seen = watcher(w);
  until(w, 90, () => caravanOf(w, place)?.haul === 'selling', seen.check);
  const caravan = caravanOf(w, place)!;
  assert.ok(boxDistance(caravan, post) <= 3, `${boxDistance(caravan, post).toFixed(1)} m from the post`);
  assert.ok(inMerchantZone(caravan, w.map));
  until(w, 90, () => w.players[1].gold > 400, seen.check);
});

test('three Caravans and a hero have room beside the post at once, his place free', () => {
  const w = fenced(), seen = watcher(w), hero = w.units.find(u => u.team === 0 && u.kind === 'hero')!;
  const places = [market(w, 0, 45, 0.5), market(w, 0, 45, -0.5), market(w, 0, 70)];
  run(w, 2.2);
  const caravans = places.map(place => caravanOf(w, place)!), spot = merchantSpot(w, 0, hero);
  // They sell until all are there.
  w.balance.kingdom.trade.sellSeconds = 1e6;
  assert.equal(applyAction(w, 0, { type: 'order', ids: [hero.id], order: 'move', point: spot }), true);
  until(w, 150, () => caravans.every(c => c.haul === 'selling') && distance(hero, spot) < 1, seen.check);
  run(w, 5, seen.check);
  const all = [...caravans, hero];
  assert.ok(caravans.every(c => c.haul === 'selling' && boxDistance(c, post) <= 5));
  assert.ok(distance(hero, spot) < 1, 'he stands on his place');
  all.forEach((a, i) => all.slice(i + 1).forEach(b => assert.ok(distance(a, b) >= statsFor(w, a.kind).radius + statsFor(w, b.kind).radius - 0.01, `${a.kind} ${b.kind}`)));
});

test('the escort waits outside the fence, beside the opening, and does not hold its Caravan up', t => {
  const trips = (escorted: boolean) => {
    const w = fenced(), place = market(w, 0, 80);
    run(w, 2.2);
    const caravan = caravanOf(w, place)!;
    const own = escorted ? Array.from({ length: 8 }, (_, i) => spawn(w, 0, 'footman', { x: place.x - 12 + i % 4 * 1.4, z: place.z + Math.floor(i / 4) * 1.4 }, 1)) : [];
    if (escorted) assert.equal(applyAction(w, 0, { type: 'order', ids: own.map(u => u.id), order: 'follow', target: caravan.id }), true);
    let count = 0, gold = false, inside = 0, looks = 0;
    const seen = watcher(w);
    const seconds = until(w, 400, () => count === 2, () => {
      seen.check();
      const now = caravan.carrying?.resource === 'gold'; if (gold && !now) count++; gold = now;
      if (caravan.haul === 'selling') for (const u of own) { looks++; if (distance(u, MERCHANT) < MERCHANT.radius) inside++; }
    });
    return { seconds, inside: inside / (looks || 1) };
  };
  const alone = trips(false), escorted = trips(true);
  t.diagnostic(`two trips: ${alone.seconds.toFixed(0)} s alone, ${escorted.seconds.toFixed(0)} s with an escort; ${(escorted.inside * 100).toFixed(0)}% of its men inside the fence while the Caravan sells`);
  assert.ok(escorted.seconds < alone.seconds * 1.1);
  assert.ok(escorted.inside < 0.1);
});

/** The default Map with openings of its own, east and south, and a post off the middle; and its obstacles file. */
const OWN = { x: -10, z: 4 }, OWN_OPENINGS = [{ x: -10, z: 19 }, { x: 5, z: 4 }], OWN_POST = { ...OWN, radius: 15 };
const OWN_FENCE = merchantFence(OWN_POST, OWN_OPENINGS, RULES.fence);
function withOwnMap(use: (w: World, classic: World) => void) {
  const off = registerMap('own-openings', { ...structuredClone(MAPS.default), kingdomMerchant: OWN, kingdomFenceOpenings: OWN_OPENINGS });
  try {
    // The building stands beside the classic merchant, not on him, as on Riverlands.
    const file = parseObstacleFile({ version: 1, map: 'own-openings', obstacles: [{ id: 'trading-post', shape: 'box', x: -75, z: -40, hx: 4, hz: 3, yaw: 0 }, ...OWN_FENCE] }, 'own-openings').file!;
    assert.deepEqual(checkObstacles(MAPS['own-openings'], file).problems, []);
    const match = { ...settings(), map: 'own-openings' };
    use(lit(createWorld(match, { obstacles: file })), createWorld({ ...match, mode: 'classic' }, { obstacles: file }));
  } finally { off(); }
}

test('a Map that gives openings has exactly those: gaps of 6 m there and pieces all the way round between them', () => {
  assert.equal(fenceToward(MAPS.default, STARTS), STARTS, 'a Map that gives none has them toward the starts');
  const lines = OWN_FENCE.map(lineOf), ends = lines.flat(), loose = ends.filter(a => ends.filter(b => distance(a, b) < 1e-6).length === 1);
  assert.deepEqual(fenceOpenings(OWN_POST, OWN_OPENINGS), [0, Math.PI / 2]);
  assert.equal(loose.length, 4, 'no other gap');
  for (const gate of OWN_OPENINGS) {
    const [a, b] = [...loose].sort((p, q) => distance(p, gate) - distance(q, gate));
    assert.ok(Math.abs(distance(a, b) - 6) < 1e-6);
    assert.ok(Math.abs(distance(a, gate) - distance(b, gate)) < 1e-6, 'the point is its middle');
  }
  // One opening alone: a single arc right round.
  const one = merchantFence(OWN_POST, [OWN_OPENINGS[1]], RULES.fence);
  assert.ok(one.length >= 29 && one.every(o => o.id.startsWith('merchant-fence-0-')));
});

test('kingdomMerchant moves the post, its zone and its fence in Kingdom alone', () => withOwnMap((w, classic) => {
  const open = (world: World, p: Point) => walkable(p, world.map, world.structures, world.units);
  assert.deepEqual([w.map.merchant, w.kingdom!.merchant], [OWN_POST, OWN_POST]);
  assert.deepEqual(classic.map.merchant, MAPS.default.merchant);
  assert.deepEqual([open(w, OWN), open(w, { x: -75, z: -40 })], [false, true], 'the building is in the middle of the zone');
  assert.deepEqual([open(classic, OWN), open(classic, { x: -75, z: -40 })], [true, false]);
  for (const piece of OWN_FENCE) assert.deepEqual([open(w, piece), open(classic, piece)], [false, true], piece.id);
  assert.deepEqual(new SnapshotDecoder().full(JSON.parse(JSON.stringify(worldSnapshot(w)))).map.kingdomFenceOpenings, OWN_OPENINGS, 'a client that joins has the same openings');
}));

test('a Caravan goes in by an opening the Map gives, though its Market lies on a closed side, and its escort waits beside that opening', () => withOwnMap(w => {
  const lines = OWN_FENCE.map(lineOf), through = (p: Point, q: Point) => lines.some(([a, b]) => crosses(p, q, a, b)), seen = watcher(w, through, OWN_POST);
  // North-west of the post, where the fence is closed.
  w.players[1].wood = 10000;
  const place = stand(w, 'market', -60, -46, 1);
  until(w, 30, () => !!caravanOf(w, place), seen.check);
  const caravan = caravanOf(w, place)!, own = Array.from({ length: 4 }, (_, i) => spawn(w, 1, 'footman', { x: place.x + 12 + i * 1.4, z: place.z + 8 }, 1));
  assert.equal(applyAction(w, 1, { type: 'order', ids: own.map(u => u.id), order: 'follow', target: caravan.id }), true);
  let entered: Point | undefined, inside = 0, looks = 0;
  until(w, 120, () => caravan.haul === 'selling', () => { seen.check(); if (!entered && seen.passed.has(caravan.id)) entered = { x: caravan.x, z: caravan.z }; });
  assert.ok(Math.min(...OWN_OPENINGS.map(gate => distance(gate, entered!))) < 3, `it went in at ${entered!.x.toFixed(1)}, ${entered!.z.toFixed(1)}`);
  assert.ok(distance(caravan, OWN) < 8);
  until(w, 120, () => w.players[1].gold > 400, () => { seen.check(); if (caravan.haul === 'selling') for (const u of own) { looks++; if (distance(u, OWN) < 15) inside++; } });
  assert.ok(looks > 0 && inside / looks < 0.1, `${inside} of ${looks} looks at its escort found a man inside while it sold`);
}));

test('shots go over the fence, and nothing hurts it', () => {
  // Both outside the rim, a corner of the fence between them: inside nobody is hurt and nobody shoots.
  const w = fenced(), marksman = spawn(w, 0, 'musketeer', around(-0.4, 15.9), 0);
  // Walls stop shots in Kingdom (#236), so one stands somewhere: the fence is still no wall.
  const wall = around(0.2, 45), end = { x: wall.x, z: wall.z - 9 };
  Object.assign(w.players[0], { gold: 1e5, wood: 1e5, ore: 1e5 });
  assert.equal(applyAction(w, 0, { type: 'buildWall', from: end, to: { x: wall.x, z: wall.z + 9 }, material: 'timber' }), true);
  for (const u of w.units) if (u.build) { delete u.build; u.hp = u.maxHp; }
  run(w, 0.1);
  marksman.speed = 0;
  const target = spawn(w, 1, 'footman', around(0.4, 15.9), 0); target.speed = 0; target.hp = target.maxHp = 1e6;
  assert.ok(throughFence(marksman, target));
  assert.equal(shotStopped(w, marksman, target), false);
  assert.equal(shotStopped(w, { ...marksman, x: wall.x - 5, z: wall.z }, { ...target, x: wall.x + 5, z: wall.z }), true, 'a wall stops it');
  assert.equal(applyAction(w, 0, { type: 'order', ids: [marksman.id], order: 'attack', target: target.id, point: { x: target.x, z: target.z } }), true);
  const before = structuredClone(w.map.obstacles);
  run(w, 10);
  assert.ok(target.hp < target.maxHp, 'the shot came over');
  assert.deepEqual(w.map.obstacles, before);
});
