import assert from 'node:assert/strict';
import { lit } from './fixtures/lit';
import test from 'node:test';
import { damageUnit } from '../src/game/combat';
import {
  actionRefusal, applyAction, applyAiAction, bodyFits, boxDistance, createWorld, defaultSettings, home, navigationGridBuildCountForTests, placeUnit, spawn, step, walkable, NAVIGATION_CELL_SIZE,
  type GameAction, type Point, type Unit, type World,
} from '../src/game/core';
import { buildingBox, isFinished, previewAction, wallRefusal } from '../src/game/kingdom';
import { terrainHeightAt } from '../src/game/maps';
import { blockingGate } from '../src/game/structures';
import { unitDefinition, type Kind } from '../src/game/units';
import { SnapshotDecoder, SnapshotEncoder } from '../src/network/delta';

// Kingdom mode (ADR 0016): walls drawn as a line, Gates, Towers and demolishing.

const kingdom = () => lit(createWorld({ ...defaultSettings(), mode: 'kingdom' }));
const unitOf = (w: World, team: number, kind: string) => w.units.find(u => u.team === team && u.kind === kind)!;
const rich = (w: World) => { for (const p of w.players) { p.gold = p.wood = p.ore = 10000; p.tier = 2; } };
const run = (w: World, seconds: number) => { for (let i = 0; i < Math.round(seconds / 0.05); i++) step(w, 0.05); };
function until(w: World, limit: number, done: () => boolean): number {
  const from = w.time;
  while (!done()) { assert.ok(w.time - from < limit, `not done within ${limit} s`); step(w, 0.05); }
  return w.time - from;
}
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
function stand(w: World, team: number, kind: Kind, at: Point): Unit {
  const unit = spawn(w, team, kind, at, -1);
  unit.footprint = { ...unitDefinition(kind).footprint!, yaw: 0 };
  return unit;
}
const finishAll = (w: World) => { for (const u of w.units) if (u.build) { delete u.build; u.hp = u.maxHp; } };
const added = (w: World, act: () => void) => { const before = w.nextId; act(); return w.units.filter(u => u.id >= before); };
function doAction(w: World, action: GameAction, seat = 0) {
  assert.equal(applyAction(w, seat, action), true, `${action.type}: ${actionRefusal(w, seat, action)?.reason}`);
}
const wall = (w: World, from: Point, to: Point, material?: 'timber' | 'stone', seat = 0) => added(w, () => doAction(w, { type: 'buildWall', from, to, material }, seat));
const put = (w: World, building: string, point: Point, yaw?: number, material?: 'timber' | 'stone') => added(w, () => doAction(w, { type: 'build', building, point, yaw, material }))[0];
const reason = (w: World, action: unknown, seat = 0) => actionRefusal(w, seat, action)?.reason ?? null;
const lineRefusal = (w: World, from: Point, to: Point, material?: string) => wallRefusal(w, 0, from, to, material)?.reason ?? null;

/** Open, level ground inside the ring used below. */
function centreFor(w: World, radius: number): Point {
  const sides = corners({ x: 0, z: 0 }, radius);
  for (let r = 0; r < 200; r += 4) for (let i = 0; i < 24; i++) {
    const c = { x: 70 + r * Math.cos(i / 24 * Math.PI * 2), z: 70 + r * Math.sin(i / 24 * Math.PI * 2) };
    if (sides.every((a, k) => !wallRefusal(w, 0, { x: c.x + a.x, z: c.z + a.z }, { x: c.x + sides[(k + 1) % sides.length].x, z: c.z + sides[(k + 1) % sides.length].z }))) return c;
  }
  throw new Error('no ground for a ring');
}
/** Five corners at odd angles. */
const corners = (c: Point, radius: number) => [0.31, 1.67, 2.83, 4.02, 5.33].map((angle, i) => ({ x: c.x + Math.cos(angle) * (radius + (i % 2) * 3), z: c.z + Math.sin(angle) * (radius + (i % 2) * 3) }));

