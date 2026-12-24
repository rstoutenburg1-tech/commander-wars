import assert from 'node:assert/strict';
import test from 'node:test';
import { beginNavigationTick, bodyFits, connectedOnGround, createWorld, endNavigationTick, freeGroundNear, moveUnit, navigationGridBuildCountForTests, navigationSignature, projectWalkable, route, setProjectionModeForTests, spawn, touchesFootprint, walkable, type Point, type Unit, type World } from '../src/game/core';

// Kingdom mode (ADR 0016): a Unit may carry its own footprint, turned to any angle.

/** A small seeded generator (mulberry32), so a failure names a point that can be replayed. */
function seeded(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

/** A spot of the default Map with nothing within 22 m. */
function openGround(w: World): Point {
  for (let z = -200; z <= 200; z += 5) for (let x = -200; x <= 200; x += 5) if (bodyFits({ x, z }, 22, w.map, w.structures, w.units)) return { x: x + 0.3, z: z + 0.2 };
  throw new Error('no open ground on the default Map');
}
function building(w: World, at: Point, halfWidth: number, halfDepth: number, yaw: number): Unit {
  const unit = spawn(w, 0, 'base', at);
  unit.footprint = { halfWidth, halfDepth, yaw };
  return unit;
}
/** The point `across` along the box's width and `along` its depth from its centre. */
function local(centre: Point, yaw: number, across: number, along: number): Point {
  return { x: centre.x + across * Math.cos(yaw) + along * Math.sin(yaw), z: centre.z - across * Math.sin(yaw) + along * Math.cos(yaw) };
}
const isOpen = (w: World, p: Point) => walkable(p, w.map, w.structures, w.units);
const touches = (w: World, p: Point, r: number) => touchesFootprint(p, r, w.map, w.structures, w.units);
const fits = (w: World, p: Point, r: number) => bodyFits(p, r, w.map, w.structures, w.units);
const connected = (w: World, a: Point, b: Point) => connectedOnGround(a, b, w.map, w.structures, w.units);

test('a 45 degree box 8 m by 2 m is judged by its own sides and corners', () => {
  const w = createWorld(), centre = openGround(w), yaw = Math.PI / 4;
  building(w, centre, 4, 1, yaw);
  const e = 0.01;
  for (const sx of [-1, 0, 1]) for (const sz of [-1, 0, 1]) {
    if (!sx && !sz) continue;
    // On each side (one of sx, sz is 0) and at each corner: just inside, then just outside.
    const inside = local(centre, yaw, sx * (4 - e), sz * (1 - e)), outside = local(centre, yaw, sx * (4 + e), sz * (1 + e));
    assert.equal(isOpen(w, inside), false, `walkable inside ${sx},${sz}`);
    assert.equal(isOpen(w, outside), true, `walkable outside ${sx},${sz}`);
    assert.equal(touches(w, inside, 0), true, `touches inside ${sx},${sz}`);
    assert.equal(touches(w, outside, 0), false, `touches outside ${sx},${sz}`);
    assert.equal(fits(w, local(centre, yaw, sx * (4 + 0.59 * Math.abs(sx)) , sz * (1 + 0.59 * Math.abs(sz))), 0.6), false, `0.6 m body too near ${sx},${sz}`);
    assert.equal(fits(w, local(centre, yaw, sx * (4 + 0.61 * Math.abs(sx)), sz * (1 + 0.61 * Math.abs(sz))), 0.6), true, `0.6 m body clear of ${sx},${sz}`);
  }
});

test('at any angle the grid and the body test agree with the box itself', () => {
  const w = createWorld(), centre = openGround(w), random = seeded(5);
  const unit = building(w, centre, 4, 0.6, 1);
  for (const yaw of [0.1, Math.PI / 4, 1.2, Math.PI / 2, 2.5, Math.PI, -0.8]) {
    unit.footprint = { halfWidth: 4, halfDepth: 0.6, yaw };
    for (let i = 0; i < 1500; i++) {
      const across = (random() * 2 - 1) * 7, along = (random() * 2 - 1) * 4, p = local(centre, yaw, across, along);
      const within = (r: number) => Math.abs(across) <= 4 + r && Math.abs(along) <= 0.6 + r;
      assert.equal(isOpen(w, p), !within(0), `walkable at yaw ${yaw}, ${across},${along}`);
      for (const r of [0.5, 1, 1.8]) assert.equal(fits(w, p, r), !within(r), `bodyFits ${r} at yaw ${yaw}, ${across},${along}`);
    }
  }
});

test('a route goes round a turned box and a body walking it stays off the box', () => {
  for (const yaw of [Math.PI / 4, 1.1, -0.6]) {
    const w = createWorld(), centre = openGround(w);
    building(w, centre, 8, 1, yaw);
    const from = local(centre, yaw, 0.5, -6), to = local(centre, yaw, -0.5, 6);
    const points = route(from, to, w.map, w.structures, w.units);
    assert.ok(points.length > 1, 'the way is not straight');
    const walker = { ...from, kind: 'footman' };
    let steps = 0;
    for (const point of points) while (Math.hypot(point.x - walker.x, point.z - walker.z) > 0.05) {
      const gap = Math.hypot(point.x - walker.x, point.z - walker.z), step = Math.min(1, 0.25 / gap);
      moveUnit(w, walker, { x: walker.x + (point.x - walker.x) * step, z: walker.z + (point.z - walker.z) * step });
      assert.ok(fits(w, walker, 0.5), `body on the box at ${walker.x},${walker.z} (yaw ${yaw})`);
      // A waypoint hard by a corner is passed within a metre, as a walking unit drops it.
      if (point !== points.at(-1) && gap < 1) break;
      assert.ok(++steps < 600, `stuck at ${walker.x},${walker.z} (yaw ${yaw})`);
    }
    assert.ok(Math.hypot(to.x - walker.x, to.z - walker.z) < 0.1, 'arrived');
  }
});

test('a closed ring of turned pieces shuts its inside off, and a missing piece opens it', () => {
  const w = createWorld(), centre = openGround(w), count = 12, radius = 10;
  const pieces = Array.from({ length: count }, (_, i) => {
    const angle = i / count * Math.PI * 2 + 0.1;
    return building(w, { x: centre.x + radius * Math.sin(angle), z: centre.z + radius * Math.cos(angle) }, radius * Math.tan(Math.PI / count) + 0.3, 0.6, angle);
  });
  const outside = { x: centre.x + 18, z: centre.z };
  assert.equal(connected(w, centre, outside), false);
  for (const gone of [0, 4]) {
    pieces[gone].hp = 0;
    assert.equal(connected(w, centre, outside), true, `piece ${gone} removed`);
    pieces[gone].hp = pieces[gone].maxHp;
    assert.equal(connected(w, centre, outside), false);
  }
});

test('yaw 0 answers exactly as the same box from a definition', () => {
  const plain = createWorld(), own = createWorld(), centre = openGround(plain);
  spawn(plain, 0, 'base', centre);
  building(own, centre, 12, 12.6, 0); // the Keep definition's footprint
  assert.equal(navigationSignature(own.map, own.structures, own.units), navigationSignature(plain.map, plain.structures, plain.units));
  const random = seeded(9), near = () => ({ x: centre.x + (random() * 2 - 1) * 20, z: centre.z + (random() * 2 - 1) * 20 });
  for (let i = 0; i < 3000; i++) {
    const p = near();
    assert.equal(isOpen(own, p), isOpen(plain, p));
    assert.equal(touches(own, p, 0.5), touches(plain, p, 0.5));
    assert.equal(fits(own, p, 1), fits(plain, p, 1));
    assert.deepEqual(projectWalkable(p, own.map, own.structures, own.units), projectWalkable(p, plain.map, plain.structures, plain.units));
  }
  for (let i = 0; i < 20; i++) {
    const a = near(), b = near();
    assert.deepEqual(route(a, b, own.map, own.structures, own.units), route(a, b, plain.map, plain.structures, plain.units));
  }
});

test('the fast and reference projections agree with turned boxes on the Map', t => {
  t.after(() => setProjectionModeForTests('fast'));
  const w = createWorld(), centre = openGround(w), random = seeded(17);
  for (let i = 0; i < 12; i++) building(w, { x: centre.x + (random() * 2 - 1) * 15, z: centre.z + (random() * 2 - 1) * 15 }, 1 + random() * 4, 0.5 + random() * 2, random() * Math.PI * 2);
  setProjectionModeForTests('both');
  for (let i = 0; i < 600; i++) {
    const p = { x: centre.x + (random() * 2 - 1) * 22, z: centre.z + (random() * 2 - 1) * 22 }, from = i % 4 === 0 ? centre : undefined;
    const projected = projectWalkable(p, w.map, w.structures, w.units, from);
    assert.equal(touches(w, projected, 0), false, `projected into a box from ${p.x},${p.z}`);
    freeGroundNear(w, p, i % 2 ? 0.5 : 1, from);
  }
});

test('30 pieces added at once cost one grid build', () => {
  const w = createWorld(), centre = openGround(w);
  isOpen(w, centre);
  const before = navigationGridBuildCountForTests(w.map);
  for (let i = 0; i < 30; i++) building(w, { x: centre.x - 15 + i % 10 * 3, z: centre.z + Math.floor(i / 10) * 4 }, 1.4, 0.5, 0.2 + i * 0.1);
  beginNavigationTick(w.map, w.structures, w.units);
  try {
    isOpen(w, centre);
    route(centre, { x: centre.x, z: centre.z + 15 }, w.map, w.structures, w.units);
  } finally { endNavigationTick(w.structures); }
  assert.equal(navigationGridBuildCountForTests(w.map), before + 1);
});
