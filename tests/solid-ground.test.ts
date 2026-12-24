import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { Worker } from 'node:worker_threads';
import { bodyFits, bodyOverlapsBlockedGround, createWorld, moveUnit, placeUnit, rallyPointRefusal, segmentCrossesBlockedGround, settleUnit, slotGround, spawn, step, type Point, type World } from '../src/game/core';
import { separateUnits } from '../src/game/combat';
import { gateSide, gatePosition } from '../src/game/structures';
import { gateWallStrips, GATE_WALL_THICKNESS, MAPS, type Obstacle } from '../src/game/maps';
import type { SolidResult, SolidSeed } from './fixtures/solid-match';

// #142: nothing walks through solid things. Each test below is one way a unit used to get into or through blocked ground
// (found by reading the movement code and by soaking the real level); the soak at the end checks the lot over whole matches.

/** A match with only the given obstacles near the arena centre (clear ground) and no AI; its own units are removed so the tests place theirs. */
function quiet(obstacles: Obstacle[]): World {
  const w = createWorld(undefined, { obstacles: { version: 1, map: 'default', obstacles } });
  w.aiEnabled = false; w.units = w.units.filter(u => u.kind === 'base' || u.kind === 'gate');
  return w;
}
const footman = (w: World, p: Point) => spawn(w, 0, 'footman', { ...p });
const overlaps = (w: World, u: Point & { kind: string }) => bodyOverlapsBlockedGround(w, u, w.balance.stats[u.kind === 'hero' ? 'hero' : u.kind].radius);
const wall = (x: number, hx: number): Obstacle => ({ id: 'wall', shape: 'box', x, z: 0, hx, hz: 15 });

test('cause 1, body versus centre: a unit walking along a wall keeps its whole body off it, not just its centre', () => {
  const w = quiet([wall(0, 0.3)]), u = footman(w, { x: -6, z: -3 });
  for (let i = 0; i < 40; i++) { moveUnit(w, u, { x: 3, z: u.z + 0.05 }); assert.ok(!overlaps(w, u), `step ${i} at ${u.x.toFixed(2)}, ${u.z.toFixed(2)}`); }
  assert.ok(u.x <= -0.3 - 0.5 + 1e-6, `stopped ${(-0.3 - u.x).toFixed(2)} m from the wall face, less than its 0.5 m radius`);
});

test('cause 2, tunnelling: one long step cannot jump a wall thinner than the step', () => {
  const w = quiet([wall(0, 0.05)]), u = footman(w, { x: -3, z: 0 });
  moveUnit(w, u, { x: 3, z: 0 });
  assert.ok(u.x < 0, `ended at x=${u.x}, on the far side`);
});

test('cause 3, corner cutting: two blocks touching at a corner shut the diagonal between them', () => {
  const w = quiet([{ id: 'a', shape: 'box', x: -2, z: -2, hx: 2, hz: 2 }, { id: 'b', shape: 'box', x: 2, z: 2, hx: 2, hz: 2 }]), u = footman(w, { x: -4, z: 4 });
  for (let i = 0; i < 40; i++) moveUnit(w, u, { x: 4, z: -4 });
  assert.ok(u.x < 1 && u.z > -1, `squeezed through the corner to ${u.x.toFixed(2)}, ${u.z.toFixed(2)}`);
});

test('cause 4, separation pushes: a crowd pressed against a wall is not pushed into it', () => {
  const w = quiet([wall(0, 0.5)]);
  const units = [0, 1, 2, 3, 4, 5].map(i => footman(w, { x: -1.1 - (i % 2) * 0.2, z: -2 + i * 0.35 }));
  for (let i = 0; i < 30; i++) { separateUnits(w, units, new Set()); for (const u of units) assert.ok(!overlaps(w, u), `round ${i}: unit ${u.id} at ${u.x.toFixed(2)}, ${u.z.toFixed(2)}`); }
  assert.ok(units.every(u => u.x < 0));
});

test('cause 5, spots: a spot that falls in a wall or its margin moves to open ground where a body fits', () => {
  const w = quiet([wall(0, 1)]), u = footman(w, { x: -5, z: 0 });
  for (const slot of [{ x: 0, z: 0 }, { x: -1.3, z: 4 }, { x: 1.2, z: -3 }]) {
    const placed = slotGround(w, slot, u);
    assert.ok(bodyFits(placed, 0.5, w.map, w.structures, w.units), `slot ${slot.x}, ${slot.z} became ${placed.x.toFixed(2)}, ${placed.z.toFixed(2)}`);
  }
});

