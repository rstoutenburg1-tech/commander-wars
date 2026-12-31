import assert from 'node:assert/strict';
import test from 'node:test';
import { BALANCES } from '../src/game/balance';
import { cloneMap, MAPS, mapGate, terrainGrid, terrainHeightAt, terrainKindAt, validateMap, type MapDefinition, type TerrainKind } from '../src/game/maps';
import { createWorld, defaultSettings, routeOnMap, spawn, walkableOnMap, type Point } from '../src/game/core';
import { STRUCTURES } from '../src/game/structures';
import { refreshStats, unitDefinition, type Kind } from '../src/game/units';

const SCALE = 2.5;
const map = MAPS.default;
const rotate = (p: Point): Point => ({ x: -p.z, z: p.x });
const same = (a: Point, b: Point) => Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.z - b.z) < 1e-6;

test('the default Map is 625 m across and every layout number is the original scaled by 2.5', () => {
  assert.equal(map.size.half, 125 * SCALE);
  assert.deepEqual(map.arena, { x: 0, z: 0, half: 50 * SCALE });
  assert.deepEqual(map.boss, { x: 0, z: 0, radius: 20 * SCALE });
  assert.deepEqual(map.merchant, { x: -34 * SCALE, z: -12 * SCALE, radius: 10 * SCALE });
  for (const lane of map.lanes) {
    assert.equal(lane.width, 24 * SCALE);
    assert.equal(Math.abs(lane.from.x), 96 * SCALE); assert.equal(Math.abs(lane.from.z), 96 * SCALE);
    assert.deepEqual(lane.to, { x: 0, z: 0 });
  }
  for (const gate of map.gates) { assert.ok(Math.abs(Math.abs(gate.x) - 61.44 * SCALE) < 1e-9); assert.ok(Math.abs(Math.abs(gate.z) - 61.44 * SCALE) < 1e-9); }
  for (const territory of map.territories) assert.equal(territory.base.half, 26 * SCALE);
  // Soldier-to-soldier spacing in spawn rows is not scaled.
  const first = map.territories[0];
  assert.ok(Math.abs(first.productionSpawns[1].x - first.productionSpawns[0].x - 1.8) < 1e-9);
  assert.ok(Math.abs(first.startingTroops[1].x - first.startingTroops[0].x - 1.7) < 1e-9);
  // Each base holds its Keep, Barracks and Workshop with room to move: every footprint sits inside the base and clear of the others. The gold mine, quarry and lumber camp stand outside it (map-fortifications.test.ts).
  for (const territory of map.territories) {
    const boxes = [{ ...territory.base, ...unitDefinition('base').footprint! }, ...territory.structures.filter(site => site.structure === 'barracks' || site.structure === 'crafting').map(site => ({ x: site.x, z: site.z, ...STRUCTURES[site.structure].footprint }))];
    for (const box of boxes) {
      assert.ok(Math.abs(box.x - territory.base.x) + box.halfWidth <= territory.base.half && Math.abs(box.z - territory.base.z) + box.halfDepth <= territory.base.half, 'footprint inside base');
    }
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const gapX = Math.abs(boxes[i].x - boxes[j].x) - boxes[i].halfWidth - boxes[j].halfWidth, gapZ = Math.abs(boxes[i].z - boxes[j].z) - boxes[i].halfDepth - boxes[j].halfDepth;
      assert.ok(Math.max(gapX, gapZ) >= 5, `Structures ${i} and ${j} of Territory ${territory.site} are at least 5 m apart`);
    }
  }
});

