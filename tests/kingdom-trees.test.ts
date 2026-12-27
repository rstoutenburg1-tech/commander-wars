import assert from 'node:assert/strict';
import test from 'node:test';
import { applyAction, boxDistance, createWorld, defaultSettings, distance, home, step, walkable, type GameAction, type ObstacleRules, type Point, type Unit, type World } from '../src/game/core';
import { buildingBox, buildRefusal, felledTrees, isFinished, isGate, previewAction, removeBuilding } from '../src/game/kingdom';
import { obstaclePolygon } from '../src/game/maps';
import { worldSnapshot } from '../src/network/delta';
import { lit } from './fixtures/lit';
import { own, rich, startOf } from './fixtures/kingdom-base';

// Kingdom mode (ADR 0016): whatever is built fells the trees under it, and the builder clears them first.

const START = createWorld({ ...defaultSettings(), mode: 'kingdom' }).kingdom!.starts[0];
/** A match with a tree every `gap` metres wherever `where` says so, up to `reach` from the start of seat 0. */
function wooded(where: (from: Point) => boolean, reach = 70, gap = 3, ai = false): World {
  const settings = { ...defaultSettings(), mode: 'kingdom' as const };
  settings.slots.forEach((slot, seat) => { slot.controller = ai && seat === 0 ? 'ai' : 'human'; });
  const w = lit(createWorld(settings)), entries: ObstacleRules['entries'] = [];
  for (let x = -reach; x <= reach; x += gap) for (let z = -reach; z <= reach; z += gap) {
    const tree = { x: START.x + x, z: START.z + z, r: 0.4 };
    if (where({ x, z })) entries.push({ tree, polygon: obstaclePolygon({ id: 'tree', shape: 'circle', ...tree }) });
  }
  // A coded Map's file loses its trees on the ground of the starts, so they are put there after; the first step makes them solid.
  w.obstacleRules = { base: w.map.obstacles, entries, tiers: w.map.territories.map(() => 1), active: entries.map(() => false) };
  step(w, 0.05);
  rich(w);
  return w;
}
/** Woods on one side of the start, 24 m out and more. */
const grove = () => wooded(({ x, z }) => Math.abs(x) >= 24 && Math.abs(z) < 40);
const trees = (w: World) => w.obstacleRules!.entries.flatMap((e, index) => e.tree ? [{ ...e.tree, index }] : []);
const standing = (w: World) => trees(w).filter(t => w.obstacleRules!.active[t.index]);
const key = (p: Point) => `${Math.round(p.x * 1000) / 1000},${Math.round(p.z * 1000) / 1000}`;
const run = (w: World, seconds: number) => { for (let i = 0; i < Math.round(seconds * 20); i++) step(w, 0.05); };

/** The first place among the trees where this may be done, `make` giving the action for a point. */
function among(w: World, make: (at: Point) => GameAction): GameAction {
  for (const tree of trees(w).sort((a, b) => distance(a, START) - distance(b, START))) {
    const action = make({ x: tree.x, z: tree.z }), seen = previewAction(w, 0, action);
    if (seen.ok && seen.felled) return action;
  }
  throw new Error(`no place among the trees for ${JSON.stringify(make({ x: 0, z: 0 }))}`);
}
const PLACED: readonly (readonly [string, (at: Point) => GameAction])[] = [
  ['a Barracks', at => ({ type: 'build', building: 'barracks', point: at, yaw: 0.3 })],
  ['a Lumber Mill', at => ({ type: 'build', building: 'lumbermill', point: at, yaw: 0 })],
  ['a Gate', at => ({ type: 'build', building: 'gate', point: at, yaw: 0 })],
  ['a Tower', at => ({ type: 'build', building: 'tower', point: at, yaw: 0 })],
  ['a run of wall', at => ({ type: 'buildWall', from: { x: at.x, z: at.z - 10 }, to: { x: at.x, z: at.z + 10 } })],
];

