import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { captureTerritory } from '../src/game/structures';
import { createWorld, exportMap, moveOnMap, navigationGridBuildCountForTests, routeOnMap, step, walkable, walkableOnMap, type Point } from '../src/game/core';
import { checkObstacles, MAPS, mapWithObstacles, obstaclePolygon, parseObstacleFile, type Obstacle, type ObstacleFile } from '../src/game/maps';
import { parseServerArgs } from '../server/cli';
import { loadObstacleFile, obstaclesForMatch } from '../server/obstacles';

const MAP = MAPS.default;
const fileOf = (obstacles: Obstacle[], map = 'default'): ObstacleFile => ({ version: 1, map, obstacles });
const scratch = () => mkdtempSync(path.join(tmpdir(), 'cw-obstacles-'));
const write = (dir: string, name: string, value: unknown) => { const file = path.join(dir, name); writeFileSync(file, JSON.stringify(value)); return file; };
const TERRITORY = MAP.territories[0];
const idsOf = (obstacles: Obstacle[]) => checkObstacles(MAP, fileOf(obstacles)).ids;

test('parse accepts circles and boxes in the file format and refuses malformed ones', () => {
  const ok = parseObstacleFile({ version: 1, map: 'default', obstacles: [
    { id: 'dress-0001', shape: 'circle', x: 12.5, z: -40.0, r: 1.6 },
    { id: 'hand-0007', shape: 'box', x: 3.0, z: 9.0, hx: 1.5, hz: 0.8, yaw: 0.6 },
  ] }, 'default');
  assert.equal(ok.problems.length, 0);
  assert.equal(ok.file!.obstacles.length, 2);
  for (const [value, text] of [
    [null, 'JSON object'], [{ version: 2, map: 'default', obstacles: [] }, 'version'], [{ version: 1, map: 'other', obstacles: [] }, 'Map'],
    [{ version: 1, map: 'default', obstacles: {} }, 'array'],
    [{ version: 1, map: 'default', obstacles: [{ id: 'a', shape: 'circle', x: 0, z: 0, r: -1 }] }, 'radius'],
    [{ version: 1, map: 'default', obstacles: [{ id: 'a', shape: 'box', x: 0, z: 0, hx: 1 }] }, 'half extents'],
    [{ version: 1, map: 'default', obstacles: [{ id: 'a', shape: 'star', x: 0, z: 0 }] }, 'unknown shape'],
    [{ version: 1, map: 'default', obstacles: [{ id: 'a', shape: 'circle', x: 0, z: 0, r: 1 }, { id: 'a', shape: 'circle', x: 9, z: 0, r: 1 }] }, 'Duplicate'],
  ] as const) {
    const result = parseObstacleFile(value, 'default');
    assert.equal(result.file, undefined, text);
    assert.ok(result.problems.some(problem => problem.message.includes(text)), `${text}: ${JSON.stringify(result.problems)}`);
  }
});

test('a box rotates by yaw and a circle polygon never covers less than the circle', () => {
  const box = obstaclePolygon({ id: 'b', shape: 'box', x: 10, z: 20, hx: 2, hz: 1, yaw: Math.PI / 2 });
  const xs = box.map(p => p.x), zs = box.map(p => p.z);
  assert.ok(Math.abs(Math.max(...xs) - 11) < 1e-9 && Math.abs(Math.min(...xs) - 9) < 1e-9);
  assert.ok(Math.abs(Math.max(...zs) - 22) < 1e-9 && Math.abs(Math.min(...zs) - 18) < 1e-9);
  const circle = obstaclePolygon({ id: 'c', shape: 'circle', x: 0, z: 0, r: 3 });
  for (const p of circle) assert.ok(Math.hypot(p.x, p.z) >= 3);
});