test('cause 6, spawns: a spawn point whose body (not centre) touches an obstacle is moved to open ground', () => {
  const w = quiet([]);
  const w2 = createWorld(undefined, { obstacles: { version: 1, map: 'default', obstacles: [{ id: 'near', shape: 'circle', x: w.map.territories[0].heroSpawn.x + 1.4, z: w.map.territories[0].heroSpawn.z, r: 1 }] } });
  const hero = w2.units.find(u => u.kind === 'hero' && u.team === 0)!;
  assert.ok(bodyFits(hero, 1, w2.map, w2.structures, w2.units), 'the hero stands clear');
  assert.ok(!overlaps(w2, hero));
  const again = footman(w2, { x: w2.map.territories[0].heroSpawn.x + 1.4, z: w2.map.territories[0].heroSpawn.z });
  assert.ok(bodyFits(again, 0.5, w2.map, w2.structures, w2.units));
  placeUnit(w2, again, { x: again.x, z: again.z });
  assert.ok(bodyFits(again, 0.5, w2.map, w2.structures, w2.units));
});

test('cause 7, an obstacle that turns solid under a unit: it walks out in short steps and never jumps', () => {
  const w = quiet([]), u = footman(w, { x: 0, z: 0 });
  w.map.obstacles = [...w.map.obstacles, [{ x: -1, z: -1 }, { x: 1, z: -1 }, { x: 1, z: 1 }, { x: -1, z: 1 }]];
  let ticks = 0;
  for (; ticks < 40 && !bodyFits(u, 0.5, w.map, w.structures, w.units); ticks++) {
    const before = { x: u.x, z: u.z };
    settleUnit(w, u);
    assert.ok(Math.hypot(u.x - before.x, u.z - before.z) <= 0.41, 'a glide of at most 0.4 m a tick');
  }
  assert.ok(bodyFits(u, 0.5, w.map, w.structures, w.units), `still inside after ${ticks} ticks`);
});

test('cause 8, a closed Gate: no step across its opening, however it is made', () => {
  const w = quiet([]), g = w.gates[0], unit = w.units.find(x => x.id === g.id)!;
  g.mode = 'locked'; g.open = false;
  const centre = gatePosition(0, w.map), facing = unit.facing, behind = { x: centre.x - Math.sin(facing) * 3, z: centre.z - Math.cos(facing) * 3 };
  const u = footman(w, behind), start = gateSide(0, u, w.map);
  moveUnit(w, u, { x: centre.x + Math.sin(facing) * 3, z: centre.z + Math.cos(facing) * 3 });
  assert.ok(gateSide(0, u, w.map) * start > 0, 'crossed the closed Gate');
});

test('cause 9, drawn wall wider than the blocked strip: a body stays its radius off the strip, so the 0.25 m the drawn wall may stick out on each side is never reached', () => {
  const w = quiet([]), strips = gateWallStrips(w.map);
  assert.ok(strips.length > 0 && GATE_WALL_THICKNESS === 2);
  const strip = strips[0], centre = { x: (strip[0].x + strip[2].x) / 2, z: (strip[0].z + strip[2].z) / 2 };
  const across = { x: strip[0].x - strip[3].x, z: strip[0].z - strip[3].z }, len = Math.hypot(across.x, across.z), n = { x: across.x / len, z: across.z / len };
  const u = footman(w, { x: centre.x + n.x * 6, z: centre.z + n.z * 6 });
  for (let i = 0; i < 30; i++) moveUnit(w, u, { x: centre.x - n.x * 6, z: centre.z - n.z * 6 });
  const gap = Math.abs((u.x - centre.x) * n.x + (u.z - centre.z) * n.z) - 1;
  assert.ok(gap >= 0.5 - 1e-6, `the centre stopped ${gap.toFixed(2)} m from the strip face`);
});

test('cause 10, a tip of blocked ground: where the arena edge meets a lane edge the rock comes to a point that reaches into a body between the samples round it', () => {
  const w = quiet([]), p = { x: -124.53424, z: 82.80985 }, radius = w.balance.stats.footman.radius;
  assert.ok(bodyOverlapsBlockedGround(w, p, radius));
  assert.ok(!bodyFits(p, radius, w.map, w.structures, w.units), 'a body does not fit there');
});

