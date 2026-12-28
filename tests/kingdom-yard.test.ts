import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { BALANCES } from '../src/game/balance';
import { damageUnit } from '../src/game/combat';
import { applyAction, bodyFits, createWorld, defaultSettings, distance, exportMap, home, spawn, step, walkable, type GameAction, type Point, type Unit, type World } from '../src/game/core';
import { atMerchant, inMerchantZone } from '../src/game/items';
import { buildRefusal, merchantSpot, roundYard, tradeGold, wallRefusal } from '../src/game/kingdom';
import { checkObstacles, crossesYard, importAuthoredMap, inYard, kingdomFence, lineAt, lineNearest, MAPS, merchantFence, obstaclePolygon, parseObstacleFile, registerAuthoredMap, registerMap, safeAreaGap, validateMap, yardEdge, yardFence, yardGround, type MapDefinition, type MerchantYard, type Obstacle } from '../src/game/maps';
import { SnapshotDecoder, worldSnapshot } from '../src/network/delta';
import { stand } from './fixtures/kingdom-base';
import { FENCE, POST, withYard, YARD, yardFile, yardMap } from './fixtures/yard';

// Kingdom mode (ADR 0016): a trading post in a fenced yard with gates and a path for the Caravans (docs/trading-post-fence.md).

const RULES = BALANCES.default.kingdom.trade, { line: LINE, sell: SELL } = yardGround(YARD);
const run = (w: World, seconds: number, each?: () => void) => { for (let i = 0; i < Math.round(seconds / 0.05); i++) { step(w, 0.05); each?.(); } };
function until(w: World, limit: number, done: () => boolean, each?: () => void) {
  const from = w.time;
  while (!done()) { assert.ok(w.time - from < limit, `not done within ${limit} s`); step(w, 0.05); each?.(); }
  return w.time - from;
}
const caravanOf = (w: World, market: Unit) => w.units.find(u => u.market === market.id && u.hp > 0);
const offPath = (p: Point) => distance(p, lineAt(LINE, lineNearest(LINE, p)));
const turn = (a: Point, b: Point, c: Point) => Math.sign((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x));
const crosses = (p: Point, q: Point, a: Point, b: Point) => turn(p, q, a) * turn(p, q, b) < 0 && turn(a, b, p) * turn(a, b, q) < 0;
const lineOf = (o: Obstacle): [Point, Point] => { const [a, b, c, d] = obstaclePolygon(o); return [{ x: (a.x + d.x) / 2, z: (a.z + d.z) / 2 }, { x: (b.x + c.x) / 2, z: (b.z + c.z) / 2 }]; };
const RAILS = FENCE.map(lineOf);
/** Watches the Caravans: near the path while in the yard, never through the fence; notes by which gate each comes in and goes out. */
function watcher(w: World) {
  const last = new Map<number, Point>(), within = new Map<number, boolean>(), passed = new Map<number, string>(), seen = { passed, worst: 0, check() {
    for (const u of w.units) if (u.kind === 'caravan' && u.hp > 0) {
      const from = last.get(u.id);
      if (from) {
        assert.ok(!RAILS.some(([a, b]) => crosses(from, u, a, b)), `Caravan ${u.id} went through the fence at ${u.x.toFixed(1)}, ${u.z.toFixed(1)}`);
        // In or out by a metre: one who is jostled in the gate has not gone through it twice.
        const before = within.get(u.id) ?? false, now = safeAreaGap(w.map.merchant, u) > 1 ? false : inYard(YARD, u) && yardEdge(YARD, u) > 1 ? true : before;
        within.set(u.id, now);
        if (now !== before) passed.set(u.id, (passed.get(u.id) ?? '') + (distance(u, YARD.gates[0]) < distance(u, YARD.gates[1]) ? 'W' : 'S'));
      }
      if (inYard(YARD, u)) seen.worst = Math.max(seen.worst, offPath(u));
      last.set(u.id, { x: u.x, z: u.z });
    }
  } };
  return seen;
}
function market(w: World, seat: number, x: number, z: number) { w.players[seat].wood = 1e5; return stand(w, 'market', x, z, seat); }