test('obstacles block walkability and routes detour around them', () => {
  const file = fileOf([{ id: 'wall', shape: 'box', x: 0, z: 0, hx: 3, hz: 30, yaw: 0 }, { id: 'rock', shape: 'circle', x: -60, z: 10, r: 4 }]);
  const map = mapWithObstacles(MAP, file);
  assert.equal(walkableOnMap({ x: 0, z: 0 }, MAP), true);
  assert.equal(walkableOnMap({ x: 0, z: 0 }, map), false);
  assert.equal(walkableOnMap({ x: -60, z: 10 }, map), false);
  assert.equal(walkableOnMap({ x: -60, z: 15 }, map), true);
  assert.equal(MAP.obstacles.length, 0, 'the registered Map is untouched');
  const path = routeOnMap({ x: -40, z: 0 }, { x: 40, z: 0 }, map);
  assert.ok(path.length > 1, 'the straight line is shut');
  assert.ok(path.every(point => walkableOnMap(point, map)));
});

test('units never end a step inside an obstacle', () => {
  const world = createWorld(undefined, { obstacles: fileOf([{ id: 'wall', shape: 'box', x: 0, z: 0, hx: 3, hz: 30, yaw: 0 }, { id: 'pillar', shape: 'circle', x: 20, z: -6, r: 3 }]) });
  const traveler = { x: -50, z: 0 }, target = { x: 50, z: 0 };
  for (let i = 0; i < 400 && Math.hypot(traveler.x - target.x, traveler.z - target.z) > 0.5; i++) {
    moveOnMap(traveler, target, 0.75, world.map, world.structures, world.units);
    assert.equal(walkable(traveler, world.map, world.structures, world.units), true, `step ${i} ended at ${traveler.x}, ${traveler.z}`);
  }
  assert.ok(Math.hypot(traveler.x - target.x, traveler.z - target.z) < 0.5, 'it got around');
});

test('a unit found inside an obstacle at load is pushed to the nearest free ground', () => {
  const spot = TERRITORY.startingTroops[0];
  // Covers the first starting troop but not the hero spawn, rally, anchor or other spawn points the check protects (checked separately: createWorld trusts its file).
  const file = fileOf([{ id: 'on-troop', shape: 'circle', x: spot.x, z: spot.z, r: 0.6 }]);
  const before = createWorld(), after = createWorld(undefined, { obstacles: file });
  const troop = (w: ReturnType<typeof createWorld>) => w.units.find(u => u.team === 0 && u.kind === 'footman')!;
  assert.deepEqual({ x: troop(before).x, z: troop(before).z }, spot);
  const moved = troop(after);
  assert.equal(walkable(moved, after.map, after.structures, after.units), true);
  const dist = Math.hypot(moved.x - spot.x, moved.z - spot.z);
  assert.ok(dist > 0 && dist < 3, `pushed ${dist} m`);
  assert.deepEqual(moved.goal, { x: moved.x, z: moved.z });
  for (const unit of after.units) assert.equal(walkable(unit, after.map, after.structures, after.units) || !!unit.hp && unit.kind === 'base' || unit.kind === 'gate', true);
});

test('no file or an empty one changes nothing', () => {
  const plain = createWorld(), empty = createWorld(undefined, { obstacles: fileOf([]) });
  assert.deepEqual(empty.map.obstacles, plain.map.obstacles);
});

test('validation passes a harmless file', () => {
  const check = checkObstacles(MAP, fileOf([{ id: 'a', shape: 'circle', x: -60, z: 10, r: 2 }, { id: 'b', shape: 'box', x: 90, z: -20, hx: 2, hz: 1, yaw: 0.5 }]));
  assert.deepEqual(check, { ok: true, problems: [], ids: [] });
});

test('validation refuses an obstacle on a spawn, rally, retreat, production or barracks point, with unit radius', () => {
  const t = TERRITORY, at = (p: Point, id: string, r = 0.5): Obstacle => ({ id, shape: 'circle', x: p.x, z: p.z, r });
  assert.deepEqual(idsOf([at(t.heroSpawn, 'hero')]), ['hero']);
  assert.deepEqual(idsOf([at(t.troopSpawn, 'troop')]), ['troop']);
  assert.deepEqual(idsOf([at(t.rally, 'rally')]), ['rally']);
  assert.deepEqual(idsOf([at(t.retreat, 'retreat')]), ['retreat']);
  assert.deepEqual(idsOf([at(t.productionSpawns[1], 'prod')]), ['prod']);
  assert.deepEqual(idsOf([at(t.structures[0].barracksSpawns![0], 'barracks-spawn')]), ['barracks-spawn']);
  // Its edge is 0.9 m from the point: the obstacle does not cover it but is within the unit radius.
  assert.deepEqual(idsOf([{ id: 'near', shape: 'circle', x: t.heroSpawn.x + 1.4, z: t.heroSpawn.z, r: 0.5 }]), ['near']);
  assert.deepEqual(idsOf([{ id: 'clear', shape: 'circle', x: t.heroSpawn.x + 3.2, z: t.heroSpawn.z, r: 0.5 }]), []);
});

