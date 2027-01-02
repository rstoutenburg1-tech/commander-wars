import assert from 'node:assert/strict';
import test from 'node:test';
import { connectedOnMap, exportMap, walkable } from '../src/game/core';
import { BASE_TOWER_RADIUS, BASE_WALL_THICKNESS, cloneMap, MAPS, terrainBlocksAt, terrainGrid, terrainHeightAt, terrainKindAt, validateMap, type MapDefinition, type MapStructureSite } from '../src/game/maps';
import { STRUCTURES } from '../src/game/structures';

const map = MAPS.default;
const SITES = ['goldmine', 'quarry', 'forest'] as const;
// The river loop and its feeder streams reach at most about 156 m from the centre; the Sites stand far beyond.
const RIVER_OUTER = 160;
const distanceToLane = (lane: MapDefinition['lanes'][number], x: number, z: number) => {
  const dx = lane.to.x - lane.from.x, dz = lane.to.z - lane.from.z;
  const t = Math.max(0, Math.min(1, ((x - lane.from.x) * dx + (z - lane.from.z) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - lane.from.x - dx * t, z - lane.from.z - dz * t);
};
/** Ground points of a Structure Site's footprint, one metre apart, edges included. */
function footprintPoints(site: MapStructureSite) {
  const { halfWidth, halfDepth } = STRUCTURES[site.structure].footprint, points: { x: number; z: number }[] = [];
  for (let dx = -halfWidth; dx <= halfWidth + 1e-9; dx += halfWidth / Math.ceil(halfWidth)) {
    for (let dz = -halfDepth; dz <= halfDepth + 1e-9; dz += halfDepth / Math.ceil(halfDepth)) points.push({ x: site.x + dx, z: site.z + dz });
  }
  return points;
}
const kept = (structure: string) => structure === 'barracks' || structure === 'crafting';

test('the gold mine, quarry and lumber camp stand outside the base, off the lanes and river, level, in every Territory', () => {
  const placed: { territory: number; site: MapStructureSite }[] = [];
  for (const territory of map.territories) {
    for (const site of territory.structures) {
      if (kept(site.structure)) continue;
      assert.ok((SITES as readonly string[]).includes(site.structure));
      placed.push({ territory: territory.site, site });
      const keepDistance = Math.hypot(site.x - territory.base.x, site.z - territory.base.z);
      assert.ok(keepDistance >= 70 && keepDistance <= 130, `${site.structure} of Territory ${territory.site} is ${keepDistance.toFixed(1)} m from the Keep`);
      const points = footprintPoints(site);
      let low = Infinity, high = -Infinity;
      for (const p of points) {
        for (const other of map.territories) assert.ok(Math.max(Math.abs(p.x - other.base.x), Math.abs(p.z - other.base.z)) - other.base.half >= 15, `${site.structure} ${territory.site} too near a base`);
        for (const lane of map.lanes) assert.ok(distanceToLane(lane, p.x, p.z) - lane.width / 2 >= 10, `${site.structure} ${territory.site} too near a lane`);
        assert.ok(Math.hypot(p.x, p.z) > RIVER_OUTER, `${site.structure} ${territory.site} is by the river`);
        assert.ok(Math.abs(p.x) <= map.size.half - 20 && Math.abs(p.z) <= map.size.half - 20, `${site.structure} ${territory.site} is by the Map edge`);
        assert.equal(terrainBlocksAt(map, p.x, p.z), false);
        const h = terrainHeightAt(map, p.x, p.z);
        low = Math.min(low, h); high = Math.max(high, h);
      }
      assert.ok(high - low <= 1.5, `${site.structure} of Territory ${territory.site} stands on ground ${(high - low).toFixed(2)} m out of level`);
      // On the base side of the river: nearer its own base than any other.
      for (const other of map.territories) if (other.site !== territory.site) assert.ok(keepDistance < Math.hypot(site.x - other.base.x, site.z - other.base.z));
    }
  }
  assert.equal(placed.length, 12);
  for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++) {
    const a = STRUCTURES[placed[i].site.structure].footprint, b = STRUCTURES[placed[j].site.structure].footprint;
    const apart = Math.abs(placed[i].site.x - placed[j].site.x) >= a.halfWidth + b.halfWidth || Math.abs(placed[i].site.z - placed[j].site.z) >= a.halfDepth + b.halfDepth;
    assert.ok(apart, `sites ${i} and ${j} overlap`);
  }
});

test('the sites of the four Territories are the same layout turned or mirrored', () => {
  const signs = [[1, 1], [1, -1], [-1, -1], [-1, 1]];
  for (const structure of SITES) {
    const home = map.territories[0].structures.find(s => s.structure === structure)!;
    map.territories.forEach((territory, i) => {
      const site = territory.structures.find(s => s.structure === structure)!;
      assert.deepEqual({ x: site.x, z: site.z }, { x: home.x * signs[i][0], z: home.z * signs[i][1] });
    });
  }
});

test('Barracks and Workshop stay inside the base wall', () => {
  for (const t of map.territories) for (const s of t.structures.filter(s => kept(s.structure))) {
    assert.ok(Math.abs(s.x - t.base.x) < t.base.half && Math.abs(s.z - t.base.z) < t.base.half);
  }
});

test('the Terrain has the symmetry of the square: rotations everywhere, diagonal mirrors wherever the Map is playable', () => {
  const grid = terrainGrid(map)!, n = grid.columns, kinds = grid.kinds, heights = map.terrain!.heights!, s = n + 1;
  const rotate = (c: number, r: number) => [n - 1 - r, c], swap = (c: number, r: number) => [r, c];
  // The far reaches of the feeder streams (beyond 150 m along an axis) meander with rotational symmetry alone.
  const playable = (c: number, r: number, offset: number) => { const x = Math.abs(grid.min + (c + offset) * grid.cell), z = Math.abs(grid.min + (r + offset) * grid.cell); return !(Math.max(x, z) > 150 && Math.min(x, z) < 60); };
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const [rc, rr] = rotate(c, r), [sc, sr] = swap(c, r);
    assert.equal(kinds[rr * n + rc], kinds[r * n + c], `rotation at ${c},${r}`);
    if (playable(c, r, 0.5)) assert.equal(kinds[sr * n + sc], kinds[r * n + c], `mirror at ${c},${r}`);
  }
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    assert.equal(heights[i * s + (s - 1 - j)], heights[j * s + i], `height rotation at ${i},${j}`);
    if (playable(i, j, 0)) assert.equal(heights[i * s + j], heights[j * s + i], `height mirror at ${i},${j}`);
  }
});