function base() {
  const w = kingdom(); rich(w);
  const keepAt = { x: -w.kingdom!.starts[0].x, z: w.kingdom!.starts[0].z };
  return { w, keepAt };
}
/** A ring of five lines; returns its corners. Ends are given a little off, to be snapped. */
function ring(w: World, c: Point, radius: number, gap = 1.5): Point[] {
  const points = corners(c, radius);
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    wall(w, i ? { x: a.x + gap, z: a.z - gap / 2 } : a, i === points.length - 1 ? { x: b.x - gap, z: b.z + gap / 2 } : b);
  }
  return points;
}

/** The cells of the walk grid reached from `from`, stepping as the path search does. */
function flood(w: World, from: Point, limit: number): { reached: Point[]; escaped: boolean } {
  const size = NAVIGATION_CELL_SIZE, key = (x: number, z: number) => `${x},${z}`;
  const cell = (x: number, z: number) => ({ x: (x + 0.5) * size, z: (z + 0.5) * size });
  const open = (x: number, z: number) => walkable(cell(x, z), w.map, w.structures, w.units);
  const start = [Math.floor(from.x / size), Math.floor(from.z / size)], seen = new Set([key(start[0], start[1])]), queue = [start], reached: Point[] = [];
  for (let head = 0; head < queue.length; head++) {
    const [x, z] = queue[head];
    reached.push(cell(x, z));
    if (distance(cell(x, z), from) > limit) return { reached, escaped: true };
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const nx = x + dx, nz = z + dz;
      if (seen.has(key(nx, nz)) || !open(nx, nz) || dx && dz && (!open(x + dx, z) || !open(x, z + dz))) continue;
      seen.add(key(nx, nz)); queue.push([nx, nz]);
    }
  }
  return { reached, escaped: false };
}
/** Orders the unit to `to` and returns how near the Keep-side centre or the goal it got. */
function walk(w: World, unit: Unit, to: Point, seconds = 25) {
  doAction(w, { type: 'order', ids: [unit.id], order: 'move', point: to }, unit.team);
  run(w, seconds);
}

test('a ring of lines at odd angles lets no body through, on the grid or at the joints', () => {
  const { w } = base(), c = centreFor(w, 22);
  const inner = spawn(w, 0, 'footman', c, 1);
  const points = corners(c, 22), outer = points.map(p => spawn(w, 1, 'footman', { x: c.x + (p.x - c.x) * 1.45, z: c.z + (p.z - c.z) * 1.45 }, 1));
  for (const u of outer) u.damage = 0;
  inner.damage = 0;
  ring(w, c, 22);
  assert.equal(flood(w, c, 40).escaped, false);
  finishAll(w);
  assert.equal(flood(w, c, 40).escaped, false);
  for (const [i, u] of outer.entries()) {
    walk(w, u, { x: c.x + (c.x - points[i].x) * 0.1, z: c.z + (c.z - points[i].z) * 0.1 }, 20);
    assert.ok(distance(u, c) > 17, `walked in at corner ${i}: ${distance(u, c).toFixed(1)}`);
  }
  for (const [i, p] of points.entries()) {
    walk(w, inner, { x: c.x + (p.x - c.x) * 1.6, z: c.z + (p.z - c.z) * 1.6 }, 14);
    assert.ok(distance(inner, c) < 26, `walked out at corner ${i}: ${distance(inner, c).toFixed(1)}`);
  }
});