test('validation refuses an obstacle in a Gate passage', () => {
  const gate = MAP.gates[0], check = checkObstacles(MAP, fileOf([{ id: 'in-gate', shape: 'box', x: gate.x, z: gate.z, hx: 1, hz: 1 }]));
  assert.equal(check.ok, false);
  assert.deepEqual(check.ids, ['in-gate']);
  assert.match(check.problems[0].message, /Gate passage of Territory 0/);
});

test('validation refuses an obstacle on a Structure Site footprint and on the Keep', () => {
  const site = TERRITORY.structures[1], edge = { id: 'site-edge', shape: 'box', x: site.x + 8.75 + 0.5, z: site.z, hx: 0.3, hz: 3 } as const;
  assert.deepEqual(idsOf([edge]), ['site-edge']);
  assert.match(checkObstacles(MAP, fileOf([edge])).problems[0].message, /Structure Site 1 \(crafting\)/);
  assert.deepEqual(idsOf([{ id: 'keep', shape: 'circle', x: TERRITORY.base.x + 11, z: TERRITORY.base.z, r: 1 }]), ['keep']);
  assert.match(checkObstacles(MAP, fileOf([{ id: 'keep', shape: 'circle', x: TERRITORY.base.x + 11, z: TERRITORY.base.z, r: 1 }])).problems[0].message, /The Keep of Territory 0/);
});

test('validation refuses an obstacle that cuts a spawn off from the Map centre, naming the one that does it', () => {
  // A wall across the whole lane of Territory 0, between its Gate and the arena. The second obstacle is harmless.
  const wall: Obstacle = { id: 'lane-wall', shape: 'box', x: -90, z: 90, hx: 200, hz: 2, yaw: Math.PI / 4 };
  const check = checkObstacles(MAP, fileOf([{ id: 'harmless', shape: 'circle', x: 90, z: -20, r: 2 }, wall]));
  assert.equal(check.ok, false);
  assert.deepEqual(check.ids, ['lane-wall']);
  assert.match(check.problems.map(problem => problem.message).join('\n'), /cannot reach the Map centre/);
});

test('validation refuses an obstacle that cuts a spawn off from its Gate', () => {
  const gate = MAP.gates[0], facing = gate.facingDegrees * Math.PI / 180;
  // Across the base side of the Gate, beyond the passage depth, spanning the whole base mouth.
  const x = gate.x - Math.sin(facing) * 14, z = gate.z - Math.cos(facing) * 14;
  const check = checkObstacles(MAP, fileOf([{ id: 'mouth', shape: 'box', x, z, hx: 120, hz: 1.5, yaw: -facing }]));
  assert.equal(check.ok, false);
  assert.ok(check.ids.includes('mouth'), JSON.stringify(check.problems));
});

test('server loader: missing file is no obstacles, a good file is returned, override wins over the repo directory', () => {
  const repo = scratch(), override = scratch(), log: string[] = [];
  assert.equal(obstaclesForMatch('default', undefined, repo, line => log.push(line)), undefined);
  write(repo, 'default.obstacles.json', fileOf([{ id: 'repo', shape: 'circle', x: -60, z: 10, r: 2 }]));
  assert.deepEqual(obstaclesForMatch('default', undefined, repo, line => log.push(line))!.obstacles.map(o => o.id), ['repo']);
  write(override, 'default.obstacles.json', fileOf([{ id: 'override', shape: 'circle', x: -60, z: 10, r: 2 }]));
  assert.deepEqual(obstaclesForMatch('default', override, repo, line => log.push(line))!.obstacles.map(o => o.id), ['override']);
  assert.deepEqual(log, []);
});

