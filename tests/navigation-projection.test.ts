import assert from 'node:assert/strict';
import test from 'node:test';
import { statsFor } from '../src/game/units';
import { createWorld, defaultSettings, slotGround, step, freeGroundNear, projectWalkable, setProjectionModeForTests, type Point, type World } from '../src/game/core';
import { importAuthoredMap, MAPS, registerAuthoredMap, type Obstacle } from '../src/game/maps';

// #220: the projection that moves a formation slot out of a wall or rock was made faster; its answer must stay the one it always gave.
// The reference is kept in navigation.ts; each point is projected both ways and the results compared bit for bit.

/** A small seeded generator (mulberry32), so a failure names a point that can be replayed. */
function seeded(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

const rocks: Obstacle[] = [
  { id: 'wall', shape: 'box', x: 0, z: 0, hx: 0.3, hz: 15 }, { id: 'rock-a', shape: 'box', x: -6, z: 8, hx: 3, hz: 2 },
  { id: 'rock-b', shape: 'box', x: 5, z: -9, hx: 2, hz: 4 }, { id: 'rock-c', shape: 'box', x: 6, z: 7, hx: 2, hz: 2 },
];
const same = (a: Point | undefined, b: Point | undefined) => a === undefined ? b === undefined : b !== undefined && Object.is(a.x, b.x) && Object.is(a.z, b.z);

function compare(w: World, name: string, count: number, seed: number) {
  const random = seeded(seed), half = Math.max(w.map.size?.half ?? 0, w.map.arena.half + Math.abs(w.map.arena.x), 60);
  const anchors: Point[] = w.units.filter(u => u.hp > 0).map(u => ({ x: u.x, z: u.z }));
  for (let i = 0; i < count; i++) {
    // A third of the points lie anywhere on and just off the Map (its edges, water, rock, cliffs), the rest within a few metres of a unit or a built footprint.
    const near = i % 3 !== 0 && anchors.length > 0, centre = near ? anchors[Math.floor(random() * anchors.length)] : { x: 0, z: 0 }, reach = near ? 8 : half + 25;
    const p = { x: centre.x + (random() * 2 - 1) * reach, z: centre.z + (random() * 2 - 1) * reach }, radius = i % 2 ? 0.5 : 1, from = i % 5 === 0 ? anchors[i % anchors.length] : undefined;
    setProjectionModeForTests('reference');
    const projected = projectWalkable(p, w.map, w.structures, w.units, from), free = freeGroundNear(w, p, radius, from);
    setProjectionModeForTests('fast');
    const fastProjected = projectWalkable(p, w.map, w.structures, w.units, from), fastFree = freeGroundNear(w, p, radius, from);
    assert.ok(same(projected, fastProjected), `${name}: projectWalkable differs at ${p.x},${p.z} (seed ${seed}, point ${i}): ${JSON.stringify(fastProjected)} against ${JSON.stringify(projected)}`);
    assert.ok(same(free, fastFree), `${name}: freeGroundNear differs at ${p.x},${p.z} (seed ${seed}, point ${i})`);
  }
}

test('the fast slot projection gives bit-identical points to the reference on the default Map with walls and rock, including points in and off the Map', t => {
  t.after(() => setProjectionModeForTests('fast'));
  for (const seed of [1, 2, 3]) compare(createWorld(undefined, { obstacles: { version: 1, map: 'default', obstacles: rocks } }), 'default+rocks', 1500, seed);
  compare(createWorld(), 'default', 1500, 4);
  // Mid-match, with Structures built, Gates, towers and troops standing about.
  const played = createWorld();
  for (let i = 0; i < 2400; i++) step(played, 0.05);
  compare(played, 'default, 2 minutes in', 1500, 5);
});

test('the same on every other registered Map, authored or coded, and in "both" mode the fast one throws on any difference', t => {
  t.after(() => setProjectionModeForTests('fast'));
  for (const name of Object.keys(MAPS)) {
    const settings = defaultSettings(); settings.map = name;
    const w = createWorld(settings);
    compare(w, name, 600, 7);
  }
  setProjectionModeForTests('both');
  const w = createWorld(undefined, { obstacles: { version: 1, map: 'default', obstacles: rocks } });
  const random = seeded(11);
  for (let i = 0; i < 800; i++) projectWalkable({ x: (random() * 2 - 1) * 80, z: (random() * 2 - 1) * 80 }, w.map, w.structures, w.units);
});

/** The server-maps fixture's flat authored Map, with a water channel and a raised block cut into the ground so there is rock, water and an edge to project from. */
function authoredWithWater(name: string) {
  const HALF = 312.5, CELL = 2.5, STRIDE = Math.ceil(HALF * 2 / CELL) + 1, source = JSON.parse(JSON.stringify(MAPS.default));
  const heights = new Array<number>(STRIDE * STRIDE).fill(0), water = new Array<number | null>(STRIDE * STRIDE).fill(null);
  for (let z = 0; z < STRIDE; z++) for (let x = 0; x < STRIDE; x++) {
    const wx = x * CELL - HALF, wz = z * CELL - HALF;
    if (Math.abs(wz - 40) < 12 && Math.abs(wx) < 150) { heights[z * STRIDE + x] = -6; water[z * STRIDE + x] = 0; }
    if (Math.abs(wx + 60) < 10 && Math.abs(wz + 60) < 10) heights[z * STRIDE + x] = 14;
  }
  return { formatVersion: 2, source: 'authored', name, map: { size: { half: HALF }, boss: source.boss, merchant: source.merchant, gates: source.gates.map((gate: object) => ({ ...gate, lineWidth: 60 })), territories: source.territories, terrain: { cell: CELL, heights, waterSurface: water, fords: [], bridges: [] } } };
}
test('the same on an authored Map with a water channel, a raised block and the edge of the Map', t => {
  t.after(() => setProjectionModeForTests('fast'));
  const result = importAuthoredMap(authoredWithWater('projection-test'));
  if (!result.map) { t.diagnostic(`authored fixture refused: ${JSON.stringify(result.refusals)}`); assert.fail('the authored fixture Map was refused'); return; }
  const remove = registerAuthoredMap('projection-test', result.map);
  t.after(remove);
  const settings = defaultSettings(); settings.map = 'projection-test';
  const w = createWorld(settings);
  compare(w, 'authored', 1200, 21);
});

test('slotGround remembers its answer without changing it: the first and the repeated answers equal the search, and a change of the ground starts a new answer', t => {
  t.after(() => setProjectionModeForTests('fast'));
  const w = createWorld(undefined, { obstacles: { version: 1, map: 'default', obstacles: rocks } });
  for (let i = 0; i < 1200; i++) step(w, 0.05);
  const random = seeded(31), troops = w.units.filter(u => u.hp > 0 && statsFor(w, u.kind).radius > 0);
  const search = (p: Point, u: (typeof troops)[number]) => { const r = statsFor(w, u.kind).radius; return freeGroundNear(w, p, r, u, r) ?? projectWalkable(p, w.map, w.structures, w.units, u); };
  const ask = (rounds: number) => {
    for (let i = 0; i < rounds; i++) {
      const u = troops[Math.floor(random() * troops.length)], p = { x: u.x + (random() * 2 - 1) * 12, z: u.z + (random() * 2 - 1) * 12 };
      const at = slotGround(w, p, u), again = slotGround(w, p, u), direct = search(p, u);
      assert.ok(same(at, again) && (same(at, direct) || same(at, p)), `slotGround differs from the search at ${p.x},${p.z}`);
    }
  };
  ask(1500);
  // New ground: a rock appears across the field. The remembered answers of the old ground must not be used.
  w.map.obstacles = [...w.map.obstacles, [{ x: -3, z: -3 }, { x: 3, z: -3 }, { x: 3, z: 3 }, { x: -3, z: 3 }]];
  ask(1500);
});

test('the ring-only nearest walkable cell (#220b) equals the reference: in "both" mode a played match, with paths and slot projections, never throws', t => {
  t.after(() => setProjectionModeForTests('fast'));
  setProjectionModeForTests('both');
  const w = createWorld(undefined, { obstacles: { version: 1, map: 'default', obstacles: rocks } });
  for (let i = 0; i < 1200; i++) step(w, 0.05);
  const random = seeded(41);
  // Points far out in rock, water and off the Map, where the search must walk many rings, and near the edge of the grid.
  for (let i = 0; i < 400; i++) projectWalkable({ x: (random() * 2 - 1) * 400, z: (random() * 2 - 1) * 400 }, w.map, w.structures, w.units);
});