test('a Gate in the ring opens in Auto for own troops, hero and builder, keeps enemies out, and Lock and Hold open do as they say', () => {
  const { w } = base(), c = centreFor(w, 22), points = corners(c, 22);
  ring(w, c, 22);
  finishAll(w);
  const [a, b] = [points[1], points[2]], mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
  const gate = put(w, 'gate', { x: mid.x + 1, z: mid.z + 1 });
  assert.equal(gate.kind, 'timbergate');
  const entry = w.gates.find(g => g.id === gate.id)!;
  assert.equal(entry.site, -1);
  assert.equal(entry.open, false, 'solid while it is built');
  assert.equal(flood(w, c, 40).escaped, false, 'no gap round an unfinished Gate');
  finishAll(w); run(w, 0.1);
  assert.equal(flood(w, c, 40).escaped, true, 'the opening is ground');
  const out = { x: (mid.x - c.x) / distance(mid, c), z: (mid.z - c.z) / distance(mid, c) };
  // A Gate faces home; `normal` here is the way out of the ring.
  const faces = { x: Math.sin(entry.facing), z: Math.cos(entry.facing) };
  const sign = Math.sign(faces.x * out.x + faces.z * out.z), normal = { x: faces.x * sign, z: faces.z * sign };
  const front = (metres: number) => ({ x: entry.x + normal.x * metres, z: entry.z + normal.z * metres });
  assert.ok(faces.x * (home(w, 0).base.x - entry.x) + faces.z * (home(w, 0).base.z - entry.z) >= 0, 'faces home, as a classic Gate does');

  const builder = unitOf(w, 0, 'builder'), hero = unitOf(w, 0, 'hero'), man = spawn(w, 0, 'footman', front(10), 1), enemy = spawn(w, 1, 'footman', front(11), 1);
  enemy.damage = 0; man.damage = 0; enemy.speed = 0; enemy.hp = enemy.maxHp = 1e9;
  const through = (u: Unit, side: number) => {
    placeUnit(w, u, front(-side * 8)); u.goal = { x: u.x, z: u.z };
    walk(w, u, front(side * 9), 12);
    return (u.x - entry.x) * normal.x + (u.z - entry.z) * normal.z;
  };
  for (const u of [man, hero, builder]) {
    assert.ok(through(u, -1) < -5, `${u.kind} in`);
    assert.ok(through(u, 1) > 5, `${u.kind} out`);
    placeUnit(w, u, front(40)); u.goal = { x: u.x, z: u.z };
  }
  // Neither goes out after the enemy and so opens the Gate for him.
  man.speed = hero.speed = 0;
  run(w, 1);
  enemy.speed = 2.4;
  assert.ok(through(enemy, -1) > 0, 'an enemy stays out');
  placeUnit(w, enemy, front(50)); enemy.goal = { x: enemy.x, z: enemy.z }; enemy.speed = 0;

  man.speed = 2.4;
  doAction(w, { type: 'gate', action: 'lock', gate: gate.id });
  assert.ok(through(man, -1) > 0 && through(builder, -1) > 0, 'Lock keeps everyone out');
  placeUnit(w, man, front(40)); placeUnit(w, builder, front(42)); man.goal = { x: man.x, z: man.z }; builder.goal = { x: builder.x, z: builder.z };
  doAction(w, { type: 'gate', action: 'holdOpen', gate: gate.id });
  enemy.speed = 2.4;
  assert.ok(through(enemy, -1) < -5, 'Hold open lets all in');
  for (const action of ['repair', 'tower'] as const) assert.equal(applyAction(w, 0, { type: 'gate', action, gate: gate.id }), false);
  assert.equal(applyAction(w, 0, { type: 'gate', action: 'lock', site: 0 }), false, 'the classic form finds no Kingdom Gate');
  assert.equal(applyAction(w, 1, { type: 'gate', action: 'lock', gate: gate.id }), false, 'not the enemy\'s to lock');
});

test('a Gate on a line replaces and cuts back the pieces under it, and stands by itself where there is no wall', () => {
  const { w } = base(), c = centreFor(w, 22);
  const pieces = wall(w, { x: c.x - 16, z: c.z }, { x: c.x + 16, z: c.z });
  assert.equal(pieces.length, 4);
  const gate = put(w, 'gate', { x: c.x - 2, z: c.z + 3 });
  const walls = w.units.filter(u => u.kind === 'timberwall');
  const spans = [...walls, gate].map(u => [u.x - u.footprint!.halfWidth, u.x + u.footprint!.halfWidth]).sort((p, q) => p[0] - q[0]);
  assert.ok(Math.abs(spans[0][0] - (c.x - 16)) < 0.01 && Math.abs(spans.at(-1)![1] - (c.x + 16)) < 0.01);
  for (let i = 1; i < spans.length; i++) assert.ok(Math.abs(spans[i][0] - spans[i - 1][1]) < 0.01, `gap at ${i}: ${spans[i][0] - spans[i - 1][1]}`);
  const cut = walls.filter(u => u.footprint!.halfWidth < 3.9);
  assert.ok(cut.length >= 1);
  for (const u of cut) assert.ok(Math.abs(u.maxHp - 500 * u.footprint!.halfWidth / 4) < 0.5, 'health by length');
  const alone = put(w, 'gate', { x: c.x, z: c.z + 14 }, 0.4);
  assert.ok(Math.abs(Math.sin(alone.footprint!.yaw - 0.4)) < 0.01);
});