test('the fence of a yard: straight rails of at most 3 m along its sides, closed but for the gates', () => {
  const check = (yard: MerchantYard) => {
    const pieces = yardFence(yard, RULES.fence), ends = pieces.map(lineOf), { gates, sides } = yardGround(yard);
    assert.equal(new Set(pieces.map(o => o.id)).size, pieces.length);
    assert.ok(pieces.every(o => /^merchant-fence-\d+-\d+$/.test(o.id) && o.shape === 'box' && o.hx <= 1.5 + 1e-9 && o.hz === 0.15));
    for (const [a, b] of ends) for (const p of [a, b]) assert.ok(sides.some(({ from, to }) => Math.abs(distance(from, p) + distance(p, to) - distance(from, to)) < 1e-6), 'on the outline');
    const loose = ends.flat().filter((p, i, all) => !all.some((q, k) => k !== i && distance(p, q) < 1e-6));
    assert.equal(loose.length, 2 * gates.length, 'no gap but the gates');
    for (const gate of gates) {
      const [a, b] = [...loose].sort((p, q) => distance(p, gate.at) - distance(q, gate.at));
      assert.ok(Math.abs(distance(a, b) - 6) < 1e-6 && Math.abs(distance(a, gate.at) - 3) < 1e-6);
    }
    const whole = sides.reduce((sum, side) => sum + side.length, 0);
    assert.ok(Math.abs(ends.reduce((sum, [a, b]) => sum + distance(a, b), 0) - (whole - 6 * gates.length)) < 1e-6);
  };
  check(YARD);
  // Turned, listed the other way round, with its gates a little off the outline.
  const c = Math.cos(0.5), s = Math.sin(0.5), turned = (p: Point) => ({ x: 50 + p.x * c - p.z * s, z: 20 + p.x * s + p.z * c });
  const other: MerchantYard = { outline: YARD.outline.map(turned).reverse(), gates: [{ x: 5, z: -22 }, { x: 12, z: -3 }].map(turned), path: YARD.path.map(turned), sellingSpot: turned(YARD.sellingSpot) };
  check(other);
  assert.equal(yardFence(other, RULES.fence).length, FENCE.length);
});

test('kingdomFence is the round fence on a Map without a yard, and that Map is as it was', () => {
  const map = MAPS.default, starts = map.territories.map(t => t.base);
  assert.deepEqual(kingdomFence(map, RULES), merchantFence({ x: 0, z: 0, radius: 15 }, starts, RULES.fence));
  const w = createWorld({ ...defaultSettings(), mode: 'kingdom' });
  assert.deepEqual(w.kingdom!.merchant, { x: 0, z: 0, radius: 15 });
  assert.ok(!('kingdomYard' in exportMap('default').map) && !JSON.stringify(worldSnapshot(w)).includes('"yard"'));
});

test('obstacles:check takes the fence of a yard, and refuses what stands in its path', () => {
  const off = registerMap('yard-check', yardMap());
  try {
    const file = parseObstacleFile(JSON.parse(JSON.stringify(yardFile('yard-check'))), 'yard-check').file!;
    assert.deepEqual(checkObstacles(MAPS['yard-check'], file), { ok: true, problems: [], ids: [] });
    const props: Obstacle[] = [{ id: 'cart', shape: 'box', x: 30, z: -25, hx: 2, hz: 1 }, { id: 'tree', shape: 'circle', x: 21.5, z: -14, r: 0.4 }];
    assert.deepEqual(checkObstacles(MAPS['yard-check'], { ...file, obstacles: [...file.obstacles, ...props] }).ids, ['tree']);
    // The building, turned so that a corner of it comes into the path: it is asked about where a Kingdom match has it.
    const near = { ...yardMap(), kingdomMerchant: { x: 18, z: -15 } }, turned = file.obstacles.map(o => o.id === 'trading-post' ? { ...o, yaw: Math.atan2(3, 4) } : o);
    assert.deepEqual(checkObstacles(near, { ...file, obstacles: turned }).ids, ['trading-post']);
  } finally { off(); }
});

