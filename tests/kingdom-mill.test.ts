import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { loadAuthoredMaps } from '../server/maps';
import { loadObstacleFile } from '../server/obstacles';
import { applyAction, boxDistance, createWorld, defaultSettings, distance, route, spawn, step, walkable, type Point, type World } from '../src/game/core';
import { buildingBox, buildRefusal, fells, isFinished, previewAction, removeBuilding, startBuild, treesAround } from '../src/game/kingdom';
import { worldSnapshot } from '../src/network/delta';
import { lit } from './fixtures/lit';

// A Lumber Mill stands near any trees and fells those it stands on (ADR 0016).

/** The authored Map and the obstacle files live in the Unreal client's repo; without them these are skipped. */
const FIXTURES = process.env.CW_CLIENT_FIXTURES ?? path.resolve('..', 'commander-wars-unreal', 'Fixtures');
const skip = !existsSync(path.join(FIXTURES, 'ServerMaps', 'riverlands.map.json'));
const maps = skip ? Promise.resolve() : loadAuthoredMaps(path.join(FIXTURES, 'ServerMaps'));

async function match(map = 'riverlands') {
  await maps;
  const settings = defaultSettings();
  settings.mode = 'kingdom'; settings.map = map;
  settings.slots.forEach(slot => { slot.controller = 'human'; });
  const w = lit(createWorld(settings, { obstacles: loadObstacleFile(map, path.join(FIXTURES, 'Maps', `${map}.obstacles.json`)).file }));
  for (const player of w.players) player.gold = player.wood = player.ore = 9999;
  for (let seat = 0; seat < 4; seat++) {
    const start = w.kingdom!.starts.find(s => s.site === w.map.territories[seat].site)!;
    spawn(w, seat, 'base', { x: start.x, z: start.z }, -1);
  }
  return w;
}
const mills = (w: World) => w.units.filter(u => u.kind === 'lumbermill' && u.hp > 0);
const trees = (w: World) => w.obstacleRules!.entries.flatMap((e, i) => e.tree ? [{ ...e.tree, i }] : []);
const run = (w: World, seconds: number) => { for (let i = 0; i < seconds * 20; i++) step(w, 0.05); };

/** Where the owner pressed in his playtest. */
const CLICKS = [[-134.25, 265.87, -0.2618], [-133.22, 265.1, -2.0944], [-137.03, 268.44, -2.0944], [-129.74, 268.62, -1.8326], [-136.11, 265.85, -2.88], [-154.55, 258.6, 0]];

test("every one of the owner's clicks now builds a mill, which a builder and a Cart can reach", { skip }, async () => {
  for (const [x, z, yaw] of CLICKS) {
    const w = await match(), point = { x, z };
    const shown = previewAction(w, 0, { type: 'build', building: 'lumbermill', point, yaw });
    assert.equal(shown.ok, true, `${x},${z}: ${shown.message}`);
    assert.ok(shown.trees!.length >= 5 && shown.trees!.length <= 24);
    assert.ok(applyAction(w, 0, { type: 'build', building: 'lumbermill', point, yaw }));
    const mill = mills(w)[0];
    assert.ok(distance(mill, point) <= w.balance.kingdom.placement.millSnap + 1e-6);
    assert.ok(distance(mill, shown.boxes[0]) < 0.01, 'preview and build agree');
  }
});

test('the mill is built, makes wood and a Cart brings it to the Keep', { skip }, async () => {
  const w = await match(), [x, z, yaw] = CLICKS[0];
  assert.ok(startBuild(w, 0, 'lumbermill', { x, z }, yaw));
  w.players[0].wood = 0;
  run(w, 240);
  assert.ok(isFinished(mills(w)[0]), 'the builder got there');
  assert.ok(w.players[0].wood > 0, 'a Cart got to the Keep');
});

