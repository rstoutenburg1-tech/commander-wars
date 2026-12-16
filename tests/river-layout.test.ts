import assert from 'node:assert/strict';
import test from 'node:test';
import { exportMap, routeOnMap, type Point } from '../src/game/core';
import { cloneMap, MAPS, MIN_CROSSING_WIDTH, registerMap, terrainGrid, terrainKindAt, validateMap, WATER_CLEARANCE, type MapDefinition, type MapTerrain } from '../src/game/maps';

// The default Map's river system (#120): water is a mid-map feature, lanes cross it at fords and bridges.
const map = MAPS.default;
const pathLength = (points: Point[], from: Point) => points.reduce((sum, p, i) => sum + Math.hypot(p.x - (i ? points[i - 1].x : from.x), p.z - (i ? points[i - 1].z : from.z)), 0);
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
function distanceToSegment(p: Point, a: Point, b: Point) {
  const dx = b.x - a.x, dz = b.z - a.z, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t);
}
/** A Map with its own Terrain, no fortifications (so only the water rules and reachability are in play). */
const withTerrain = (terrain: MapTerrain) => { const copy = cloneMap(map); copy.terrain = terrain; copy.fortifications = undefined; return copy; };
const rect = (x0: number, z0: number, x1: number, z1: number) => ({ polygon: [{ x: x0, z: z0 }, { x: x1, z: z0 }, { x: x1, z: z1 }, { x: x0, z: z1 }] });
// Lane 3 runs along x = z; a band across it 170 m from the centre, 8 m thick and wider than the lane, is clear of the Gate (217 m).
const lane3 = (u: number, v: number) => ({ x: (u + v) / Math.SQRT2, z: (u - v) / Math.SQRT2 });
const BAND = { polygon: [lane3(166, -50), lane3(166, 50), lane3(174, 50), lane3(174, -50)] };
const FORD = (width: number) => ({ path: [{ x: 127.3, z: 127.3 }, { x: 113.1, z: 113.1 }], width });
const problemsOf = (terrain: MapTerrain) => validateMap(withTerrain(terrain)).join('\n');

test('the default Map passes validation and lists its river reaches and crossings', () => {
  assert.deepEqual(validateMap(map), []);
  const terrain = map.terrain!;
  assert.equal(terrain.rivers!.length, 8, 'two feeders in, two out and four branches round the hill');
  for (const river of terrain.rivers!) assert.ok(river.points.length > 10 && river.points.every(p => p.width >= 8 && p.width <= 25), river.name);
  assert.equal(terrain.crossings!.length, 4, 'one ford on each of the four lanes');
  assert.deepEqual(terrain.bridges, [], 'the default Map has no bridges (#141)');
  assert.equal(terrain.crossings!.some(c => c.kind === 'bridge'), false);
});

test('no water touches a base or an outer Gate: it stays well clear of every wall and Gate', () => {
  const grid = terrainGrid(map)!, targets: Point[][] = [];
  for (const gate of map.gates) targets.push([gate, gate]);
  for (const fortification of map.fortifications!) targets.push(fortification.baseWall, ...fortification.gateWall);
  let nearest = Infinity;
  for (let row = 0; row < grid.rows; row++) for (let column = 0; column < grid.columns; column++) {
    if (![2, 3, 4].includes(grid.kinds[row * grid.columns + column])) continue;
    const p = { x: grid.min + (column + 0.5) * grid.cell, z: grid.min + (row + 0.5) * grid.cell };
    for (const line of targets) for (let i = 0; i + 1 < line.length; i++) nearest = Math.min(nearest, distanceToSegment(p, line[i], line[i + 1]));
    for (const territory of map.territories) assert.ok(Math.max(Math.abs(p.x - territory.base.x), Math.abs(p.z - territory.base.z)) > territory.base.half, 'water inside a base');
  }
  assert.ok(nearest >= WATER_CLEARANCE + 20, `nearest water is ${nearest.toFixed(1)} m from a wall or Gate`);
});