test('the inside of the yard is the safe area: nobody is hurt there, nobody builds there, the hero trades there', () => withYard((w, name) => {
  const foe = w.units.find(u => u.team === 1 && u.kind === 'hero')!;
  // Inside a far corner, 22 m from the building; and just past the fence, 11 m from it.
  for (const [at, safe] of [[{ x: 33, z: -27 }, true], [{ x: 5, z: -5 }, true], [{ x: 16, z: -3.5 }, false], [{ x: 3.5, z: -15 }, false]] as const) {
    const man = spawn(w, 0, 'footman', at, 0); man.x = at.x; man.z = at.z;
    const hp = man.hp;
    damageUnit(w, man, foe, 10);
    assert.deepEqual([man.hp === hp, inMerchantZone(man, w.map)], [safe, safe], `${at.x}, ${at.z}`);
    man.hp = 0;
  }
  Object.assign(w.players[0], { gold: 1e5, wood: 1e5, ore: 1e5, tier: 3 });
  // 10 m past the east side is free, 1 m past it is not; the old round area would have it the other way about for the first.
  assert.equal(buildRefusal(w, 0, 'farm', { x: 34 + 6 + 1, z: -16 }, 0)?.message, 'Too close to the merchant');
  assert.notEqual(buildRefusal(w, 0, 'farm', { x: 34 + 6 + 12, z: -16 }, 0)?.message, 'Too close to the merchant');
  assert.equal(wallRefusal(w, 0, { x: 35, z: -30 }, { x: 35, z: -10 }, 'timber')?.message, 'Too close to the merchant');
  assert.notEqual(wallRefusal(w, 0, { x: 38, z: -30 }, { x: 38, z: -10 }, 'timber')?.message, 'Too close to the merchant');
  // The price goes by the way to the fence.
  assert.equal(tradeGold(w, { x: 100, z: -15 }, 'wood'), Math.round(RULES.load * (RULES.base + 66 / RULES.per)));
  const hero = w.units.find(u => u.team === 0 && u.kind === 'hero')!, spot = merchantSpot(w, 0, hero);
  assert.ok(inYard(YARD, spot) && offPath(spot) > 2.5, 'his place is clear of the path');
  assert.equal(applyAction(w, 0, { type: 'order', ids: [hero.id], order: 'move', point: spot }), true);
  until(w, 150, () => distance(hero, spot) < 1);
  assert.equal(atMerchant(w, 0), true);
  // A client has it all, and a classic match nothing of it.
  const client = new SnapshotDecoder().full(JSON.parse(JSON.stringify(worldSnapshot(w))));
  assert.deepEqual([client.kingdom!.merchant, client.map.merchant], [{ ...POST, radius: 15, yard: YARD }, { ...POST, radius: 15, yard: YARD }]);
  const classic = createWorld({ ...defaultSettings(), map: name }, { obstacles: yardFile(name) });
  assert.deepEqual(classic.map.merchant, MAPS.default.merchant);
  assert.ok(FENCE.every(o => walkable(o, classic.map, classic.structures, classic.units) && !walkable(o, w.map, w.structures, w.units)));
  assert.ok(YARD.gates.every(gate => bodyFits(gate, 1.8, w.map, w.structures, w.units)), 'a Ram fits through');
}));