/** A place near seat 0's start, in among the trees, where a mill fells at least one that stands clear of it. */
function inTheWoods(w: World) {
  const start = w.kingdom!.starts.find(s => s.site === w.map.territories[0].site)!;
  for (const tree of treesAround(w, start, 150).sort((a, b) => distance(a, start) - distance(b, start))) {
    const point = { x: tree.x + 9, z: tree.z };
    const box = previewAction(w, 0, { type: 'build', building: 'lumbermill', point }).boxes[0];
    if (!box || buildRefusal(w, 0, 'lumbermill', point)) continue;
    if (treesAround(w, box, 14).some(t => fells(w, box, t) && boxDistance(t, box) > 0.6)) return point;
  }
  throw new Error('no such place');
}

test('felled trees are walkable while the mill stands and solid again after, and are never sent', { skip }, async () => {
  const w = await match(), point = inTheWoods(w);
  const solid = trees(w).filter(t => !walkable(t, w.map, w.structures, []));
  assert.ok(startBuild(w, 0, 'lumbermill', point));
  w.players[0].wood = 0;
  run(w, 240);
  assert.ok(isFinished(mills(w)[0]) && w.players[0].wood > 0, 'a builder and a Cart reach a mill among the trees');
  const felled = solid.filter(t => !w.obstacleRules!.active[t.i]);
  assert.ok(felled.length > 0);
  const box = buildingBox(w, mills(w)[0])!;
  const beside = felled.filter(t => boxDistance(t, box) > 0.6);
  for (const tree of beside) assert.ok(walkable(tree, w.map, w.structures, w.units), `tree ${tree.i}`);
  // A unit standing where a tree was is put off it when the mill goes.
  const builder = w.units.find(u => u.team === 0 && u.kind === 'builder')!, spot = beside[0] ?? felled[0];
  removeBuilding(w, mills(w)[0]);
  builder.x = spot.x; builder.z = spot.z;
  step(w, 0.05);
  for (const tree of felled) assert.ok(!walkable(tree, w.map, w.structures, w.units));
  run(w, 3);
  assert.ok(walkable(builder, w.map, w.structures, w.units));
  const sent = JSON.stringify(worldSnapshot(w));
  assert.ok(!sent.includes('obstacleRules') && !sent.includes('"tree"'));
});

test('far from trees a mill is refused, and a barracks on trees says trees', { skip }, async () => {
  const w = await match(), all = trees(w);
  let bare: Point | undefined, wooded: { x: number; z: number } | undefined;
  const start = w.kingdom!.starts[0];
  for (let x = -100; x <= 100 && !bare; x += 5) for (let z = -100; z <= 100 && !bare; z += 5) {
    const p = { x: start.x + x, z: start.z + z };
    if (Math.abs(p.x) < 300 && Math.abs(p.z) < 300 && !all.some(t => distance(t, p) < 35)) bare = p;
  }
  assert.ok(bare);
  const far = buildRefusal(w, 0, 'lumbermill', bare);
  assert.equal(far?.reason, 'needs-woods');
  assert.equal(far?.message, 'Place it near trees');
  for (const tree of treesAround(w, start, 120)) {
    const found = buildRefusal(w, 0, 'barracks', tree);
    if (found?.message === 'Trees are in the way') { wooded = tree; assert.equal(found.reason, 'blocked'); assert.ok(found.at); break; }
  }
  assert.ok(wooded);
});

// The default Map is coded: its trees stand off the played ground, so its mills stand by the Woods points, where there is less room.
for (const [map, least] of [['riverlands', 40], ['default', 30]] as const) test(`on ${map} every seat has room for a mill near its start`, { skip }, async () => {
  const w = await match(map);
  for (let seat = 0; seat < 4; seat++) {
    const start = w.kingdom!.starts.find(s => s.site === w.map.territories[seat].site)!;
    let fits = 0;
    for (let x = -100; x <= 100 && fits < least; x += 4) for (let z = -100; z <= 100 && fits < least; z += 4) {
      if (Math.hypot(x, z) <= 100 && !buildRefusal(w, seat, 'lumbermill', { x: start.x + x, z: start.z + z })) fits++;
    }
    assert.ok(fits >= least, `seat ${seat}: ${fits}`);
  }
});