test('every lane meets the water once and crosses it by one ford, at least at least 8 m wide and square to the bank', () => {
  const terrain = map.terrain!, rivers = terrain.rivers!;
  for (const lane of map.lanes) {
    const spans = terrain.crossings!.filter(c => c.territory === lane.territory);
    assert.deepEqual(spans.map(c => c.kind).sort(), ['ford']);
    for (const span of spans) {
      assert.ok(span.width >= MIN_CROSSING_WIDTH, `${span.kind} is ${span.width} m wide`);
      const middle = { x: (span.start.x + span.end.x) / 2, z: (span.start.z + span.end.z) / 2 };
      assert.equal(terrainKindAt(map, middle.x, middle.z), span.kind);
      // Square to the bank: the span runs across the nearest river reach.
      let nearest = Infinity, tangent = { x: 1, z: 0 };
      for (const river of rivers) for (let i = 0; i + 1 < river.points.length; i++) {
        const a = river.points[i], b = river.points[i + 1], d = distanceToSegment(middle, a, b);
        if (d < nearest) { nearest = d; tangent = { x: b.x - a.x, z: b.z - a.z }; }
      }
      const dir = { x: span.end.x - span.start.x, z: span.end.z - span.start.z }, along = Math.abs(dir.x * tangent.x + dir.z * tangent.z) / Math.hypot(dir.x, dir.z) / Math.hypot(tangent.x, tangent.z);
      assert.ok(along < Math.sin(6 * Math.PI / 180), `${span.kind} of Territory ${lane.territory} is ${(Math.asin(along) * 180 / Math.PI).toFixed(1)} degrees off square to the river`);
      assert.ok(distance(span.start, span.end) > 15, 'the span reaches both banks');
    }
  }
  // The four lanes are exact turns of one another.
  const turn = (p: Point) => ({ x: -p.z, z: p.x });
  for (const [from, to] of [[3, 0], [0, 1], [1, 2]]) {
    const a = terrain.crossings!.filter(c => c.territory === from), b = terrain.crossings!.filter(c => c.territory === to);
    assert.deepEqual(a.map(c => ({ ...c, start: turn(c.start), end: turn(c.end), territory: to })), b);
  }
});

test('all four corners are fair: path distance to the centre and to each neighbour is equal for every base', () => {
  const centre = map.arena, lengths = (from: Point, to: Point) => pathLength(routeOnMap(from, to, map), from);
  const toCentre = map.territories.map(t => lengths(t.base, centre));
  // Territories 0..3 sit at the corners (-,+), (-,-), (+,-), (+,+): consecutive ones are neighbours, i and i+2 are opposite.
  const toNeighbour = map.territories.map((t, i) => lengths(t.base, map.territories[(i + 1) % 4].base));
  const toOpposite = map.territories.slice(0, 2).map((t, i) => lengths(t.base, map.territories[i + 2].base));
  const spread = (values: number[]) => Math.max(...values) - Math.min(...values);
  assert.ok(spread(toCentre) <= 2, `base to centre ${toCentre.map(v => v.toFixed(1)).join(', ')}`);
  assert.ok(spread(toNeighbour) <= 0.015 * Math.max(...toNeighbour), `base to neighbour ${toNeighbour.map(v => v.toFixed(1)).join(', ')}`);
  assert.ok(spread(toOpposite) <= 0.015 * Math.max(...toOpposite), `base to opposite base ${toOpposite.map(v => v.toFixed(1)).join(', ')}`);
  // Every route to a neighbour passes through that base's own crossing then the neighbour's: both banks, so a ford or bridge on each.
  for (const t of map.territories) {
    const route = routeOnMap(t.base, map.territories[(t.site + 1) % 4].base, map);
    let wet = 0, crossed = new Set<string>();
    for (let i = 0; i + 1 < route.length; i++) for (let k = 0; k <= 40; k++) {
      const p = { x: route[i].x + (route[i + 1].x - route[i].x) * k / 40, z: route[i].z + (route[i + 1].z - route[i].z) * k / 40 };
      const kind = terrainKindAt(map, p.x, p.z);
      if (kind === 'deepWater') wet++;
      if (kind === 'ford' || kind === 'bridge') crossed.add(`${Math.round(p.x / 60)},${Math.round(p.z / 60)}`);
    }
    assert.equal(wet, 0, 'a route never wades deep water');
    assert.ok(crossed.size >= 2, `Territory ${t.site} to its neighbour crosses at both lanes`);
  }
});