test('the default Map passes Map validation and has symmetric layout for all four Teams', () => {
  assert.deepEqual(validateMap(map), []);
  const [t0, t1, t2, t3] = map.territories;
  // Teams 1, 2, 3 are team 0 turned by 90, 180 and 270 degrees (bases, lanes, gates).
  let base = t0.base as Point, gate = mapGate(map, 0) as Point;
  for (const team of [1, 2, 3]) {
    base = rotate(base); gate = rotate(gate);
    assert.ok(same(map.territories[team].base, base), `base ${team}`);
    assert.ok(same(mapGate(map, team), gate), `gate ${team}`);
    assert.ok(same(map.lanes[team].from, base), `lane ${team}`);
    assert.equal(map.territories[team].base.half, t0.base.half);
  }
  // Structure Sites mirror across the axes: team 1 is team 0 mirrored in z, team 3 in x, team 2 both.
  const mirrored = (from: typeof t0, to: typeof t0, mx: number, mz: number) => from.structures.forEach((site, i) => {
    assert.equal(to.structures[i].structure, site.structure);
    assert.ok(same(to.structures[i], { x: site.x * mx, z: site.z * mz }), `${site.structure} of Territory ${to.site}`);
  });
  mirrored(t0, t1, 1, -1); mirrored(t0, t3, -1, 1); mirrored(t0, t2, -1, -1);
});

test('Terrain has the symmetry of the square: rotations everywhere, diagonal mirrors wherever the Map is playable', () => {
  const grid = terrainGrid(map)!, n = grid.columns, heights = map.terrain!.heights!, s = n + 1;
  assert.equal(heights.length, s * s);
  // The far reaches of the feeder streams (beyond 150 m on an axis) meander with rotational symmetry alone; they lie outside every lane, base and arena.
  const playable = (c: number, r: number, offset: number) => { const x = Math.abs(grid.min + (c + offset) * grid.cell), z = Math.abs(grid.min + (r + offset) * grid.cell); return !(Math.max(x, z) > 150 && Math.min(x, z) < 60); };
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const kind = grid.kinds[r * n + c];
    // A quarter turn: (x, z) -> (-z, x) takes cell (c, r) to (n - 1 - r, c).
    assert.equal(grid.kinds[c * n + (n - 1 - r)], kind, `quarter turn of cell ${c},${r}`);
    if (!playable(c, r, 0.5)) continue;
    assert.equal(grid.kinds[c * n + r], kind, `diagonal mirror of cell ${c},${r}`);
    assert.equal(grid.kinds[(n - 1 - r) * n + c], kind, `z mirror of cell ${c},${r}`);
    assert.equal(grid.kinds[r * n + (n - 1 - c)], kind, `x mirror of cell ${c},${r}`);
  }
  for (let r = 0; r < s; r++) for (let c = 0; c < s; c++) {
    const h = heights[r * s + c];
    assert.equal(heights[c * s + (s - 1 - r)], h, `quarter turn of sample ${c},${r}`);
    if (!playable(c, r, 0)) continue;
    assert.equal(heights[c * s + r], h);
    assert.equal(heights[(s - 1 - r) * s + c], h);
    assert.equal(heights[r * s + (s - 1 - c)], h);
  }
});

test('the default Map has hills up to about 14 m, gentle on walkable ground, a river, fords and cliffs', () => {
  const grid = terrainGrid(map)!, heights = map.terrain!.heights!, s = grid.columns + 1;
  const counts: Record<TerrainKind, number> = { open: 0, cliff: 0, deepWater: 0, ford: 0, bridge: 0 };
  const kinds: TerrainKind[] = ['open', 'cliff', 'deepWater', 'ford', 'bridge'];
  for (const code of grid.kinds) counts[kinds[code]]++;
  for (const kind of ['cliff', 'deepWater', 'ford'] as const) assert.ok(counts[kind] > 100, `${kind} cells: ${counts[kind]}`);
  assert.equal(counts.bridge, 0, 'the default Map has no bridge cells (#141)');
  const peak = Math.max(...heights);
  assert.ok(peak >= 10 && peak <= 15, `highest hill ${peak} m`);
  // Where soldiers walk, the ground never climbs more than about 8 degrees between samples.
  let steepest = 0;
  for (let j = 0; j < grid.columns; j++) for (let i = 0; i < grid.columns; i++) {
    const p = { x: grid.min + (i + 0.5) * grid.cell, z: grid.min + (j + 0.5) * grid.cell };
    if (!walkableOnMap(p, map)) continue;
    const h = heights[j * s + i];
    steepest = Math.max(steepest, Math.abs(heights[j * s + i + 1] - h) / grid.cell, Math.abs(heights[(j + 1) * s + i] - h) / grid.cell);
  }
  assert.ok(steepest <= 0.15, `steepest walkable slope ${steepest.toFixed(3)}`);
  assert.equal(terrainHeightAt(map, 0, 0), heights[(s - 1) / 2 * s + (s - 1) / 2]);
});