test('a wall that ends on a cliff leaves no gap, and may not cross blocked ground elsewhere', t => {
  const { w } = base();
  const open = (p: Point) => bodyFits(p, 0.5, w.map, w.structures, w.units);
  let found: { from: Point; to: Point; dir: Point; pieces: Unit[] } | undefined;
  for (let x = -250; x <= 250 && !found; x += 7) for (let z = -250; z <= 250 && !found; z += 7) for (let k = 0; k < 8 && !found; k++) {
    const dir = { x: Math.cos(k * Math.PI / 4 + 0.13), z: Math.sin(k * Math.PI / 4 + 0.13) }, from = { x, z }, to = { x: x + dir.x * 40, z: z + dir.z * 40 };
    const at = (m: number) => ({ x: x + dir.x * m, z: z + dir.z * m });
    const height = w.map.terrain ? Math.abs(terrainHeightAt(w.map, to.x, to.z) - terrainHeightAt(w.map, x, z)) : 0;
    if (!open(from) || open(to) || !open(at(10)) || height < 2 || wallRefusal(w, 0, from, to)) continue;
    const pieces = wall(w, from, to);
    found = { from, to, dir, pieces };
  }
  assert.ok(found, 'a place where a wall can close against blocked ground');
  const last = found.pieces.at(-1)!, end = { x: last.x + found.dir.x * last.footprint!.halfWidth, z: last.z + found.dir.z * last.footprint!.halfWidth };
  t.diagnostic(`line from ${found.from.x},${found.from.z}: ${found.pieces.length} pieces, ${distance(found.from, end).toFixed(1)} of 40 m kept`);
  assert.ok(distance(found.from, end) < 39.9, 'cut off inside the rock');
  assert.equal(open(end), false, 'the end is in blocked ground');
  // Round the end: no body fits anywhere across the line between the wall end and the blocked ground beyond it.
  for (let m = -2; m <= 2; m += 0.25) assert.equal(open({ x: end.x + found.dir.x * m * 0.25, z: end.z + found.dir.z * m * 0.25 }), false, `gap at the end, ${m}`);
  const beyond = { x: found.from.x + found.dir.x * 60, z: found.from.z + found.dir.z * 60 };
  if (open(beyond)) assert.equal(lineRefusal(w, found.from, beyond), 'blocked');
});