test('rock stands behind every gold mine and quarry, and a bluff either side of every lane at its Gate, without changing the ground', () => {
  for (const territory of map.territories) {
    const mine = territory.structures.find(s => s.structure === 'goldmine')!, quarry = territory.structures.find(s => s.structure === 'quarry')!;
    // Rock behind the gold mine lies towards the Map centre along x; behind the quarry, towards the Map edge along z.
    const rockNear = (site: MapStructureSite, dx: number, dz: number) => {
      let top = -Infinity;
      for (let step = 12; step <= 40; step += 2) for (let side = -20; side <= 20; side += 2) {
        const x = site.x + dx * step + Math.abs(dz) * side, z = site.z + dz * step + Math.abs(dx) * side;
        if (terrainKindAt(map, x, z) === 'cliff') top = Math.max(top, terrainHeightAt(map, x, z));
      }
      return top;
    };
    assert.ok(rockNear(mine, -Math.sign(mine.x), 0) - terrainHeightAt(map, mine.x, mine.z) >= 6, `rock behind the gold mine of Territory ${territory.site}`);
    assert.ok(rockNear(quarry, 0, Math.sign(quarry.z)) - terrainHeightAt(map, quarry.x, quarry.z) >= 6, `rock behind the quarry of Territory ${territory.site}`);
  }
  for (const gate of map.gates) {
    const lane = map.lanes.find(l => l.territory === gate.territory)!;
    const ux = (lane.from.x - lane.to.x), uz = (lane.from.z - lane.to.z), length = Math.hypot(ux, uz);
    const along = { x: ux / length, z: uz / length }, across = { x: -along.z, z: along.x };
    for (const side of [1, -1]) {
      let rise = 0, narrows = false;
      const lanePoint = { x: gate.x, z: gate.z }, laneHeight = terrainHeightAt(map, lanePoint.x, lanePoint.z);
      for (let v = lane.width / 2; v <= lane.width / 2 + 10; v += 1) for (let u = -10; u <= 10; u += 1) {
        const x = gate.x + along.x * u + across.x * v * side, z = gate.z + along.z * u + across.z * v * side;
        rise = Math.max(rise, terrainHeightAt(map, x, z) - laneHeight);
      }
      for (let v = 0; v <= lane.width / 2 - 0.5; v += 0.5) for (let u = -12; u <= 12; u += 1) {
        const x = gate.x + along.x * u + across.x * v * side, z = gate.z + along.z * u + across.z * v * side;
        if (terrainKindAt(map, x, z) === 'cliff') narrows = true;
      }
      assert.ok(rise >= 6, `bluff of Territory ${gate.territory} rises ${rise.toFixed(1)} m`);
      assert.equal(narrows, false);
      // Rock just outside the lane edge, on the gate line.
      const edge = { x: gate.x + across.x * (lane.width / 2 + 3) * side, z: gate.z + across.z * (lane.width / 2 + 3) * side };
      assert.equal(terrainKindAt(map, edge.x, edge.z), 'cliff');
    }
  }
});