test('every base must cross the river by a ford or bridge to reach the arena or a neighbour, and cliffs cut nothing off', () => {
  const bridges = new Set<TerrainKind>(['ford', 'bridge']);
  const crossesWater = (from: Point, to: Point) => {
    const points = routeOnMap(from, to, map);
    let at = from, crossed = false, wet = false;
    for (const next of points) {
      const steps = Math.ceil(Math.hypot(next.x - at.x, next.z - at.z));
      for (let i = 0; i <= steps; i++) {
        const kind = terrainKindAt(map, at.x + (next.x - at.x) * i / Math.max(1, steps), at.z + (next.z - at.z) * i / Math.max(1, steps));
        if (bridges.has(kind)) crossed = true;
        if (kind === 'deepWater') wet = true;
      }
      at = next;
    }
    return { crossed, wet };
  };
  for (const territory of map.territories) {
    const toArena = crossesWater(territory.base, map.arena);
    assert.ok(toArena.crossed, `Territory ${territory.site} reaches the arena over a ford or bridge`);
    assert.equal(toArena.wet, false, 'routes never wade through deep water');
    for (const other of map.territories) if (other !== territory) assert.ok(crossesWater(territory.base, other.base).crossed, `Territory ${territory.site} reaches ${other.site} over a crossing`);
  }
  // Without the crossings the river separates every base from the arena.
  const walled = cloneMap(map);
  walled.terrain = { ...walled.terrain!, fords: [], bridges: [] };
  const problems = validateMap(walled);
  const unreachable = problems.filter(problem => problem.includes('cannot reach'));
  assert.ok(unreachable.length > 0 && unreachable.every(problem => problem.includes('blocked by Terrain')), problems.join('; '));
  assert.ok(problems.some(problem => problem.includes('meets deep water')), 'the water rule names the lanes that lost their crossing');
  // Cliffs narrow every lane between its crossing and its Gate, yet the road stays at least 30 m wide there.
  for (const lane of map.lanes) {
    const length = Math.hypot(lane.from.x, lane.from.z), ux = -lane.from.x / length, uz = -lane.from.z / length, nx = -uz, nz = ux;
    const at = (u: number, v: number) => ({ x: lane.from.x + ux * (length - u) + nx * v, z: lane.from.z + uz * (length - u) + nz * v });
    for (const u of [172, 182]) {
      let open = 0;
      for (let v = -lane.width / 2; v <= lane.width / 2; v += 0.5) if (walkableOnMap(at(u, v), map)) open += 0.5;
      assert.ok(open >= 30 && open < lane.width - 8, `lane ${lane.territory} is ${open} m wide at ${u} m from the centre`);
    }
  }
});