for (const [name, make] of PLACED) test(`${name} on trees is accepted, takes 2 s a tree longer, and the trees it showed are gone`, () => {
  const w = grove();
  const action = among(w, make), seen = previewAction(w, 0, action), count = seen.felled!.length, id = w.nextId, p = w.players[0], paid = p.wood;
  assert.ok(count > 0);
  const before = new Set(standing(w).map(key));
  assert.ok(seen.felled!.every(t => before.has(key(t))) && new Set(seen.felled!.map(key)).size === count, 'each a standing tree, once');
  assert.ok(applyAction(w, 0, action));
  const sites = w.units.filter(u => u.id >= id), plain = w.balance.kingdom, price = paid - p.wood;
  assert.ok(Math.abs(price - seen.price.wood) < 0.01, 'no wood is given back');
  const work = { barracks: plain.buildings.barracks.work, lumbermill: plain.buildings.lumbermill.work, gate: plain.gates.timber.work, tower: plain.towers.timber.work }[action.type === 'build' ? action.building : ''] ?? plain.walls.timber.work;
  assert.equal(sites.reduce((sum, u) => sum + u.build!.need, 0), work * sites.length + 2 * count, 'the extra time');
  assert.equal(sites.reduce((sum, u) => sum + (u.build!.clearing ?? 0), 0), 2 * count);
  step(w, 0.05);
  const after = new Set(standing(w).map(key));
  assert.deepEqual([...before].filter(t => !after.has(t)).sort(), seen.felled!.map(key).sort());
  // Clearing comes first: the site is no further built, nor stronger, until it is done.
  const first = sites.find(u => u.build!.clearing)!, builder = own(w, 'builder')[0], health = first.hp;
  applyAction(w, 0, { type: 'work', ids: [builder.id], target: first.id });
  let cleared = false;
  for (let i = 0; i < 20 * 200 && first.build; i++) {
    step(w, 0.05);
    if (first.build && first.build.done > 0 && first.build.done < first.build.clearing! - 0.1) { assert.equal(first.hp, health); cleared = true; }
  }
  assert.ok(cleared && !first.build && first.hp === first.maxHp, 'and it is finished');
  run(w, 120);
  assert.ok(sites.every(u => isFinished(u)), 'every piece is reached');
  assert.ok(!JSON.stringify(worldSnapshot(w)).includes('obstacleRules'), 'trees are never sent');
});

test('cancelled while the ground is being cleared, all is paid back', () => {
  const w = grove(), p = w.players[0], id = w.nextId;
  const action = among(w, PLACED[0][1]), before = p.wood;
  assert.ok(applyAction(w, 0, action));
  const site = w.units.find(u => u.id === id)!;
  site.build!.done = site.build!.clearing!;
  assert.ok(p.wood < before);
  assert.ok(applyAction(w, 0, { type: 'cancelBuild', id }));
  assert.equal(p.wood, before);
});

test('trees that a building has felled already are not cleared twice, and are solid again when it goes', () => {
  const w = grove(), tower = among(w, PLACED[3][1]);
  const all = standing(w).length;
  assert.ok(applyAction(w, 0, tower)); step(w, 0.05);
  const felled = felledTrees(w), seat = own(w, 'timbertower')[0];
  assert.ok(felled.size > 0 && standing(w).length === all - felled.size);
  const point = (tower as { point: Point }).point;
  const line = previewAction(w, 0, { type: 'buildWall', from: point, to: { x: point.x, z: point.z + 12 } });
  assert.ok(line.ok, line.message);
  const gone = new Set(trees(w).filter(t => felled.has(t.index)).map(key));
  assert.ok((line.felled ?? []).every(t => !gone.has(key(t))));
  removeBuilding(w, seat); step(w, 0.05);
  assert.equal(standing(w).length, all);
});

test('a refused place still shows its trees, and a place without trees names none', () => {
  const w = grove(), action = among(w, PLACED[0][1]);
  const shown = previewAction(w, 0, action).felled;
  w.players[0].wood = 0;
  // The cost is asked before the place, so the ghost stands where it was pointed at.
  const poor = previewAction(w, 0, action);
  assert.equal(poor.reason, 'cost');
  assert.deepEqual(poor.felled, shown);
  rich(w);
  for (let z = -20; z <= 20; z += 2) {
    const seen = previewAction(w, 0, { type: 'build', building: 'tower', point: { x: START.x + 17, z: START.z + z } });
    if (seen.ok) { assert.ok(!('felled' in seen)); return; }
  }
  assert.fail('no open place');
});