test('Caravans of all four seats come in by their gate, follow the path, sell, leave by the other gate and get home, and do not jam', t => withYard(w => {
  const places = [market(w, 1, -60, -50), market(w, 0, -60, 60), market(w, 3, 70, 50), market(w, 2, 75, -60), market(w, 0, -20, 70), market(w, 1, -70, 0), market(w, 2, 0, -75), market(w, 3, 70, 10)];
  const seen = watcher(w), sold = new Map<number, number>(), home = new Map<number, number>(), haul = new Map<number, string | undefined>();
  let waited = 0;
  run(w, 330, () => {
    seen.check();
    for (const c of w.units) if (c.kind === 'caravan') {
      if (c.haul !== haul.get(c.id)) {
        if (c.haul === 'selling') { sold.set(c.id, (sold.get(c.id) ?? 0) + 1); assert.ok(distance(c, YARD.sellingSpot) < 2 && inMerchantZone(c, w.map)); }
        if (c.haul === 'unloading') home.set(c.id, (home.get(c.id) ?? 0) + 1);
        haul.set(c.id, c.haul);
      }
      if (c.yardWay?.inside && c.order === 'hold' && c.haul !== 'selling') waited += 0.05;
    }
  });
  const ways = places.map(place => seen.passed.get(caravanOf(w, place)!.id)!);
  t.diagnostic(`ways ${ways.join(' ')}; at most ${seen.worst.toFixed(2)} m from the path; ${waited.toFixed(0)} s in line in all`);
  assert.ok(seen.worst < 2, `${seen.worst.toFixed(2)} m from the path`);
  for (const place of places) { const { id } = caravanOf(w, place)!; assert.ok(sold.get(id)! >= 3 && home.get(id)! >= 3, `${place.team}: sold ${sold.get(id)}, home ${home.get(id)}`); }
  // West and north by the west gate, south and east by the south gate; out by the other every time.
  ways.forEach((way, i) => assert.match(way, [0, 3, 5, 6].includes(i) ? /^(WS)+W?$/ : /^(SW)+S?$/, `${i}: ${way}`));
  assert.ok(waited < 60);
}));

test('a post that lies in the way of nobody: four seats\' Caravans from their own towns sell and get home', () => withYard(w => {
  const places = w.kingdom!.starts.map(start => market(w, start.site, start.x * 0.55, start.z * 0.55)), seen = watcher(w);
  until(w, 240, () => w.players.every(p => p.caravanHome), seen.check);
  assert.ok(seen.worst < 2);
  assert.ok(places.every(place => /^(WS|SW)/.test(seen.passed.get(caravanOf(w, place)!.id)!)));
}));

test('many at once stand in line on the path and all get through; men who stand in it do not stop them', t => withYard(w => {
  const places = Array.from({ length: 6 }, (_, i) => market(w, i % 2 ? 1 : 0, -50 - 14 * Math.floor(i / 2), i % 2 ? -34 : -12));
  // A rank of enemies on hold across the path, inside, where nobody can be hurt.
  const rank = Array.from({ length: 5 }, (_, i) => spawn(w, 2, 'footman', { x: 12, z: -24 + i }, 0));
  assert.equal(applyAction(w, 2, { type: 'order', ids: rank.map(u => u.id), order: 'hold' }), true);
  const seen = watcher(w), done = new Set<number>();
  const seconds = until(w, 260, () => done.size === 6, () => { seen.check(); for (const place of places) { const c = caravanOf(w, place); if (c?.haul === 'unloading') done.add(c.id); } });
  t.diagnostic(`six home in ${seconds.toFixed(0)} s; at most ${seen.worst.toFixed(2)} m from the path`);
  assert.ok(seen.worst < 3.5);
}));

test('with one gate walled off a Caravan turns round in the yard and uses the other for both', () => {
  const map = yardMap();
  // Rock before the south gate, all the way along that side.
  withYard(w => {
    w.map = { ...w.map, obstacles: [...w.map.obstacles, [{ x: 7, z: -3.5 }, { x: 17, z: -3.5 }, { x: 17, z: -1 }, { x: 7, z: -1 }]] };
    const place = market(w, 0, -40, 50), seen = watcher(w);
    until(w, 200, () => !!w.players[0].caravanHome, seen.check);
    assert.match(seen.passed.get(caravanOf(w, place)!.id)!, /^WW/);
    assert.ok(seen.worst < 2.5);
  }, map);
});