test('every refusal of a line, a Gate, a Tower and demolishing', () => {
  const w = kingdom(), at = w.kingdom!.starts[0];
  const line = (from: Point, to: Point, material?: string) => ({ type: 'buildWall', from, to, material });
  const a = { x: 40, z: 60 }, b = { x: 70, z: 60 };
  assert.equal(reason(createWorld(), line(a, b)), 'not-kingdom');
  assert.equal(reason(createWorld(), { type: 'demolish', id: 1 }), 'not-kingdom');
  for (const world of [createWorld()]) assert.equal(applyAction(world, 0, line(a, b) as GameAction), false);
  w.players[0].tier = 1; rich(w); w.players[0].tier = 1;
  assert.equal(reason(w, line(a, b, 'stone')), 'needs-tier');
  assert.equal(reason(w, { type: 'build', building: 'tower', point: a, material: 'stone' }), 'needs-tier');
  assert.equal(reason(w, line(a, b, 'brick')), 'invalid');
  assert.equal(reason(w, { type: 'buildWall', from: a, to: { x: NaN, z: 0 } }), 'invalid');
  assert.equal(reason(w, line(a, { x: 41, z: 60 })), 'too-short');
  assert.equal(reason(w, line(a, { x: 170, z: 60 })), 'too-long');
  assert.equal(reason(w, line({ x: 300, z: 0 }, { x: 330, z: 0 })), 'off-map');
  w.players[0].wood = 29;
  assert.match(actionRefusal(w, 0, line(a, b))!.message, /30 wood/);
  w.players[0].wood = 10000;
  const c = centreFor(w, 22), from = { x: c.x - 15, z: c.z }, to = { x: c.x + 15, z: c.z };
  assert.equal(reason(w, line(from, to)), null);
  const enemy = spawn(w, 1, 'footman', { x: c.x + 10, z: c.z }, 1);
  const units = actionRefusal(w, 0, line(from, to))!;
  assert.equal(units.reason, 'units-in-the-way');
  assert.ok(units.at && distance(units.at, enemy) < 6, 'where it is');
  enemy.hp = 0;
  const merchant = w.map.merchant;
  assert.equal(reason(w, line({ x: merchant.x - 15, z: merchant.z }, { x: merchant.x + 15, z: merchant.z })), 'blocked');
  const { gold, wood } = w.players[0];
  wall(w, from, to);
  assert.deepEqual([w.players[0].gold, w.players[0].wood], [gold - 30, wood - 30]);
  assert.equal(reason(w, line({ x: from.x + 3, z: from.z + 0.5 }, { x: to.x - 3, z: to.z + 0.5 })), 'blocked', 'on top of another');
  assert.equal(reason(w, line({ x: c.x, z: c.z - 8 }, { x: c.x, z: c.z + 8 })), null, 'lines may cross');
  const barracksAt = { x: c.x, z: c.z + 20 };
  stand(w, 0, 'barracks', barracksAt);
  assert.equal(reason(w, line({ x: c.x - 15, z: barracksAt.z }, { x: c.x + 15, z: barracksAt.z })), 'blocked');
  assert.equal(reason(w, { type: 'build', building: 'tower', point: barracksAt }), 'blocked');
  assert.equal(reason(w, { type: 'build', building: 'gate', point: barracksAt }), 'blocked');
  assert.equal(reason(w, { type: 'build', building: 'farm', point: { x: c.x, z: c.z + 3 } }), 'blocked', 'no building on a wall');
  const gate = put(w, 'gate', { x: c.x, z: c.z });
  assert.equal(reason(w, line({ x: c.x, z: c.z - 8 }, { x: c.x, z: c.z + 8 })), 'blocked', 'not across an opening');
  assert.equal(reason(w, { type: 'build', building: 'tower', point: { x: c.x, z: c.z + 1 } }), 'blocked');
  assert.equal(reason(w, { type: 'demolish', id: gate.id }), 'unfinished');
  assert.equal(reason(w, { type: 'demolish', id: unitOf(w, 0, 'base').id }), 'keep');
  assert.equal(reason(w, { type: 'demolish', id: gate.id }, 1), 'not-yours');
  assert.equal(reason(w, { type: 'demolish', id: 99999 }), 'not-yours');
  unitOf(w, 0, 'builder').hp = 0;
  assert.equal(reason(w, line(a, b)), 'no-builder');
  w.networked = true; w.players[1].controller = 'ai';
  assert.equal(applyAction(w, 1, { type: 'demolish', id: gate.id }), false);
  assert.equal(applyAiAction(w, 1, { type: 'demolish', id: gate.id }), false, 'not its own');
});

test('one order builds a 60 m line with one builder, two are faster, and a builder inside is pushed out', t => {
  const timed = (count: number) => {
    const { w } = base(), c = centreFor(w, 34);
    const from = { x: c.x - 30, z: c.z }, to = { x: c.x + 30, z: c.z };
    const builders = [unitOf(w, 0, 'builder'), ...Array.from({ length: count - 1 }, () => spawn(w, 0, 'builder', { x: from.x - 4, z: from.z + 6 }, -1))];
    builders.forEach((builder, i) => { placeUnit(w, builder, { x: from.x + 1 + i, z: from.z + 0.2 }); builder.goal = { x: builder.x, z: builder.z }; });
    const pieces = added(w, () => doAction(w, { type: 'buildWall', from, to, ids: builders.map(u => u.id) }));
    assert.equal(pieces.length, 8);
    for (const builder of builders) assert.ok(bodyFits(builder, 0.5, w.map, w.structures, w.units) && builder.z > c.z, 'pushed to the side it was on');
    const order: number[] = [];
    const seconds = until(w, 200, () => {
      for (const piece of pieces) if (isFinished(piece) && !order.includes(piece.id)) order.push(piece.id);
      return pieces.every(isFinished);
    });
    if (count === 1) assert.deepEqual(order, pieces.map(p => p.id).sort((a, b) => (order[0] === pieces[0].id ? a - b : b - a)), 'one after another along the line');
    return seconds;
  };
  const one = timed(1), two = timed(2);
  t.diagnostic(`60 m timber line: one builder ${one.toFixed(1)} s, two ${two.toFixed(1)} s`);
  assert.ok(two < one * 0.7, `${one} ${two}`);
  assert.ok(one < 80);
});