test('the bluffs leave the lane, ford and bridge landings open', () => {
  for (const gate of map.gates) {
    const lane = map.lanes.find(l => l.territory === gate.territory)!;
    for (const [x, z] of [[gate.x, gate.z], [gate.x * 0.97, gate.z * 0.97], [gate.x * 0.9, gate.z * 0.9]]) {
      assert.equal(walkable({ x, z }, map, [], []), true);
      assert.ok(distanceToLane(lane, x, z) <= 1e-6);
    }
  }
  // The lane's ground is open edge to edge 3 m in front of the Gate, and through the opening; the gate walls (MAP-GATEWALL) close the rest of the Gate's line.
  const g = map.gates[3], lane = map.lanes[3], back = 3 / Math.SQRT2;
  for (let v = -lane.width / 2 + 1; v <= lane.width / 2 - 1; v += 1) {
    assert.equal(walkable({ x: g.x + v / Math.SQRT2 - back, z: g.z - v / Math.SQRT2 - back }, map, [], []), true, `lane in front of the Gate at ${v}`);
    assert.equal(walkable({ x: g.x + v / Math.SQRT2, z: g.z - v / Math.SQRT2 }, map, [], []), Math.abs(v) <= 5, `gate line at ${v}`);
  }
});

test('fortification lines are exact turns of one another', () => {
  const fort = map.fortifications!;
  assert.equal(fort.length, 4);
  // Territory 3 turns into 0, 0 into 1 and 1 into 2.
  const turn = (p: { x: number; z: number }) => ({ x: -p.z, z: p.x });
  const next = [3, 0, 1, 2];
  for (let k = 0; k < 3; k++) {
    const from = fort[next[k]], to = fort[next[k + 1]];
    assert.equal(from.territory, next[k]);
    assert.deepEqual(from.baseWall.map(turn), to.baseWall);
    assert.deepEqual(from.baseTowers.map(turn), to.baseTowers);
    assert.deepEqual(from.gateWall.map(line => line.map(turn)), to.gateWall);
  }
  fort.forEach((f, i) => assert.equal(f.territory, i));
});

test('the base wall leaves the lane mouth open and its towers stand at the corners and the gap ends', () => {
  for (const f of map.fortifications!) {
    const territory = map.territories[f.territory], lane = map.lanes[f.territory];
    const first = f.baseWall[0], last = f.baseWall[f.baseWall.length - 1];
    assert.ok(Math.abs(Math.hypot(first.x - last.x, first.z - last.z) - lane.width) < 0.1, `gap of Territory ${f.territory}`);
    for (const end of [first, last]) {
      assert.ok(Math.abs(distanceToLane(lane, end.x, end.z) - lane.width / 2) < 0.1);
      assert.ok(Math.abs(Math.max(Math.abs(end.x - territory.base.x), Math.abs(end.z - territory.base.z)) - territory.base.half) < 0.01, 'gap end on the base edge');
    }
    for (const p of f.baseWall) assert.ok(Math.abs(Math.max(Math.abs(p.x - territory.base.x), Math.abs(p.z - territory.base.z)) - territory.base.half) < 0.01);
    for (const end of [first, last]) assert.ok(f.baseTowers.some(t => t.x === end.x && t.z === end.z));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const corner = { x: territory.base.x + sx * territory.base.half, z: territory.base.z + sz * territory.base.half };
      const inner = Math.abs(corner.x) < Math.abs(territory.base.x) && Math.abs(corner.z) < Math.abs(territory.base.z);
      assert.equal(f.baseTowers.some(t => t.x === corner.x && t.z === corner.z), !inner, `corner ${corner.x},${corner.z}`);
    }
    // Nothing of the wall lies on the lane's mouth.
    for (let i = 0; i + 1 < f.baseWall.length; i++) assert.ok(distanceToLane(lane, (f.baseWall[i].x + f.baseWall[i + 1].x) / 2, (f.baseWall[i].z + f.baseWall[i + 1].z) / 2) >= lane.width / 2);
  }
});

test('each gate wall runs from the Gate body across the lane and ends at least 2 m inside a cliff', () => {
  for (const f of map.fortifications!) {
    const gate = map.gates[f.territory], lane = map.lanes[f.territory];
    assert.equal(f.gateWall.length, 2);
    for (const line of f.gateWall) {
      const start = line[0], end = line[line.length - 1];
      assert.ok(Math.abs(Math.hypot(start.x - gate.x, start.z - gate.z) - 5) < 0.05, 'starts at the end of the 10 m body');
      assert.ok(distanceToLane(lane, end.x, end.z) > lane.width / 2, 'ends outside the lane');
      assert.equal(terrainKindAt(map, end.x, end.z), 'cliff');
      for (const [dx, dz] of [[2, 0], [-2, 0], [0, 2], [0, -2], [1.42, 1.42], [-1.42, 1.42], [1.42, -1.42], [-1.42, -1.42]]) assert.equal(terrainKindAt(map, end.x + dx, end.z + dz), 'cliff', `2 m around the end of a gate wall of Territory ${f.territory}`);
    }
  }
});