test('server loader refuses a bad file with a logged reason and the match still starts without it', () => {
  const dir = scratch(), log: string[] = [];
  write(dir, 'default.obstacles.json', fileOf([{ id: 'on-hero', shape: 'circle', x: TERRITORY.heroSpawn.x, z: TERRITORY.heroSpawn.z, r: 1 }]));
  assert.equal(obstaclesForMatch('default', dir, undefined, line => log.push(line)), undefined);
  assert.match(log.join('\n'), /refused/);
  assert.match(log.join('\n'), /on-hero/);
  const world = createWorld(undefined, { obstacles: obstaclesForMatch('default', dir, undefined, () => {}) });
  assert.equal(world.map.obstacles.length, 0);
  writeFileSync(path.join(dir, 'default.obstacles.json'), '{not json');
  log.length = 0;
  assert.equal(obstaclesForMatch('default', dir, undefined, line => log.push(line)), undefined);
  assert.match(log.join('\n'), /Cannot read/);
  assert.equal(loadObstacleFile('default', undefined).problems.length, 0);
});

test('server options: --obstacles-dir and CW_OBSTACLES_DIR, the option wins', () => {
  assert.equal(parseServerArgs([], {}).obstaclesDir, undefined);
  assert.equal(parseServerArgs([], { CW_OBSTACLES_DIR: '/env' }).obstaclesDir, '/env');
  assert.equal(parseServerArgs(['--obstacles-dir', '/flag'], { CW_OBSTACLES_DIR: '/env' }).obstaclesDir, '/flag');
  assert.throws(() => parseServerArgs(['--obstacles-dir'], {}), /needs a value/);
});

test('map export bakes obstacles into walkableGround and walkableAtStart and leaves the map field alone', () => {
  const plain = exportMap('default'), file = fileOf([{ id: 'rock', shape: 'circle', x: -60.5, z: 10.5, r: 3 }]), baked = exportMap('default', file);
  const columns = plain.terrain.grid.walkColumns, cell = (e: typeof plain, key: 'walkableGround' | 'walkableAtStart', x: number, z: number) => e.terrain[key][Math.floor(z + 312.5)][Math.floor(x + 312.5)];
  assert.equal(columns, 625);
  for (const key of ['walkableGround', 'walkableAtStart'] as const) {
    assert.equal(cell(plain, key, -60.5, 10.5), '1');
    assert.equal(cell(baked, key, -60.5, 10.5), '0');
  }
  assert.deepEqual(baked.map, plain.map);
  assert.deepEqual(exportMap('default', undefined), plain);
});

const run = (script: string, ...args: string[]) => spawnSync(process.execPath, ['--import', 'tsx', script, ...args], { encoding: 'utf8', cwd: path.resolve('.') });

test('pnpm obstacles:check exits 0 for a good file and non-zero with the offending ids for a bad one', () => {
  const dir = scratch(), good = write(dir, 'good.json', fileOf([{ id: 'ok', shape: 'circle', x: -60, z: 10, r: 2 }]));
  const bad = write(dir, 'bad.json', fileOf([{ id: 'ok', shape: 'circle', x: -60, z: 10, r: 2 }, { id: 'on-rally', shape: 'circle', x: TERRITORY.rally.x, z: TERRITORY.rally.z, r: 1 }, { id: 'on-keep', shape: 'circle', x: TERRITORY.base.x, z: TERRITORY.base.z, r: 1 }]));
  const script = 'scripts/check-obstacles.ts';
  const passed = run(script, 'default', good);
  assert.equal(passed.status, 0, passed.stderr);
  assert.match(passed.stdout, /OK/);
  const failed = run(script, 'default', bad);
  assert.equal(failed.status, 1);
  assert.match(failed.stdout, /offending: on-keep on-rally/);
  assert.match(failed.stderr, /on-rally/);
  assert.equal(run(script, 'default', path.join(dir, 'missing.json')).status, 1);
  assert.equal(run(script).status, 2);
  assert.equal(run(script, 'nope', good).status, 2);
});