test('cancelling, demolishing and destroying open the ground, and a wall piece is repaired for its length', () => {
  const { w } = base(), c = centreFor(w, 22), from = { x: c.x - 15, z: c.z }, to = { x: c.x + 15, z: c.z };
  const pieces = wall(w, from, to), spot = (u: Unit) => ({ x: u.x, z: u.z });
  const open = (p: Point) => walkable(p, w.map, w.structures, w.units);
  const [first, second, third] = [spot(pieces[0]), spot(pieces[1]), spot(pieces[2])];
  assert.ok(!open(first) && !open(second) && !open(third));
  const wood = w.players[0].wood;
  doAction(w, { type: 'cancelBuild', id: pieces[0].id });
  assert.ok(open(first) && w.players[0].wood > wood);
  finishAll(w);
  doAction(w, { type: 'demolish', id: pieces[1].id });
  assert.ok(open(second));
  damageUnit(w, pieces[2], unitOf(w, 1, 'hero'), 10000);
  run(w, 0.1);
  assert.ok(open(third) && !w.units.includes(pieces[2]));

  const worn = pieces[3], builder = unitOf(w, 0, 'builder');
  placeUnit(w, builder, { x: worn.x, z: worn.z + 4 });
  damageUnit(w, worn, unitOf(w, 1, 'hero'), worn.maxHp / 2);
  const goods = () => w.players[0].gold + w.players[0].wood, before = goods();
  run(w, 3.2);
  doAction(w, { type: 'work', ids: [builder.id], target: worn.id });
  until(w, 40, () => worn.hp === worn.maxHp);
  const paid = before - goods(), full = 2 * 2 * worn.footprint!.halfWidth * w.balance.kingdom.work.repairCost;
  assert.ok(Math.abs(paid - full / 2) < 0.01, `${paid} of ${full / 2}`);

  const gate = put(w, 'gate', { x: c.x, z: c.z + 14 }, 0);
  doAction(w, { type: 'cancelBuild', id: gate.id });
  assert.equal(w.gates.length, 0);
  for (const gone of ['demolish', 'force']) {
    const another = put(w, 'gate', { x: c.x, z: c.z + 14 }, 0);
    finishAll(w);
    doAction(w, { type: 'gate', action: 'lock', gate: another.id });
    const post = { x: another.x + 3.5, z: another.z };
    assert.ok(!open(post) && blockingGate(w, { x: another.x, z: another.z - 2 }, { x: another.x, z: another.z + 2 }));
    if (gone === 'demolish') doAction(w, { type: 'demolish', id: another.id }); else damageUnit(w, another, unitOf(w, 1, 'hero'), 100000);
    // Broken, a finished Gate is forced open and stays; demolished, it goes.
    assert.equal(w.gates.length, gone === 'demolish' ? 0 : 1, gone);
    assert.equal(!!another.forced, gone === 'force');
    run(w, 0.1);
    // A forced Gate keeps its posts and opens its passage.
    assert.ok(open(post) === (gone === 'demolish') && !blockingGate(w, { x: another.x, z: another.z - 2 }, { x: another.x, z: another.z + 2 }), gone);
  }
});

test('nobody goes for an enemy wall, Gate or empty Tower unasked', () => {
  const { w } = base(), c = centreFor(w, 22);
  wall(w, { x: c.x - 15, z: c.z }, { x: c.x + 15, z: c.z });
  put(w, 'gate', { x: c.x, z: c.z });
  put(w, 'tower', { x: c.x + 16, z: c.z });
  finishAll(w);
  const enemy = [0, 1, 2, 3].map(i => spawn(w, 1, i % 2 ? 'archer' : 'footman', { x: c.x - 3 + i * 3, z: c.z + 8 }, 1));
  doAction(w, { type: 'order', ids: enemy.map(u => u.id), order: 'advance', point: { x: c.x, z: c.z - 10 } }, 1);
  const defences = w.units.filter(u => u.team === 0 && /wall|gate|tower/.test(u.kind));
  run(w, 8);
  for (const u of defences) assert.equal(u.hp, u.maxHp, u.kind);
  // Soldiers hurt a timber Gate only; walls and Towers fall to a Catapult.
  const target = defences.find(u => u.kind === 'timbergate')!;
  doAction(w, { type: 'order', ids: enemy.map(u => u.id), order: 'attack', point: { x: target.x, z: target.z }, target: target.id }, 1);
  run(w, 12);
  assert.ok(target.hp < target.maxHp, 'an ordered attack does damage');
  assert.ok(defences.every(u => u === target || u.hp === u.maxHp));
});