test('a mill goes on making wood when its trees are built over, and the preview had shown them', () => {
  const w = grove();
  assert.ok(applyAction(w, 0, among(w, PLACED[1][1])));
  const mill = own(w, 'lumbermill')[0], builder = own(w, 'builder')[0];
  delete mill.build; mill.hp = mill.maxHp;
  assert.ok(applyAction(w, 0, { type: 'work', ids: [builder.id], target: mill.id }));
  step(w, 0.05);
  // Its trees go under walls, a line at a time.
  const box = buildingBox(w, mill)!, near = () => standing(w).filter(t => boxDistance(t, box) <= 12), had = near().length;
  let shown = 0;
  for (let x = -24; x <= 24; x += 4) {
    const line = { type: 'buildWall' as const, from: { x: mill.x + x, z: mill.z - 19 }, to: { x: mill.x + x, z: mill.z + 19 } }, seen = previewAction(w, 0, line);
    if (!seen.ok) continue;
    const before = near().length;
    assert.ok(applyAction(w, 0, line)); step(w, 0.05);
    const lost = before - near().length;
    assert.ok(lost <= (seen.felled?.length ?? 0), 'more trees went than were shown');
    shown += lost;
  }
  assert.ok(shown > 5 && near().length < had, `${had} trees, ${shown} gone`);
  // What was laid across his way comes down, and what grew there is gone for good here, so that only the making is looked at.
  for (const wall of own(w, 'timberwall')) removeBuilding(w, wall);
  w.obstacleRules = { ...w.obstacleRules!, entries: [], active: [], buildings: undefined };
  assert.ok(applyAction(w, 0, { type: 'work', ids: [builder.id], target: mill.id }));
  w.players[0].wood = 0;
  run(w, 90);
  assert.ok(w.players[0].wood > 0, 'wood comes in');
});

/** True when nobody outside the ring gets to the Keep's side but through a Gate. */
function enclosed(w: World, centre: Point, radius: number): boolean {
  const gates = w.units.filter(u => u.hp > 0 && isGate(u)).map(u => buildingBox(w, u)!), from = home(w, 0).heroSpawn;
  const start = [Math.floor(from.x), Math.floor(from.z)], seen = new Set([start.join()]), queue = [start];
  for (let head = 0; head < queue.length; head++) {
    const [x, z] = queue[head];
    if (distance({ x, z }, centre) > radius + 8) return false;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const p = { x: x + dx + 0.5, z: z + dz + 0.5 }, name = `${x + dx},${z + dz}`;
      if (seen.has(name) || !walkable(p, w.map, w.structures, w.units) || gates.some(box => boxDistance(p, box) === 0)) continue;
      seen.add(name); queue.push([x + dx, z + dz]);
    }
  }
  return true;
}

// Trees 6 m apart: a builder was shut in for good between the new wall and a tree (`CRANNY` in navigation.ts), as he was at 4 m.
for (const gap of [4, 6]) test(`a computer player's ring of wall closes through woods with a tree every ${gap} m`, t => {
  // Trees all round, where the ring runs, but for the open ground of the town.
  const w = wooded(({ x, z }) => { const d = Math.hypot(x, z); return d >= 38 && d <= 68; }, 70, gap, true);
  w.aiEnabled = true;
  const order = w.balance.kingdom.ai as unknown as { order: unknown[]; difficulty: Record<string, { attack: { first: number }; raid: { from: number } }> };
  order.order = [{ walls: true }];
  for (const { attack, raid } of Object.values(order.difficulty)) attack.first = raid.from = Infinity;
  const all = standing(w).length;
  const ring = () => w.kingdomAi?.[0]?.ring;
  while (!ring()?.checked && w.time < 12 * 60) { rich(w); run(w, 5); }
  t.diagnostic(`closed at ${(w.time / 60).toFixed(1)} min, ${all - standing(w).length} of ${all} trees felled, ${ring()?.reason ?? 'whole'}`);
  assert.ok(ring()?.checked, 'the ring is not closed');
  assert.ok(all - standing(w).length > 10, 'it does not run through the woods');
  if (!ring()!.reason) assert.ok(enclosed(w, ring()!.center, ring()!.radius), 'the ring has a hole');
  assert.equal(ring()!.reason, undefined);
});

test('a building nobody could get to among the trees is refused', () => {
  // Trees too close to pass between, all round the place.
  const w = wooded(({ x, z }) => Math.abs(x) >= 24 && Math.abs(z) < 40, 60, 1), deep = { x: START.x + 40, z: START.z };
  const refused = buildRefusal(w, 0, 'tower', deep);
  assert.deepEqual([refused?.reason, refused?.message], ['closes-in', 'Nobody could get to it there']);
  assert.equal(buildRefusal(w, 0, 'tower', { x: START.x + 24, z: START.z }), null, 'at the edge of them it is allowed');
});