test('pnpm map:export --obstacles bakes the file, refuses a bad one', () => {
  const dir = scratch(), out = path.join(dir, 'out');
  const good = write(dir, 'good.json', fileOf([{ id: 'rock', shape: 'circle', x: -60.5, z: 10.5, r: 3 }]));
  const ok = run('scripts/export-map.ts', 'default', '--out', out, '--obstacles', good);
  assert.equal(ok.status, 0, ok.stderr);
  const exported = JSON.parse(readFileSync(path.join(out, 'default.map.json'), 'utf8'));
  assert.equal(exported.terrain.walkableGround[10][-60 + 312], '0');
  const bad = write(dir, 'bad.json', fileOf([{ id: 'on-hero', shape: 'circle', x: TERRITORY.heroSpawn.x, z: TERRITORY.heroSpawn.z, r: 1 }]));
  mkdirSync(path.join(dir, 'out2'));
  const refused = run('scripts/export-map.ts', 'default', '--out', path.join(dir, 'out2'), '--obstacles', bad);
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /on-hero/);
});

// ---- Keep Tier obstacles (#139) ----
const far = (territory: number): Point => ({ x: MAP.territories[territory].base.x * 0.5, z: MAP.territories[territory].base.z * 0.5 });
const tierFile = (spot: Point, extra: Partial<Obstacle> = {}) => fileOf([{ id: 'dress-t2', shape: 'circle', x: spot.x, z: spot.z, r: 2, territory: 0, minTier: 2, ...extra } as Obstacle]);

test('parse reads territory and minTier, refuses a minTier alone or out of range, and absent means always solid', () => {
  const entry = (extra: object) => ({ version: 1, map: 'default', obstacles: [{ id: 'a', shape: 'circle', x: 0, z: 0, r: 1, ...extra }] });
  const ok = parseObstacleFile(entry({ territory: 2, minTier: 3 }), 'default');
  assert.deepEqual([ok.file!.obstacles[0].territory, ok.file!.obstacles[0].minTier], [2, 3]);
  assert.equal(parseObstacleFile(entry({}), 'default').file!.obstacles[0].minTier, undefined);
  assert.equal(parseObstacleFile(entry({ territory: 1 }), 'default').problems.length, 0);
  for (const [extra, text] of [[{ minTier: 2 }, 'no territory'], [{ territory: 0, minTier: 4 }, 'minTier'], [{ territory: 0, minTier: 0 }, 'minTier'], [{ territory: 0, minTier: 1.5 }, 'minTier'], [{ territory: -1, minTier: 2 }, 'territory'], [{ territory: 1.5 }, 'territory']] as const) {
    const result = parseObstacleFile(entry(extra), 'default');
    assert.equal(result.file, undefined, text);
    assert.ok(result.problems.some(problem => problem.message.includes(text)), JSON.stringify(result.problems));
  }
});

test('checkObstacles validates with every obstacle active and refuses an unknown territory', () => {
  const t = TERRITORY;
  assert.deepEqual(idsOf([{ id: 'on-hero', shape: 'circle', x: t.heroSpawn.x, z: t.heroSpawn.z, r: 0.5, territory: 0, minTier: 3 }]), ['on-hero']);
  assert.deepEqual(idsOf([{ id: 'nowhere', shape: 'circle', x: -60, z: 10, r: 1, territory: 9, minTier: 2 }]), ['nowhere']);
});

test('a Tier 2 obstacle is passable at Tier 1 and solid once the owner Keep reaches Tier 2, pushing units out and rebuilding the grid once', () => {
  const spot = far(0), file = tierFile(spot), world = createWorld(undefined, { obstacles: file });
  assert.equal(walkable(spot, world.map, world.structures, world.units), true, 'inactive at Tier 1');
  assert.equal(world.map.obstacles.length, 0);
  const trooper = world.units.find(u => u.team === 0 && u.kind === 'footman')!;
  Object.assign(trooper, spot, { goal: { ...spot } });
  step(world, 0.05); step(world, 0.05);
  assert.equal(walkable(spot, world.map, world.structures, world.units), true, 'still inactive');
  world.players[0].tier = 2;
  const builds = navigationGridBuildCountForTests(world.map);
  step(world, 0.05);
  assert.equal(world.map.obstacles.length, 1);
  assert.equal(walkable(spot, world.map, world.structures, world.units), false);
  assert.equal(walkable(trooper, world.map, world.structures, world.units), true, 'the unit was pushed out');
  assert.ok(Math.hypot(trooper.x - spot.x, trooper.z - spot.z) >= 2);
  step(world, 0.05); step(world, 0.05);
  assert.equal(navigationGridBuildCountForTests(world.map), builds + 1, 'one rebuild for the change');
  assert.equal(world.obstacleRules!.active[0], true);
});