test('Balance restates sizes in metres: weapon ranges stay, foot troops and the hero walk at one speed, knights ride faster, Keep and gate are life size', () => {
  const { stats } = BALANCES.default;
  assert.deepEqual({ hero: stats.hero.range, footman: stats.footman.range, archer: stats.archer.range, musketeer: stats.musketeer.range, knight: stats.knight.range, boss: stats.boss.range },
    { hero: 7, footman: 1.8, archer: 9, musketeer: 13, knight: 2.2, boss: 3.4 });
  // The owner, 2026-12-26 (#234), for Classic and Kingdom: one speed for everybody on foot, the hero without gear too, and knights 5 m/s. Nothing else changed its speed.
  const speeds = Object.fromEntries(Object.entries(stats).filter(([, s]) => s.speed > 0).map(([kind, s]) => [kind, s.speed]));
  // The Branch kinds of Kingdom (ADR 0018): the six on foot walk at the one speed; the Lancer rides slower than a knight and the Hussar faster.
  assert.deepEqual(speeds, { hero: 3.5, footman: 3.5, archer: 3.5, musketeer: 3.5, knight: 5, boss: 2, ram: 1.5, catapult: 1.3, builder: 2.6, cart: 3.4, caravan: 2.72,
    pikeman: 3.5, swordsman: 3.5, longbowman: 3.5, crossbowman: 3.5, sharpshooter: 3.5, grenadier: 3.5, lancer: 4.4, hussar: 6.5 });
  assert.deepEqual({ hero: stats.hero.radius, footman: stats.footman.radius, boss: stats.boss.radius }, { hero: 1, footman: 0.6, boss: 2.5 });
  assert.ok(stats.base.radius >= 10 && stats.base.radius <= 12, `Keep radius ${stats.base.radius}`);
  assert.ok(stats.gate.radius >= 4.5 && stats.gate.radius <= 5.5, `gate radius ${stats.gate.radius}`);
  // The Keep reaches as far beyond its edge as before (15 from a centre with radius 4).
  assert.equal(stats.base.range - stats.base.radius, 15 - 4);
  // Melee troops can still touch the Keep from its footprint edge, as before (footprint 5 and 5.6 around radius 4).
  const keep = unitDefinition('base').footprint!;
  assert.equal(+(keep.halfWidth - stats.base.radius).toFixed(6), 1);
  assert.equal(+(keep.halfDepth - stats.base.radius).toFixed(6), 1.6);
});

test('in Classic and in Kingdom everybody on foot walks at 3.5 m/s and a knight rides at 5, and boots add to the hero on top', () => {
  for (const mode of ['classic', 'kingdom'] as const) {
    const w = createWorld({ ...defaultSettings(), mode }), speed = (kind: Kind) => spawn(w, 0, kind, { x: 60, z: 60 }).speed;
    assert.deepEqual((['footman', 'archer', 'musketeer', 'knight'] as const).map(speed), [3.5, 3.5, 3.5, 5], mode);
    const hero = w.units.find(u => u.team === 0 && u.kind === 'hero')!;
    assert.equal(hero.speed, 3.5, mode);
    w.players[0].items.boots = true; w.players[0].equipment.boots = 'boots'; refreshStats(w, 0);
    assert.equal(hero.speed, 3.5 * (1 + w.balance.items.boots.bonuses!.speed!), mode);
  }
});

test('Structure footprints are life size: 2.5 times the original', () => {
  const original = { barracks: [3.75, 4], crafting: [3.5, 3.5], goldmine: [4, 4.75], forest: [3.5, 3.5], quarry: [2.75, 3.1] } as const;
  for (const [id, [halfWidth, halfDepth]] of Object.entries(original)) {
    assert.deepEqual(STRUCTURES[id as keyof typeof STRUCTURES].footprint, { halfWidth: halfWidth * SCALE, halfDepth: halfDepth * SCALE }, id);
  }
});

test('starting Structures, spawns and gates all stand on walkable ground', () => {
  const world = createWorld();
  for (const unit of world.units) assert.ok(walkableOnMap(unit, world.map) || unit.kind === 'base' || unit.kind === 'gate', `${unit.kind} of team ${unit.team} at ${unit.x},${unit.z}`);
  assert.equal(terrainKindAt(world.map as MapDefinition, map.boss.x, map.boss.z), 'open');
});