test('the escort waits outside the gate by which its Caravan comes out, goes round the yard and not through it, and does not hold it up', t => {
  const trips = (escorted: boolean) => {
    let result = { seconds: 0, inside: 0, far: 0 };
    withYard(w => {
      const place = market(w, 1, -70, -30);
      run(w, 2.2);
      const caravan = caravanOf(w, place)!, own = escorted ? Array.from({ length: 8 }, (_, i) => spawn(w, 1, 'footman', { x: place.x + 12 + i % 4 * 1.4, z: place.z + 6 + Math.floor(i / 4) * 1.4 }, 1)) : [];
      if (escorted) assert.equal(applyAction(w, 1, { type: 'order', ids: own.map(u => u.id), order: 'follow', target: caravan.id } as GameAction), true);
      const seen = watcher(w);
      let count = 0, gold = false, inside = 0, looks = 0, far = 0;
      const seconds = until(w, 400, () => count === 2, () => {
        seen.check();
        const now = caravan.carrying?.resource === 'gold'; if (gold && !now) count++; gold = now;
        for (const u of own) { looks++; if (inYard(YARD, u)) inside++; }
        // Once it is well out of the yard they are with it.
        if (escorted && gold && !caravan.yardWay && !inYard(YARD, caravan)) far = Math.max(far, distance(caravan, { x: own.reduce((s, u) => s + u.x, 0) / 8, z: own.reduce((s, u) => s + u.z, 0) / 8 }));
      });
      assert.match(seen.passed.get(caravan.id)!, /^WSWS$/);
      assert.ok(seen.worst < 2);
      result = { seconds, inside: inside / (looks || 1), far };
    });
    return result;
  };
  const alone = trips(false), escorted = trips(true);
  t.diagnostic(`two trips: ${alone.seconds.toFixed(0)} s alone, ${escorted.seconds.toFixed(0)} s with an escort; its men ${(escorted.inside * 100).toFixed(1)}% of the time in the yard, ${escorted.far.toFixed(0)} m off at most on the way home`);
  assert.ok(escorted.seconds < alone.seconds * 1.1);
  assert.ok(escorted.inside < 0.01);
  assert.ok(escorted.far < 25);
});

test('the way round the yard goes by its corners', () => {
  const from = { x: 0, z: -22 }, to = { x: 12, z: 0 };
  assert.ok(crossesYard(YARD, from, to));
  const next = roundYard(YARD, from, to, 2);
  assert.deepEqual([next.x, next.z].map(n => Math.round(n * 1000) / 1000), [1, -1]);
  assert.deepEqual(roundYard(YARD, next, to, 2), to);
});

// ---- The Map file ----

const HALF = 312.5, CELL = 2.5, STRIDE = 251;
function authored(yard: unknown, fields: object = {}, rock?: { x: number; z: number; half: number }) {
  const { territories, gates, boss, merchant } = structuredClone(MAPS.default) as MapDefinition, heights = new Array<number>(STRIDE * STRIDE).fill(0);
  if (rock) for (let dz = -rock.half, j = 0; dz <= rock.half; dz += CELL, j++) for (let dx = -rock.half; dx <= rock.half; dx += CELL) heights[Math.round((rock.z + dz + HALF) / CELL) * STRIDE + Math.round((rock.x + dx + HALF) / CELL)] = j % 2 ? 10 : 0;
  return { formatVersion: 2, source: 'authored', name: 'authored-yard', map: { size: { half: HALF }, boss: { ...boss, x: 60, z: 60 }, merchant, gates: gates.map(gate => ({ ...gate, lineWidth: 60 })), territories,
    terrain: { cell: CELL, heights, waterSurface: new Array(STRIDE * STRIDE).fill(null), fords: [], bridges: [] }, kingdomMerchant: POST, kingdomYard: yard, ...fields } };
}

test('a yard survives import and export', () => {
  const result = importAuthoredMap(authored(YARD));
  assert.deepEqual(result.refusals, []);
  const off = registerAuthoredMap('authored-yard', result.map!);
  let written: ReturnType<typeof authored>;
  try { written = JSON.parse(JSON.stringify(exportMap('authored-yard', { ...yardFile('authored-yard') }))); } finally { off(); }
  assert.deepEqual(written.map.kingdomYard, YARD);
  const again = importAuthoredMap(written);
  assert.deepEqual([again.refusals, again.map!.kingdomYard], [[], YARD]);
});