test('a captured Territory follows the captor Tier; an unowned or destroyed-Keep Territory counts as Tier 1; no minTier is always solid', () => {
  const spot = far(1), file = fileOf([
    { id: 'gated', shape: 'circle', x: spot.x, z: spot.z, r: 2, territory: 1, minTier: 2 },
    { id: 'plain', shape: 'circle', x: -60, z: 10, r: 2 },
    { id: 'gated-on-1', shape: 'circle', x: 60, z: -10, r: 2, territory: 1, minTier: 1 },
  ]);
  const world = createWorld(undefined, { obstacles: file });
  assert.equal(world.map.obstacles.length, 2, 'plain and minTier 1 solid from the start');
  world.players[0].tier = 3; step(world, 0.05);
  assert.equal(world.map.obstacles.length, 2, 'seat 0 Tier does not touch Territory 1');
  captureTerritory(world, 1, 0); step(world, 0.05);
  assert.equal(world.map.obstacles.length, 3, 'captured by a Tier 3 owner');
  world.players[0].eliminated = true; step(world, 0.05);
  assert.equal(world.map.obstacles.length, 2, 'owner Keep destroyed counts as Tier 1');
  world.players[0].eliminated = false; world.territories[1].owner = null; step(world, 0.05);
  assert.equal(world.map.obstacles.length, 2, 'unowned counts as Tier 1');
});

test('with no Tier-gated obstacles a tick never touches the blockers', () => {
  const world = createWorld(undefined, { obstacles: fileOf([{ id: 'plain', shape: 'circle', x: -60, z: 10, r: 2 }]) }), before = world.map.obstacles;
  world.players[0].tier = 3; step(world, 0.05);
  assert.equal(world.map.obstacles, before);
});

test('a tier change with 5,000 obstacles stays cheap', () => {
  const obstacles: Obstacle[] = [];
  for (let i = 0; i < 5000; i++) obstacles.push({ id: `o${i}`, shape: 'circle', x: -280 + (i % 100) * 5.6, z: -280 + Math.floor(i / 100) * 11, r: 0.6, ...(i % 2 ? { territory: 0, minTier: 2 } : {}) });
  const world = createWorld(undefined, { obstacles: fileOf(obstacles) });
  step(world, 0.05);
  const idle = performance.now(); step(world, 0.05); const idleMs = performance.now() - idle;
  world.players[0].tier = 2;
  const start = performance.now(); step(world, 0.05); const changeMs = performance.now() - start;
  assert.equal(world.map.obstacles.length, 5000);
  console.log(`# tier change with 5000 obstacles: ${changeMs.toFixed(1)} ms (idle tick ${idleMs.toFixed(1)} ms)`);
  assert.ok(changeMs < 5000, `${changeMs} ms`);
});

test('map export bakes walkableAtStart at Tier 1 and walkableGround with every obstacle', () => {
  const spot = far(0), plain = exportMap('default'), gated = exportMap('default', tierFile(spot));
  const cell = (rows: string[], p: Point) => { const g = plain.terrain.grid; return rows[Math.floor((p.z - g.origin.z) / g.walkCell)][Math.floor((p.x - g.origin.x) / g.walkCell)]; };
  assert.equal(cell(gated.terrain.walkableAtStart, spot), cell(plain.terrain.walkableAtStart, spot));
  assert.equal(cell(gated.terrain.walkableGround, spot), '0');
});

test('the network snapshot never carries the obstacle rules (a full obstacle list would exceed the client message limit)', async () => {
  const { worldSnapshot } = await import('../src/network/delta');
  const world = { balance: {}, map: {}, units: [], regiments: [], movementGroups: [], obstacleRules: { all: new Array(5000).fill({ id: 'x', shape: 'circle', x: 0, z: 0, r: 1 }) } } as unknown as Parameters<typeof worldSnapshot>[0];
  const snapshot = worldSnapshot(world) as Record<string, unknown>;
  assert.equal('obstacleRules' in snapshot, false);
  assert.ok(JSON.stringify(snapshot).length < 1000);
});