test('a Tower takes four who shoot farther and harder, lets them out on the inner side, and they live when it falls', () => {
  const { w } = base(), c = centreFor(w, 22);
  const tower = put(w, 'tower', c);
  const men = Array.from({ length: 5 }, (_, i) => spawn(w, 0, 'archer', { x: c.x - 6 + i * 3, z: c.z + 6 }, 1));
  const knight = spawn(w, 0, 'knight', { x: c.x, z: c.z - 6 }, 2);
  const enter = (u: Unit) => applyAction(w, 0, { type: 'garrison', unit: u.id, tower: tower.id });
  assert.equal(enter(men[0]), false, 'not while it is built');
  finishAll(w);
  assert.equal(enter(knight), false);
  assert.equal(applyAction(w, 0, { type: 'garrison', unit: men[0].id, site: 0 }), false);
  assert.deepEqual(men.map(enter), [true, true, true, true, false]);
  run(w, 0.5);
  for (const u of men.slice(0, 4)) assert.ok(u.garrison === tower.id && boxDistance(u, buildingBox(w, tower)!) === 0);
  assert.equal(new Set(men.slice(0, 4).map(u => `${u.x},${u.z}`)).size, 4);
  for (const u of men.slice(4)) u.hp = 0;
  const target = spawn(w, 1, 'footman', { x: c.x, z: c.z + men[0].range + 4 }, 1);
  target.hp = target.maxHp = 100000; target.speed = 0; target.damage = 0;
  run(w, 4);
  assert.ok(target.hp < target.maxHp, 'beyond their reach on foot');
  assert.ok(w.projectileHits.length === 0 || w.projectileHits.every(hit => hit.damage > men[0].damage));
  const toHome = { x: home(w, 0).base.x - tower.x, z: home(w, 0).base.z - tower.z };
  const inner = (u: Unit) => (u.x - tower.x) * toHome.x + (u.z - tower.z) * toHome.z > 0;
  target.hp = 0;
  doAction(w, { type: 'dismount', unit: men[0].id });
  assert.equal(men[0].garrison, undefined);
  assert.ok(inner(men[0]) && bodyFits(men[0], 0.5, w.map, w.structures, w.units));
  damageUnit(w, tower, unitOf(w, 1, 'hero'), 100000);
  for (const u of men.slice(1, 4)) assert.ok(u.hp === u.maxHp && u.garrison === undefined && inner(u) && bodyFits(u, 0.5, w.map, w.structures, w.units));
});

test('a line costs one walk grid, and the decoded World is the server\'s, open and closed ground at the Gate included', t => {
  const { w } = base(), c = centreFor(w, 34);
  walkable(c, w.map, w.structures, w.units);
  const builds = navigationGridBuildCountForTests(w.map);
  const from = performance.now();
  wall(w, { x: c.x - 30, z: c.z - 6 }, { x: c.x + 30, z: c.z + 5 });
  walkable(c, w.map, w.structures, w.units);
  t.diagnostic(`placing a 61 m line and the one rebuild of the walk grid: ${(performance.now() - from).toFixed(1)} ms`);
  assert.equal(navigationGridBuildCountForTests(w.map), builds + 1);

  const encoder = new SnapshotEncoder(), decoder = new SnapshotDecoder();
  encoder.next(w);
  const client = decoder.full(JSON.parse(encoder.full(w)), encoder.seq);
  const same = (label: string) => {
    encoder.next(w);
    const delta = encoder.delta()!;
    const body = JSON.parse(delta);
    assert.ok(decoder.delta(encoder.seq, body.base, body.patch, body.fx), label);
    const fresh = new SnapshotDecoder().full(JSON.parse(encoder.full(w)));
    for (const key of ['units', 'gates', 'players'] as const) assert.deepEqual(client[key], fresh[key], `${label} ${key}`);
    assert.equal(client.gates.length, w.gates.length, label);
    for (const gate of w.gates) {
      const theirs = client.gates.find(g => g.id === gate.id)!;
      for (let x = -6; x <= 6; x += 0.5) for (let z = -3; z <= 3; z += 0.5) {
        const p = { x: gate.x + x, z: gate.z + z }, q = { x: gate.x + x, z: gate.z - z };
        assert.equal(walkable(p, client.map, client.structures, client.units), walkable(p, w.map, w.structures, w.units), `${label} ground ${x},${z}`);
        assert.equal(!!blockingGate(client, p, q), !!blockingGate(w, p, q), `${label} crossing ${x},${z}`);
      }
      assert.ok(Math.abs(theirs.facing - gate.facing) < 0.001);
    }
  };
  const gate = put(w, 'gate', { x: c.x, z: c.z - 0.5 }); same('unfinished');
  finishAll(w); run(w, 0.1); same('finished');
  doAction(w, { type: 'gate', action: 'lock', gate: gate.id }); same('locked');
  doAction(w, { type: 'demolish', id: gate.id }); same('gone');
});