test('a Map with water near a Gate, or inside a base, is rejected with the distance', () => {
  const near = problemsOf({ cell: 2.5, deepWater: [rect(147, 147, 151, 151)], fords: [{ path: [{ x: 149, z: 149 }, { x: 149, z: 149 }], width: 80 }] });
  assert.match(near, new RegExp(`from the Gate of Territory 3; no water may lie within ${WATER_CLEARANCE} m`));
  assert.match(problemsOf({ cell: 2.5, deepWater: [rect(260, 260, 270, 270)] }), /Water at \(.*\) is inside the base of Territory 3/);
  assert.match(problemsOf({ cell: 2.5, deepWater: [rect(190, 215, 200, 225)] }), /Water at \(.*\) is inside the base of Territory 3/);
  const off = registerMapOrThrow(withTerrain({ cell: 2.5, deepWater: [rect(260, 260, 270, 270)] }));
  assert.match(off, /inside the base/);
});
function registerMapOrThrow(candidate: MapDefinition) {
  try { registerMap('invalid-water-map', candidate)(); } catch (error) { return (error as Error).message; }
  assert.fail('invalid Map was registered');
}

test('a lane that meets deep water without a ford or bridge, or with one too narrow for a column, is rejected', () => {
  const none = problemsOf({ cell: 2.5, deepWater: [BAND] });
  assert.match(none, /Lane of Territory 3 meets deep water at \(.*\) with no ford or bridge 8 m wide on it/);
  assert.match(none, /cannot reach the arena/, 'and the base is cut off');
  const narrow = problemsOf({ cell: 2.5, deepWater: [BAND], fords: [FORD(3)] });
  assert.match(narrow, /Lane of Territory 3 meets deep water at \(.*\) with no ford or bridge 8 m wide on it \(the widest is \d/);
  assert.equal(problemsOf({ cell: 2.5, deepWater: [BAND], fords: [FORD(12)] }), '');
  assert.equal(problemsOf({ cell: 2.5, deepWater: [BAND], bridges: [FORD(10)] }), '');
  // The default Map with every crossing of one lane taken away.
  const stripped = cloneMap(map);
  stripped.terrain!.fords = stripped.terrain!.fords!.slice(1);
  stripped.terrain!.bridges = stripped.terrain!.bridges!.filter((_, i) => i % 4 !== 0);
  assert.match(validateMap(stripped).join('\n'), /Lane of Territory 3 meets deep water/);
});

test('a bridge or ford that leads nowhere is rejected, and one that joins two banks is not', () => {
  const lake = rect(30, -70, 60, -40);
  const dead = problemsOf({ cell: 2.5, deepWater: [lake], bridges: [{ path: [{ x: 20, z: -55 }, { x: 45, z: -55 }], width: 8 }] });
  assert.match(dead, /The bridge at \(.*\) leads nowhere: walkable ground reaches only one bank/);
  assert.equal(problemsOf({ cell: 2.5, deepWater: [lake], bridges: [{ path: [{ x: 20, z: -55 }, { x: 70, z: -55 }], width: 8 }] }), '');
  const ford = problemsOf({ cell: 2.5, deepWater: [lake], fords: [{ path: [{ x: 45, z: -45 }, { x: 45, z: -45 }], width: 6 }] });
  assert.match(ford, /The ford at \(.*\) leads nowhere/);
});

test('the export carries river reaches in flow order and bridge and ford spans', () => {
  const data = exportMap('default').map as { terrain: MapTerrain };
  assert.deepEqual(data.terrain.rivers, JSON.parse(JSON.stringify(map.terrain!.rivers)));
  assert.deepEqual(data.terrain.crossings, JSON.parse(JSON.stringify(map.terrain!.crossings)));
  // Flow: the inflows start on the Map edge and end at the loop; the outflows start at the loop and end on the Map edge.
  const edge = (p: Point) => Math.max(Math.abs(p.x), Math.abs(p.z)) > map.size.half - 20;
  for (const river of map.terrain!.rivers!) {
    const first = river.points[0], last = river.points[river.points.length - 1];
    if (river.name.endsWith('stream')) assert.equal(edge(first) !== edge(last), true, river.name);
    if (river.name === 'north stream' || river.name === 'south stream') assert.ok(edge(first) && !edge(last), `${river.name} flows in`);
    if (river.name === 'east stream' || river.name === 'west stream') assert.ok(!edge(first) && edge(last), `${river.name} flows out`);
  }
});