test('placement is the only way a body ends in rock: a walked step is never longer than it can be and never leaves open ground', () => {
  const w = quiet([{ id: 'p', shape: 'circle', x: 0, z: 0, r: 2 }]), u = footman(w, { x: -6, z: 0.2 });
  for (let i = 0; i < 80; i++) { const before = { x: u.x, z: u.z }; moveUnit(w, u, { x: 6, z: 0.2 }); assert.ok(!segmentCrossesBlockedGround(w, before, u) && !overlaps(w, u)); }
});

test('a Rally Point (#152) is refused where a troop body would touch a wall, though its centre is open ground', () => {
  const w = quiet([wall(0, 0.3)]), keep = w.units.find(u => u.kind === 'base' && u.team === 0)!;
  assert.equal(rallyPointRefusal(w, 0, keep.id, { x: -0.5, z: 0 })?.reason, 'unreachable');
  assert.equal(rallyPointRefusal(w, 0, keep.id, { x: -6, z: 0 }), null);
});

test('no code outside placement.ts writes a unit position (navigation only moves the stand-in it plans on)', () => {
  const offenders: string[] = [];
  const visit = (dir: string) => { for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) visit(path);
    else if (entry.name.endsWith('.ts') && !['placement.ts', 'navigation.ts', 'math.ts'].includes(entry.name)) readFileSync(path, 'utf8').split('\n').forEach((line, index) => {
      if (/\b(u|unit|hero|boss|troop|member|victim|attacker|target)\.(x|z)\s*(=|\+=|-=)[^=]/.test(line) && !/(const|let) /.test(line)) offenders.push(`${path}:${index + 1}`);
    });
  } };
  visit('src/game');
  assert.deepEqual(offenders, []);
});

// The soak. By default (`pnpm test`) one seeded match of 4 minutes: the first fights on the default Map start near 3 minutes, and on
// the movement code before #142 (pc-edition at a769a5e and at b0025fd) this match counted 167 unit-ticks with a body on blocked ground by 4 minutes
// (8 by 3 minutes, 221 by 5). CW_LONG_SOAK=1 (`pnpm test:soak`) runs the full check instead: three seeded matches of 20 minutes each.
const LONG = process.env.CW_LONG_SOAK === '1';
const SEEDS: SolidSeed[] = LONG ? [{ alliance: [0, 1, 2, 3], difficulty: 'normal' }, { alliance: [0, 0, 1, 1], difficulty: 'hard' }, { alliance: [0, 1, 1, 0], difficulty: 'normal' }] : [{ alliance: [0, 0, 1, 1], difficulty: 'hard' }];
const MATCH_SECONDS = LONG ? 1200 : 240;
let started: Promise<SolidResult[]> | undefined;
/** The matches run side by side in workers, started when the first soak test asks. */
const soaks = () => started ??= Promise.all(SEEDS.map(seed => new Promise<SolidResult>((resolve, reject) => {
  const worker = new Worker(new URL('./fixtures/solid-match.ts', import.meta.url), { workerData: { seed, limitSeconds: MATCH_SECONDS } });
  worker.once('message', resolve); worker.once('error', reject);
})));
SEEDS.forEach((seed, index) => test(`soak ${seed.alliance.join('')} ${seed.difficulty}: ${MATCH_SECONDS / 60} minutes of a 4-seat AI match on the default Map with the level's obstacles, no body ever overlaps blocked ground and no tick crosses it`, async () => {
  const result = (await soaks())[index];
  assert.ok(result.samples > (LONG ? 50000 : 20000), `only ${result.samples} unit samples: the match did not run`);
  console.log(`soak ${seed.alliance.join('')} ${seed.difficulty}: ${result.time.toFixed(0)} s, ${result.samples} unit samples, ${result.overlapCount} overlapping unit-ticks, ${result.crossingCount} crossing steps`);
  assert.deepEqual(result.overlaps, [], `${result.overlapCount} unit-ticks with the body on blocked ground`);
  assert.equal(result.overlapCount, 0);
  assert.deepEqual(result.crossings, [], `${result.crossingCount} tick segments across blocked ground`);
  assert.equal(result.crossingCount, 0);
}));

void MAPS; void step;