test('a Gate lands where it is pressed: on the wall under the point, never far along it, and carries a wall on from its end', () => {
  const span = (u: Unit) => [u.x - u.footprint!.halfWidth, u.x + u.footprint!.halfWidth].map(x => Math.round(x * 100) / 100);
  const scene = (x: number, z: number) => {
    const { w } = base(), c = centreFor(w, 22);
    const pieces = wall(w, { x: c.x - 16, z: c.z }, { x: c.x, z: c.z });
    finishAll(w);
    const gate = put(w, 'gate', { x: c.x + x, z: c.z + z }, 0);
    return { w, c, pieces, gate };
  };
  // Past the end by more than a wall's snap: by itself, where it was pressed, and the wall is left alone.
  for (const [x, z] of [[4, 0], [3, 8], [-8, 8]]) {
    const { c, pieces, gate } = scene(x, z);
    assert.ok(distance(gate, { x: c.x + x, z: c.z + z }) < 0.01, `alone at ${x},${z}: ${gate.x - c.x}, ${gate.z - c.z}`);
    assert.deepEqual(pieces.map(span), [[c.x - 16, c.x - 8], [c.x - 8, c.x]].map(s => s.map(v => Math.round(v * 100) / 100)));
  }
  // At the end: the wall is carried on.
  for (const x of [0, 1.5]) {
    const { w, c, gate } = scene(x, 1);
    assert.ok(Math.abs(gate.x - (c.x + x)) < 0.01 && Math.abs(gate.z - c.z) < 0.01, `at the end ${x}: ${gate.x - c.x}`);
    const walls = w.units.filter(u => u.kind === 'timberwall' && u.team === 0).map(span);
    assert.ok(Math.abs(Math.max(...walls.map(s => s[1])) - (gate.x - 4)) < 0.02, 'the wall comes up to the Gate');
  }
  // Within the line its middle moves no more than about 3 m.
  for (const x of [-2, -6, -10]) {
    const { c, gate } = scene(x, 1);
    assert.ok(Math.abs(gate.x - (c.x + x)) <= 3.01 && Math.abs(gate.z - c.z) < 0.01, `pressed at ${x}: ${gate.x - c.x}`);
  }
  // A lost Gate is put straight back into its hole, with the walls still up to it, and preview shows the same place.
  const { w } = base(), c = centreFor(w, 22);
  wall(w, { x: c.x - 16, z: c.z }, { x: c.x - 4, z: c.z });
  wall(w, { x: c.x + 4, z: c.z }, { x: c.x + 16, z: c.z });
  finishAll(w);
  for (const x of [0, 1.5, -2.5]) {
    const shown = previewAction(w, 0, { type: 'build', building: 'gate', point: { x: c.x + x, z: c.z }, yaw: 0 })!;
    assert.ok(Math.abs(shown.boxes[0].x - c.x) < 0.01, `pressed ${x} off the middle of the hole: ${shown.boxes[0].x - c.x}`);
  }
  const gate = put(w, 'gate', { x: c.x + 1.5, z: c.z }, 0);
  assert.ok(Math.abs(gate.x - c.x) < 0.01);
});