test('a yard that is none, or that Caravans cannot use, is refused in words', () => {
  const change = (fields: Partial<MerchantYard>) => ({ ...YARD, ...fields }), [a, b, c, d] = YARD.outline, [west, south] = YARD.gates, inner = YARD.path.slice(1, -1);
  const cases: [string, unknown, RegExp, object?, { x: number; z: number; half: number }?][] = [
    ['no lists', { outline: YARD.outline }, /map\.kingdomYard needs outline, gates and path as lists of points, and sellingSpot as a point/],
    ['with openings', YARD, /kingdomYard and map\.kingdomFenceOpenings cannot stand together/, { kingdomFenceOpenings: [{ x: 1, z: -15 }] }],
    ['on the merchant', YARD, /map\.merchant has a yard/, { merchant: { x: -85, z: -30, radius: 25, yard: YARD } }],
    ['three corners', change({ outline: [a, b, c] }), /has 3 corners; it needs four/],
    ['corners out of order', change({ outline: [a, c, b, d] }), /crosses itself or bends inward/],
    ['bends inward', change({ outline: [a, b, { x: 12, z: -20 }, d] }), /crosses itself or bends inward/],
    ['too small', change({ outline: [{ x: 11, z: -28 }, { x: 21, z: -28 }, { x: 21, z: -4 }, { x: 11, z: -4 }] }), /is 10 m long; it must be 12 to 80 m/],
    ['one gate', change({ gates: [west] }), /has 1 gate; its path needs two/],
    ['gate off the outline', change({ gates: [west, { x: 12, z: -7 }] }), /Gate 1 of the Kingdom yard at \(12, -7\) is 3 m from the outline/],
    ['gate over a corner', change({ gates: [west, { x: 6, z: -4 }], path: [west, ...inner, { x: 6, z: -4 }] }), /Gate 1 of the Kingdom yard at \(6, -4\) is 2 m from a corner/],
    ['gates overlap', change({ gates: [west, south, { x: 17, z: -4 }] }), /Gates 1 at \(12, -4\) and 2 at \(17, -4\) of the Kingdom yard overlap: their middles are 5 m apart/],
    ['path starts nowhere', change({ path: inner.concat(south) }), /The path of the Kingdom yard starts at \(20, -22\), 16 m from the nearest gate/],
    ['path back to its gate', change({ path: [west, ...inner.slice(0, 2), west] }), /starts and ends at the same gate/],
    ['path outside', change({ path: [west, { x: 20, z: -30 }, ...inner.slice(1), south] }), /Point 1 of the path of the Kingdom yard at \(20, -30\) is outside the yard/],
    ['path through the building', change({ path: [west, { x: 15, z: -15 }, south], sellingSpot: { x: 9, z: -19 } }), /passes .* from the middle of the trading post/],
    ['path along the fence', change({ path: [west, { x: 20, z: -27.5 }, { x: 32, z: -27.5 }, ...inner.slice(1), south] }), /too narrow or blocked at .*two Caravans must be able to pass/],
    ['spot off the path', change({ sellingSpot: { x: 29, z: -15 } }), /The selling spot of the Kingdom yard at \(29, -15\) is 5\.5 m from the path/],
    ['spot far from the building', change({ sellingSpot: { x: 5.5, z: -22 } }), /is 12\.\d m from the trading post at \(16, -15\): it must be beside it/],
    ['building outside', YARD, /The Kingdom trading post at \(40, -15\) is not inside its yard/, { kingdomMerchant: { x: 40, z: -15 } }],
    ['building at the fence', YARD, /is 3 m from the outline of its yard: its building needs 5 m/, { kingdomMerchant: { x: 31, z: -15 } }],
    ['rock in the yard', YARD, /The Kingdom yard stands on blocked ground at/, {}, { x: 30, z: -25, half: 2.5 }],
    ['rock before a gate', YARD, /too narrow or blocked at/, {}, { x: -1.5, z: -22.5, half: 2.5 }],
  ];
  for (const [what, yard, pattern, fields, rock] of cases) {
    const result = importAuthoredMap(authored(yard, fields, rock));
    assert.equal(result.ok, false, what);
    assert.match(result.refusals.map(problem => problem.message).join('\n'), pattern, what);
  }
  assert.match(validateMap({ ...yardMap(), kingdomFenceOpenings: [{ x: 1, z: -15 }] }).join('\n'), /cannot stand together/, 'a coded Map too');
});