test('the fortification lines cut no walkable ground except at the Gate, and the default Map is valid', () => {
  assert.deepEqual(validateMap(map), []);
});

test('validateMap rejects a gate wall that ends in the open or off the gate line', () => {
  const open = cloneMap(map);
  const end = open.fortifications![1].gateWall[1];
  end[end.length - 1] = { x: -170, z: -140 };
  const messages = validateMap(open).join('\n');
  assert.match(messages, /Gate wall 1 of Territory 1 ends at \(-170, -140\), which is not on a cliff/);
  const across = cloneMap(map);
  across.fortifications![2].gateWall[0] = [{ x: 150, z: -120 }, { x: 120, z: -150 }];
  assert.match(validateMap(across).join('\n'), /Gate wall 0 of Territory 2 starts at \(150, -120\), which is not on the gate line/);
});

test('every walk cell under a base wall, a tower or a gate wall of the default Map is blocked (#216)', () => {
  const { grid, walkableGround } = exportMap('default').terrain;
  const open = (x: number, z: number) => walkableGround[Math.floor((z - grid.origin.z) / grid.walkCell)]?.[Math.floor((x - grid.origin.x) / grid.walkCell)] === '1';
  let under = 0;
  const blocked = (what: string, inside: (x: number, z: number) => boolean, about: { x: number; z: number }, reach: number) => {
    for (let z = Math.floor(about.z - reach) - 0.5; z <= about.z + reach + 1; z += 0.5) for (let x = Math.floor(about.x - reach) - 0.5; x <= about.x + reach + 1; x += 0.5) {
      // Only cell centres: they lie half a cell from the grid's corner.
      if (!Number.isInteger((x - grid.origin.x) / grid.walkCell - 0.5) || !Number.isInteger((z - grid.origin.z) / grid.walkCell - 0.5) || !inside(x, z)) continue;
      under++;
      assert.equal(open(x, z), false, `${what} at ${x}, ${z}`);
    }
  };
  for (const f of map.fortifications!) {
    const base = map.territories[f.territory].base;
    // The default base walls run along the sides of the base square: outward is away from its centre.
    for (let i = 0; i + 1 < f.baseWall.length; i++) {
      const a = f.baseWall[i], b = f.baseWall[i + 1], acrossX = a.x === b.x, line = acrossX ? a.x : a.z, side = Math.sign(line - (acrossX ? base.x : base.z));
      blocked('base wall', (x, z) => {
        const out = ((acrossX ? x : z) - line) * side, along = acrossX ? z : x;
        return out > 0.01 && out <= BASE_WALL_THICKNESS && along >= Math.min(acrossX ? a.z : a.x, acrossX ? b.z : b.x) && along <= Math.max(acrossX ? a.z : a.x, acrossX ? b.z : b.x);
      }, { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }, Math.hypot(a.x - b.x, a.z - b.z) / 2 + BASE_WALL_THICKNESS);
    }
    for (const tower of f.baseTowers) blocked('tower', (x, z) => Math.hypot(x - tower.x, z - tower.z) <= BASE_TOWER_RADIUS, tower, BASE_TOWER_RADIUS);
    for (const [a, b] of f.gateWall) blocked('gate wall', (x, z) => {
      const dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz), along = ((x - a.x) * dx + (z - a.z) * dz) / length, across = ((x - a.x) * -dz + (z - a.z) * dx) / length;
      return along >= 0 && along <= length && Math.abs(across) <= 0.99;
    }, { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }, 20);
  }
  assert.ok(under > 2000, `${under} cells looked at`);
});

test('the Sites, Keeps and spawns of the default Map can all reach one another past its walls (#216)', () => {
  for (const territory of map.territories) {
    const points = [territory.heroSpawn, territory.troopSpawn, territory.regimentAnchor, territory.rally, territory.retreat, ...territory.startingTroops, ...territory.productionSpawns,
      ...territory.structures.flatMap(site => [site, ...site.barracksSpawns ?? []])];
    for (const p of points) assert.ok(connectedOnMap(p, territory.base, map), `(${p.x}, ${p.z}) of Territory ${territory.site}`);
    assert.ok(connectedOnMap(territory.base, map.boss, map), `Keep of Territory ${territory.site}`);
  }
});

test('the export carries the fortifications as they are', () => {
  const data = exportMap('default').map as { fortifications: unknown };
  assert.deepEqual(data.fortifications, JSON.parse(JSON.stringify(map.fortifications)));
  assert.equal(exportMap('default').formatVersion, 1);
});