test('a base whose Caravans cannot reach a gate is refused', () => {
  // A ring of rock round one base.
  const file = authored(YARD), heights = file.map.terrain.heights, { base } = file.map.territories[0];
  for (let j = -25; j <= 25; j++) for (let i = -25; i <= 25; i++) if (Math.max(Math.abs(i), Math.abs(j)) >= 23) heights[(Math.round((base.z + HALF) / CELL) + j) * STRIDE + Math.round((base.x + HALF) / CELL) + i] = (i + j) % 2 ? 12 : 0;
  assert.match(importAuthoredMap(file).refusals.map(problem => problem.message).join('\n'), /A Caravan from the base of Territory 0 at .* cannot reach a gate of the Kingdom yard/);
});

// ---- Riverlands ----

const FIXTURES = process.env.CW_CLIENT_FIXTURES ?? path.resolve('..', 'commander-wars-unreal', 'Fixtures');
const RIVERLANDS = path.join(FIXTURES, 'ServerMaps', 'riverlands.map.json'), RIVERLANDS_OBSTACLES = path.join(FIXTURES, 'Maps', 'riverlands.obstacles.json');
test('on the real Riverlands a yard beside its crossroads is accepted, and all four seats trade there', { skip: !existsSync(RIVERLANDS) || !existsSync(RIVERLANDS_OBSTACLES) }, t => {
  const at = (p: Point) => ({ x: p.x + 1, z: p.z - 1 }), yard: MerchantYard = { outline: YARD.outline.map(at), gates: YARD.gates.map(at), path: YARD.path.map(at), sellingSpot: at(YARD.sellingSpot) };
  const file = JSON.parse(readFileSync(RIVERLANDS, 'utf8'));
  Object.assign(file.map, { kingdomMerchant: at(POST), kingdomYard: yard });
  delete file.map.kingdomFenceOpenings;
  const result = importAuthoredMap(file, () => false);
  assert.deepEqual(result.refusals, []);
  const off = registerAuthoredMap('riverlands-yard', result.map!);
  try {
    const raw = JSON.parse(readFileSync(RIVERLANDS_OBSTACLES, 'utf8'));
    // The level build clears the yard and puts its fence there.
    const kept = raw.obstacles.filter((o: Obstacle) => !o.id.startsWith('merchant-fence-') && !(o.x > 1 && o.x < 39 && o.z > -33 && o.z < -1));
    const obstacles = parseObstacleFile({ version: 1, map: 'riverlands-yard', obstacles: [...kept, ...kingdomFence(result.map!, RULES)] }, 'riverlands-yard').file!;
    t.diagnostic(`${raw.obstacles.length - kept.length} obstacles cleared`);
    assert.deepEqual(checkObstacles(MAPS['riverlands-yard'], obstacles).problems, []);
    const w = createWorld({ ...defaultSettings(), mode: 'kingdom', map: 'riverlands-yard' }, { obstacles }), { line } = yardGround(yard);
    w.kingdom!.starts.forEach(start => market(w, start.site, home(w, start.site).rally.x * 0.8, home(w, start.site).rally.z * 0.8));
    let worst = 0;
    const seconds = until(w, 400, () => w.players.every(p => p.caravanHome), () => { for (const c of w.units) if (c.kind === 'caravan' && inYard(yard, c)) worst = Math.max(worst, distance(c, lineAt(line, lineNearest(line, c)))); });
    t.diagnostic(`all four home in ${seconds.toFixed(0)} s, at most ${worst.toFixed(2)} m from the path`);
    assert.ok(worst < 2);
  } finally { off(); }
});
